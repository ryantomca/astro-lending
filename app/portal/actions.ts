"use server";
// Every change made from the portal goes through these actions. Each one checks, on the server,
// that the signed-in person is an agent on that loan before it changes anything.
import { randomBytes, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser, isEmail, normEmail, type User } from "@/lib/auth";
import { db } from "@/lib/db";
import { esc, portalLink, sendEmail, siteUrl } from "@/lib/email";
import { FormError, date, num, oneOf, text } from "@/lib/form";
import { CONDITION_CATEGORIES, DEFAULT_MILESTONES, audit, purgeOldUrlaReviews, roleOn } from "@/lib/loans";
import { ContractReadError, readPurchaseAgreement } from "@/lib/contract";
import { UrlaReadError, readUrla, trimMismoXml, type UrlaUpload } from "@/lib/urla";

const page = (id: string) => `/portal/loan/${id}`;

async function asAgent(fd: FormData): Promise<{ user: User; loanId: string }> {
  const user = await requireUser();
  const loanId = String(fd.get("loanId") ?? "");
  if ((await roleOn(user, loanId)) !== "agent") redirect("/portal");
  return { user, loanId };
}

/** Runs a change; sends the person back to the loan page, with an error message if the input was refused. */
async function change(fd: FormData, fn: (user: User, loanId: string) => Promise<void>) {
  const { user, loanId } = await asAgent(fd);
  let err = "";
  try { await fn(user, loanId); } catch (e) {
    if (e instanceof FormError) err = e.message; else throw e;
  }
  revalidatePath(page(loanId)); // make sure the page shows the change even when only the #section differs
  redirect(page(loanId) + (err ? `?e=${err}` : "") + `#${String(fd.get("section") ?? "") || "top"}`);
}

async function invite(email: string, kind: "client" | "agent") {
  await sendEmail(email, "Your Astro Lending loan portal", [
    kind === "client"
      ? "Your loan officer has set up a secure portal where you can follow your loan: its milestones, your loan terms, and any underwriting conditions."
      : "You&#39;ve been added to a loan in the Astro Lending agent portal.",
    `Sign in with this email address at ${portalLink()}. We&#39;ll email you a one-time code; there is no password to remember.`,
  ]);
}

/** The itemized monthly housing costs (taxes, insurance, mortgage insurance, HOA) from a form. */
const piti = (fd: FormData) => ({
  monthly_taxes: num(fd, "monthly_taxes", 1e6), monthly_insurance: num(fd, "monthly_insurance", 1e6),
  monthly_mi: num(fd, "monthly_mi", 1e6), monthly_hoa: num(fd, "monthly_hoa", 1e6),
});

export async function createLoan(fd: FormData) {
  const user = await requireUser();
  if (!user.canCreateLoans) redirect("/portal");
  let id = "";
  try {
    const borrower = text(fd, "borrower_name", 120, true);
    const clientEmail = normEmail(fd.get("client_email"));
    if (clientEmail && !isEmail(clientEmail)) throw new FormError("email");
    const coName = text(fd, "co_borrower_name", 120);
    const coEmail = normEmail(fd.get("co_borrower_email"));
    if (coEmail && !isEmail(coEmail)) throw new FormError("email");
    if (coEmail && !coName) throw new FormError("coname");
    const address = text(fd, "property_address", 200);
    const program = text(fd, "loan_program", 80);
    const purpose = oneOf(fd, "loan_purpose", ["Purchase", "Refinance", "Cash-out refinance", "HELOC"] as const, "Purchase");
    // Only on the form when the loan is being started from a 1003 upload.
    const reviewId = String(fd.get("urlaReviewId") ?? "");
    const t = {
      purchase_price: num(fd, "purchase_price"), loan_amount: num(fd, "loan_amount"), interest_rate: num(fd, "interest_rate", 30),
      term_months: num(fd, "term_months", 600), est_escrow: num(fd, "est_escrow"), cash_to_close: num(fd, "cash_to_close"),
      ...piti(fd),
    };
    id = randomUUID();
    const sql = await db();
    await sql.transaction([
      sql`insert into loans (id, borrower_name, co_borrower_name, property_address, loan_program, loan_purpose, created_by,
            purchase_price, loan_amount, interest_rate, term_months, est_escrow, cash_to_close,
            monthly_taxes, monthly_insurance, monthly_mi, monthly_hoa)
          values (${id}, ${borrower}, ${coName}, ${address}, ${program}, ${purpose}, ${user.email},
            ${t.purchase_price}, ${t.loan_amount}, ${t.interest_rate}, ${t.term_months == null ? null : Math.round(t.term_months)}, ${t.est_escrow}, ${t.cash_to_close},
            ${t.monthly_taxes}, ${t.monthly_insurance}, ${t.monthly_mi}, ${t.monthly_hoa})`,
      sql`insert into loan_members (loan_id, email, role) values (${id}, ${user.email}, 'agent')`,
      ...(clientEmail && clientEmail !== user.email
        ? [sql`insert into loan_members (loan_id, email, name, role) values (${id}, ${clientEmail}, ${borrower}, 'client')`]
        : []),
      ...(coEmail && coEmail !== user.email && coEmail !== clientEmail
        ? [sql`insert into loan_members (loan_id, email, name, role) values (${id}, ${coEmail}, ${coName}, 'client')`]
        : []),
      ...DEFAULT_MILESTONES.map((label, i) =>
        sql`insert into milestones (id, loan_id, position, label, status) values (${randomUUID()}, ${id}, ${i}, ${label}, ${i === 0 ? "current" : "todo"})`),
    ]);
    const [used] = reviewId && /^[0-9a-f-]{36}$/i.test(reviewId)
      ? await sql`delete from urla_reviews where id = ${reviewId} and loan_id is null and created_by = ${user.email} returning file_name`
      : [];
    await audit(id, user.email, used ? `Created loan from 1003 "${String(used.file_name).slice(0, 80)}"` : "Created loan");
    if (clientEmail && fd.get("send_invite") === "on") await invite(clientEmail, "client");
    if (coEmail && coEmail !== clientEmail && fd.get("send_invite") === "on") await invite(coEmail, "client");
  } catch (e) {
    if (e instanceof FormError) redirect(`/portal/new?e=${e.message}`);
    throw e;
  }
  redirect(page(id));
}

export async function updateTerms(fd: FormData) {
  await change(fd, async (user, loanId) => {
    const v = {
      borrower_name: text(fd, "borrower_name", 120, true),
      co_borrower_name: text(fd, "co_borrower_name", 120),
      property_address: text(fd, "property_address", 200),
      loan_program: text(fd, "loan_program", 80),
      loan_purpose: text(fd, "loan_purpose", 40),
      purchase_price: num(fd, "purchase_price"),
      loan_amount: num(fd, "loan_amount"),
      interest_rate: num(fd, "interest_rate", 30),
      apr: num(fd, "apr", 30),
      term_months: num(fd, "term_months", 600),
      points: num(fd, "points", 10),
      est_escrow: num(fd, "est_escrow", 1e6),
      ...piti(fd),
      closing_costs: num(fd, "closing_costs"),
      earnest_money: num(fd, "earnest_money"),
      seller_credit: num(fd, "seller_credit"),
      cash_to_close: num(fd, "cash_to_close"),
      rate_lock_expires: date(fd, "rate_lock_expires"),
      est_closing: date(fd, "est_closing"),
      notes: text(fd, "notes", 2000),
      preapproval_max: num(fd, "preapproval_max"),
      preapproval_down_pct: num(fd, "preapproval_down_pct", 100),
      preapproval_expires: date(fd, "preapproval_expires"),
      preapproval_terms: text(fd, "preapproval_terms", 1000),
    };
    const sql = await db();
    await sql`update loans set borrower_name = ${v.borrower_name}, co_borrower_name = ${v.co_borrower_name}, property_address = ${v.property_address},
      loan_program = ${v.loan_program}, loan_purpose = ${v.loan_purpose}, purchase_price = ${v.purchase_price},
      loan_amount = ${v.loan_amount}, interest_rate = ${v.interest_rate}, apr = ${v.apr},
      term_months = ${v.term_months == null ? null : Math.round(v.term_months)}, points = ${v.points},
      est_escrow = ${v.est_escrow}, monthly_taxes = ${v.monthly_taxes}, monthly_insurance = ${v.monthly_insurance},
      monthly_mi = ${v.monthly_mi}, monthly_hoa = ${v.monthly_hoa}, closing_costs = ${v.closing_costs},
      earnest_money = ${v.earnest_money}, seller_credit = ${v.seller_credit}, cash_to_close = ${v.cash_to_close}, rate_lock_expires = ${v.rate_lock_expires},
      est_closing = ${v.est_closing}, notes = ${v.notes}, preapproval_max = ${v.preapproval_max},
      preapproval_down_pct = ${v.preapproval_down_pct}, preapproval_expires = ${v.preapproval_expires},
      preapproval_terms = ${v.preapproval_terms}, updated_at = now() where id = ${loanId}`;
    await audit(loanId, user.email, "Updated loan terms");
  });
}

export async function setArchived(fd: FormData) {
  await change(fd, async (user, loanId) => {
    const archived = fd.get("archived") === "1";
    const sql = await db();
    await sql`update loans set archived = ${archived}, updated_at = now() where id = ${loanId}`;
    await audit(loanId, user.email, archived ? "Archived loan" : "Restored loan");
  });
}

// ---- Milestones ----

export async function saveMilestone(fd: FormData) {
  await change(fd, async (user, loanId) => {
    const id = String(fd.get("id"));
    const label = text(fd, "label", 80, true);
    const status = oneOf(fd, "status", ["todo", "current", "done"] as const, "todo");
    let doneOn = date(fd, "done_on");
    const dueOn = date(fd, "due_on");
    const note = text(fd, "note", 500);
    const sql = await db();
    const [before] = await sql`select status from milestones where id = ${id} and loan_id = ${loanId}`;
    if (!before) return;
    if (status === "done" && !doneOn) doneOn = new Date().toISOString().slice(0, 10);
    await sql`update milestones set label = ${label}, status = ${status}, done_on = ${status === "done" ? doneOn : null}, due_on = ${dueOn}, note = ${note}
              where id = ${id} and loan_id = ${loanId}`;
    await sql`update loans set updated_at = now() where id = ${loanId}`;
    await audit(loanId, user.email, `Milestone "${label}" set to ${status === "todo" ? "not started" : status === "current" ? "in progress" : "done"}`);
    if (fd.get("notify") === "on" && before.status !== status && status !== "todo") {
      const clients = await sql`select email from loan_members where loan_id = ${loanId} and role = 'client'`;
      for (const c of clients)
        await sendEmail(c.email, `Loan update: ${label} ${status === "done" ? "complete" : "in progress"}`, [
          `Your loan has an update: <b>${esc(label)}</b> is now ${status === "done" ? "complete" : "in progress"}.`,
          `See the details in your portal: ${portalLink()}`,
        ]);
    }
  });
}

export async function addMilestone(fd: FormData) {
  await change(fd, async (user, loanId) => {
    const label = text(fd, "label", 80, true);
    const sql = await db();
    await sql`insert into milestones (id, loan_id, position, label)
              select ${randomUUID()}, ${loanId}, coalesce(max(position), -1) + 1, ${label} from milestones where loan_id = ${loanId}`;
    await audit(loanId, user.email, `Added milestone "${label}"`);
  });
}

export async function moveMilestone(fd: FormData) {
  await change(fd, async (_user, loanId) => {
    const id = String(fd.get("id"));
    const dir = fd.get("dir") === "up" ? -1 : 1;
    const sql = await db();
    const rows = await sql`select id, position from milestones where loan_id = ${loanId} order by position`;
    const i = rows.findIndex((r) => r.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= rows.length) return;
    await sql.transaction([
      sql`update milestones set position = ${rows[j].position} where id = ${rows[i].id} and loan_id = ${loanId}`,
      sql`update milestones set position = ${rows[i].position} where id = ${rows[j].id} and loan_id = ${loanId}`,
    ]);
  });
}

export async function deleteMilestone(fd: FormData) {
  await change(fd, async (user, loanId) => {
    const sql = await db();
    const rows = await sql`delete from milestones where id = ${String(fd.get("id"))} and loan_id = ${loanId} returning label`;
    if (rows[0]) await audit(loanId, user.email, `Removed milestone "${rows[0].label}"`);
  });
}

// ---- Underwriting conditions ----

export async function addCondition(fd: FormData) {
  await change(fd, async (user, loanId) => {
    const description = text(fd, "description", 500, true);
    const category = oneOf(fd, "category", CONDITION_CATEGORIES, "Prior to docs");
    const sql = await db();
    await sql`insert into conditions (id, loan_id, description, category) values (${randomUUID()}, ${loanId}, ${description}, ${category})`;
    await sql`update loans set updated_at = now() where id = ${loanId}`;
    await audit(loanId, user.email, `Added condition: ${description.slice(0, 80)}`);
  });
}

export async function saveCondition(fd: FormData) {
  await change(fd, async (user, loanId) => {
    const id = String(fd.get("id"));
    const description = text(fd, "description", 500, true);
    const category = oneOf(fd, "category", CONDITION_CATEGORIES, "Prior to docs");
    const status = oneOf(fd, "status", ["outstanding", "submitted", "cleared"] as const, "outstanding");
    const note = text(fd, "note", 500);
    const sql = await db();
    const rows = await sql`update conditions set description = ${description}, category = ${category}, status = ${status},
              note = ${note}, updated_at = now() where id = ${id} and loan_id = ${loanId} returning id`;
    if (rows[0]) await audit(loanId, user.email, `Condition "${description.slice(0, 60)}" marked ${status}`);
  });
}

export async function deleteCondition(fd: FormData) {
  await change(fd, async (user, loanId) => {
    const sql = await db();
    const rows = await sql`delete from conditions where id = ${String(fd.get("id"))} and loan_id = ${loanId} returning description`;
    if (rows[0]) await audit(loanId, user.email, `Removed condition: ${String(rows[0].description).slice(0, 80)}`);
  });
}

// ---- People on the loan ----

export async function addMember(fd: FormData) {
  await change(fd, async (user, loanId) => {
    const email = normEmail(fd.get("email"));
    if (!isEmail(email)) throw new FormError("email");
    const name = text(fd, "name", 120);
    const role = oneOf(fd, "role", ["client", "agent"] as const, "client");
    const sql = await db();
    await sql`insert into loan_members (loan_id, email, name, role) values (${loanId}, ${email}, ${name}, ${role})
              on conflict (loan_id, email) do update set name = excluded.name, role = excluded.role`;
    await audit(loanId, user.email, `Gave ${email} ${role} access`);
    if (fd.get("send_invite") === "on") await invite(email, role);
  });
}

export async function removeMember(fd: FormData) {
  await change(fd, async (user, loanId) => {
    const email = normEmail(fd.get("email"));
    if (email === user.email) throw new FormError("self");
    const sql = await db();
    const rows = await sql`delete from loan_members where loan_id = ${loanId} and email = ${email} returning role`;
    if (rows[0]) await audit(loanId, user.email, `Removed ${email}'s access`);
  });
}

// ---- Transaction summary ----

export async function saveSummary(fd: FormData) {
  await change(fd, async (user, loanId) => {
    const summary = text(fd, "summary", 2000);
    const sql = await db();
    await sql`update loans set summary = ${summary}, updated_at = now() where id = ${loanId}`;
    await audit(loanId, user.email, "Updated transaction summary");
  });
}

// ---- Purchase agreement reader ----

const MAX_PDF = 4 * 1024 * 1024;

/** Reads an uploaded purchase agreement and saves the extracted terms for the agent to review. Nothing on the loan changes yet. */
export async function readContract(fd: FormData) {
  await change(fd, async (user, loanId) => {
    const file = fd.get("contract");
    if (!(file instanceof File) || file.size === 0) throw new FormError("notpdf");
    if (file.size > MAX_PDF) throw new FormError("toobig");
    const buf = Buffer.from(await file.arrayBuffer());
    if (buf.subarray(0, 5).toString("latin1") !== "%PDF-") throw new FormError("notpdf");
    let terms;
    try { terms = await readPurchaseAgreement(buf); } catch (e) {
      if (e instanceof ContractReadError) throw new FormError(e.message);
      throw e;
    }
    const sql = await db();
    await sql`update contract_reviews set discarded = true where loan_id = ${loanId} and applied_at is null`;
    await sql`insert into contract_reviews (id, loan_id, file_name, extracted, created_by)
              values (${randomUUID()}, ${loanId}, ${file.name.slice(0, 200)}, ${JSON.stringify(terms)}::jsonb, ${user.email})`;
    await audit(loanId, user.email, `Read purchase agreement "${file.name.slice(0, 80)}" (not applied yet)`);
  });
}

export async function discardContract(fd: FormData) {
  await change(fd, async (user, loanId) => {
    const sql = await db();
    await sql`update contract_reviews set discarded = true where id = ${String(fd.get("reviewId"))} and loan_id = ${loanId}`;
    await audit(loanId, user.email, "Discarded purchase agreement reading");
  });
}

/** Key dates that become tracker steps. The label is what the client sees. */
const CONTRACT_DATES = [
  ["earnest_money_due", "Earnest money deposit due"],
  ["inspection_contingency", "Inspection contingency removal"],
  ["appraisal_contingency", "Appraisal contingency removal"],
  ["loan_contingency", "Loan contingency removal"],
] as const;

/** Applies the terms the agent reviewed (and possibly corrected) to the loan and its tracker. */
export async function applyContract(fd: FormData) {
  await change(fd, async (user, loanId) => {
    const reviewId = String(fd.get("reviewId"));
    const on = (k: string) => fd.get(`use_${k}`) === "on";
    const v = {
      property_address: text(fd, "property_address", 200),
      purchase_price: num(fd, "purchase_price"),
      loan_amount: num(fd, "loan_amount"),
      earnest_money: num(fd, "earnest_money"),
      seller_credit: num(fd, "seller_credit"),
      acceptance_date: date(fd, "acceptance_date"),
      close_of_escrow: date(fd, "close_of_escrow"),
      summary: text(fd, "summary", 2000),
    };
    const dates = CONTRACT_DATES.map(([k, label]) => ({ k, label, due: date(fd, k) }));
    const sql = await db();
    const [review] = await sql`select id from contract_reviews where id = ${reviewId} and loan_id = ${loanId} and applied_at is null and not discarded`;
    if (!review) return;

    const set = (col: string, val: unknown) => on(col) && val != null && val !== "";
    if (set("property_address", v.property_address)) await sql`update loans set property_address = ${v.property_address} where id = ${loanId}`;
    if (set("purchase_price", v.purchase_price)) await sql`update loans set purchase_price = ${v.purchase_price} where id = ${loanId}`;
    if (set("loan_amount", v.loan_amount)) await sql`update loans set loan_amount = ${v.loan_amount} where id = ${loanId}`;
    if (set("earnest_money", v.earnest_money)) await sql`update loans set earnest_money = ${v.earnest_money} where id = ${loanId}`;
    if (set("seller_credit", v.seller_credit)) await sql`update loans set seller_credit = ${v.seller_credit} where id = ${loanId}`;
    if (set("close_of_escrow", v.close_of_escrow)) await sql`update loans set est_closing = ${v.close_of_escrow} where id = ${loanId}`;
    if (set("summary", v.summary)) await sql`update loans set summary = ${v.summary} where id = ${loanId}`;

    // Tracker: mark the offer accepted, add the contingency deadlines after it, and put the closing date on the last step.
    const steps = await sql`select id, label, position from milestones where loan_id = ${loanId} order by position`;
    const find = (re: RegExp) => steps.find((s) => re.test(String(s.label)));
    const offer = find(/offer accepted/i);
    if (offer && set("acceptance_date", v.acceptance_date))
      await sql`update milestones set status = 'done', done_on = ${v.acceptance_date} where id = ${offer.id}`;

    const wanted = dates.filter((d) => set(d.k, d.due)).sort((a, b) => a.due!.localeCompare(b.due!));
    let insertAt = offer ? Number(offer.position) + 1 : Math.max(0, steps.length - 1);
    for (const d of wanted) {
      const existing = find(new RegExp(`^${d.label}$`, "i"));
      if (existing) { await sql`update milestones set due_on = ${d.due} where id = ${existing.id}`; continue; }
      await sql`update milestones set position = position + 1 where loan_id = ${loanId} and position >= ${insertAt}`;
      await sql`insert into milestones (id, loan_id, position, label, due_on) values (${randomUUID()}, ${loanId}, ${insertAt}, ${d.label}, ${d.due})`;
      insertAt++;
    }
    if (set("close_of_escrow", v.close_of_escrow)) {
      const funded = find(/fund|clos/i);
      if (funded) await sql`update milestones set due_on = ${v.close_of_escrow} where id = ${funded.id}`;
      else await sql`insert into milestones (id, loan_id, position, label, due_on)
                     select ${randomUUID()}, ${loanId}, coalesce(max(position), -1) + 1, 'Close of escrow', ${v.close_of_escrow} from milestones where loan_id = ${loanId}`;
    }
    await sql`update contract_reviews set applied_at = now() where id = ${reviewId}`;
    await sql`update loans set updated_at = now() where id = ${loanId}`;
    await audit(loanId, user.email, "Applied purchase agreement terms to the loan");
  });
}

// ---- Share links (view the loan without signing in) ----

const SHARE_DAYS = { "7": 7, "30": 30, "90": 90, never: null } as const;

export async function createShareLink(fd: FormData) {
  await change(fd, async (user, loanId) => {
    const label = text(fd, "label", 80);
    const audience = oneOf(fd, "audience", ["borrower", "agent"] as const, "borrower");
    const days = SHARE_DAYS[oneOf(fd, "expires", ["7", "30", "90", "never"] as const, "30")];
    const showTerms = fd.get("show_terms") === "on";
    const email = normEmail(fd.get("email"));
    if (email && !isEmail(email)) throw new FormError("email");
    const token = randomBytes(32).toString("base64url"); // 256 random bits: can't be guessed
    const sql = await db();
    await sql`insert into share_links (id, loan_id, token, label, audience, show_terms, created_by, expires_at)
              values (${randomUUID()}, ${loanId}, ${token}, ${label}, ${audience}, ${showTerms}, ${user.email},
                      ${days == null ? null : new Date(Date.now() + days * 86400_000).toISOString()})`;
    const who = label || (audience === "agent" ? "an agent" : "the borrower");
    await audit(loanId, user.email, `Created a view-only share link for ${who}${days ? ` (expires in ${days} days)` : " (no expiry)"}`);
    if (email) {
      const url = `${siteUrl()}/share/${token}`;
      await sendEmail(email, "View your loan progress", [
        audience === "agent"
          ? "You&#39;ve been sent a view-only link to follow a loan&#39;s progress with Astro Lending."
          : "Your loan officer sent you a view-only link to follow your loan&#39;s progress, terms, and any underwriting conditions.",
        `Open it here (no sign-in needed): <a href="${esc(url)}">${esc(url)}</a>`,
        "Please don&#39;t forward this link. Anyone who has it can view the loan.",
      ]);
      await audit(loanId, user.email, `Emailed the share link to ${email}`);
    }
  });
}

export async function revokeShareLink(fd: FormData) {
  await change(fd, async (user, loanId) => {
    const sql = await db();
    const rows = await sql`update share_links set revoked_at = now() where id = ${String(fd.get("id"))} and loan_id = ${loanId}
                           and revoked_at is null returning label`;
    if (rows[0]) await audit(loanId, user.email, `Revoked share link${rows[0].label ? ` for ${rows[0].label}` : ""}`);
  });
}

// ---- 1003 / URLA reader ----
// The uploaded application is sent to Claude to read and is never stored. Only the fields the portal uses are kept,
// in urla_reviews, until the agent applies or discards them (or for 3 days at most).

const MAX_URLA = 4 * 1024 * 1024;
const MAX_URLA_XML_CHARS = 600_000; // after the sensitive sections are removed

async function urlaUpload(fd: FormData): Promise<{ upload: UrlaUpload; name: string }> {
  const file = fd.get("urla");
  if (!(file instanceof File) || file.size === 0) throw new FormError("not1003");
  if (file.size > MAX_URLA) throw new FormError("toobig");
  const name = file.name.slice(0, 200);
  if (/\.fnm$/i.test(name)) throw new FormError("fnm");
  const buf = Buffer.from(await file.arrayBuffer());
  if (buf.subarray(0, 5).toString("latin1") === "%PDF-") return { upload: { kind: "pdf", data: buf }, name };
  const xml = buf.toString("utf8").replace(/^\uFEFF/, "");
  if (/^\s*</.test(xml) && /<(\w+:)?(MESSAGE|DEAL)\b/.test(xml)) {
    const text = trimMismoXml(xml);
    if (text.length > MAX_URLA_XML_CHARS) throw new FormError("xmlbig");
    return { upload: { kind: "xml", text }, name };
  }
  throw new FormError("not1003");
}

async function read1003(fd: FormData) {
  const { upload, name } = await urlaUpload(fd);
  try { return { fields: await readUrla(upload), name }; } catch (e) {
    if (e instanceof UrlaReadError) throw new FormError(e.message);
    throw e;
  }
}

/** New-loan page: reads a 1003 and sends the agent back to the new-loan form, filled in for review. */
export async function readUrlaForNewLoan(fd: FormData) {
  const user = await requireUser();
  if (!user.canCreateLoans) redirect("/portal");
  let id = "";
  try {
    const { fields, name } = await read1003(fd);
    id = randomUUID();
    const sql = await db();
    await purgeOldUrlaReviews();
    await sql`delete from urla_reviews where loan_id is null and created_by = ${user.email}`;
    await sql`insert into urla_reviews (id, loan_id, file_name, extracted, created_by)
              values (${id}, null, ${name}, ${JSON.stringify(fields)}::jsonb, ${user.email})`;
  } catch (e) {
    if (e instanceof FormError) redirect(`/portal/new?e=${e.message}`);
    throw e;
  }
  redirect(`/portal/new?r=${id}`);
}

export async function discardNewLoanUrla(fd: FormData) {
  const user = await requireUser();
  const sql = await db();
  await sql`delete from urla_reviews where id = ${String(fd.get("urlaReviewId"))} and loan_id is null and created_by = ${user.email}`;
  redirect("/portal/new");
}

/** Loan page: reads a 1003 and saves the fields for the agent to review. Nothing on the loan changes yet. */
export async function readUrlaForLoan(fd: FormData) {
  await change(fd, async (user, loanId) => {
    const { fields, name } = await read1003(fd);
    const sql = await db();
    await purgeOldUrlaReviews();
    await sql`delete from urla_reviews where loan_id = ${loanId}`;
    await sql`insert into urla_reviews (id, loan_id, file_name, extracted, created_by)
              values (${randomUUID()}, ${loanId}, ${name}, ${JSON.stringify(fields)}::jsonb, ${user.email})`;
    await audit(loanId, user.email, `Read 1003 "${name.slice(0, 80)}" (not applied yet)`);
  });
}

export async function discardUrla(fd: FormData) {
  await change(fd, async (user, loanId) => {
    const sql = await db();
    const rows = await sql`delete from urla_reviews where id = ${String(fd.get("reviewId"))} and loan_id = ${loanId} returning id`;
    if (rows[0]) await audit(loanId, user.email, "Discarded 1003 reading");
  });
}

/** Applies the 1003 fields the agent reviewed (and possibly corrected) to the loan, and gives the borrowers sign-in access. */
export async function applyUrla(fd: FormData) {
  await change(fd, async (user, loanId) => {
    const reviewId = String(fd.get("reviewId"));
    const on = (k: string) => fd.get(`use_${k}`) === "on";
    const v = {
      borrower_name: text(fd, "borrower_name", 120),
      co_borrower_name: text(fd, "co_borrower_name", 120),
      property_address: text(fd, "property_address", 200),
      loan_purpose: oneOf(fd, "loan_purpose", ["Purchase", "Refinance", "Cash-out refinance", "HELOC"] as const, "Purchase"),
      loan_program: text(fd, "loan_program", 80),
      purchase_price: num(fd, "purchase_price"),
      loan_amount: num(fd, "loan_amount"),
      interest_rate: num(fd, "interest_rate", 30),
      term_months: num(fd, "term_months", 600),
      est_escrow: num(fd, "est_escrow"),
      ...piti(fd),
      cash_to_close: num(fd, "cash_to_close"),
    };
    const emails = (["borrower", "co_borrower"] as const).map((who) => {
      const email = normEmail(fd.get(`${who}_email`));
      if (!on(`${who}_email`) || !email) return null;
      if (!isEmail(email)) throw new FormError("email");
      return { email, name: who === "borrower" ? v.borrower_name : v.co_borrower_name };
    }).filter((x): x is { email: string; name: string } => !!x && x.email !== user.email);

    const sql = await db();
    const [review] = await sql`select id from urla_reviews where id = ${reviewId} and loan_id = ${loanId}`;
    if (!review) return;
    const set = (col: string, val: unknown) => on(col) && val != null && val !== "";
    if (set("borrower_name", v.borrower_name)) await sql`update loans set borrower_name = ${v.borrower_name} where id = ${loanId}`;
    if (on("co_borrower_name")) await sql`update loans set co_borrower_name = ${v.co_borrower_name} where id = ${loanId}`;
    if (set("property_address", v.property_address)) await sql`update loans set property_address = ${v.property_address} where id = ${loanId}`;
    if (set("loan_purpose", v.loan_purpose)) await sql`update loans set loan_purpose = ${v.loan_purpose} where id = ${loanId}`;
    if (set("loan_program", v.loan_program)) await sql`update loans set loan_program = ${v.loan_program} where id = ${loanId}`;
    if (set("purchase_price", v.purchase_price)) await sql`update loans set purchase_price = ${v.purchase_price} where id = ${loanId}`;
    if (set("loan_amount", v.loan_amount)) await sql`update loans set loan_amount = ${v.loan_amount} where id = ${loanId}`;
    if (set("interest_rate", v.interest_rate)) await sql`update loans set interest_rate = ${v.interest_rate} where id = ${loanId}`;
    if (set("term_months", v.term_months)) await sql`update loans set term_months = ${Math.round(v.term_months!)} where id = ${loanId}`;
    if (set("est_escrow", v.est_escrow)) await sql`update loans set est_escrow = ${v.est_escrow} where id = ${loanId}`;
    if (set("monthly_taxes", v.monthly_taxes)) await sql`update loans set monthly_taxes = ${v.monthly_taxes} where id = ${loanId}`;
    if (set("monthly_insurance", v.monthly_insurance)) await sql`update loans set monthly_insurance = ${v.monthly_insurance} where id = ${loanId}`;
    if (set("monthly_mi", v.monthly_mi)) await sql`update loans set monthly_mi = ${v.monthly_mi} where id = ${loanId}`;
    if (set("monthly_hoa", v.monthly_hoa)) await sql`update loans set monthly_hoa = ${v.monthly_hoa} where id = ${loanId}`;
    if (set("cash_to_close", v.cash_to_close)) await sql`update loans set cash_to_close = ${v.cash_to_close} where id = ${loanId}`;

    for (const m of emails) {
      // Never changes the role of someone already on the loan (for example, an agent).
      const added = await sql`insert into loan_members (loan_id, email, name, role) values (${loanId}, ${m.email}, ${m.name}, 'client')
                              on conflict (loan_id, email) do nothing returning email`;
      if (added[0]) {
        await audit(loanId, user.email, `Gave ${m.email} client access (from 1003)`);
        if (fd.get("send_invite") === "on") await invite(m.email, "client");
      }
    }
    await sql`delete from urla_reviews where id = ${reviewId}`;
    await sql`update loans set updated_at = now() where id = ${loanId}`;
    await audit(loanId, user.email, "Applied 1003 fields to the loan");
  });
}
