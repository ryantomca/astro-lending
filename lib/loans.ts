// Loan data and access rules.
// - A person sees a loan only if their email is on that loan (as "agent" or "client").
// - Only "agent" members can change a loan. Clients can only view.
import "server-only";
import { db } from "./db";
import type { User } from "./auth";

export type Role = "agent" | "client";
export type Loan = {
  id: string; borrower_name: string; property_address: string; loan_program: string; loan_purpose: string;
  purchase_price: number | null; loan_amount: number | null; interest_rate: number | null; apr: number | null;
  term_months: number | null; points: number | null; est_escrow: number | null; cash_to_close: number | null;
  rate_lock_expires: string | null; est_closing: string | null; notes: string; archived: boolean;
  updated_at: string;
  preapproval_max: number | null; preapproval_down_pct: number | null; preapproval_expires: string | null; preapproval_terms: string;
  summary: string; earnest_money: number | null; seller_credit: number | null;
  co_borrower_name: string;
  monthly_taxes: number | null; monthly_insurance: number | null; monthly_mi: number | null; monthly_hoa: number | null;
  closing_costs: number | null;
};
export type Milestone = { id: string; position: number; label: string; status: "todo" | "current" | "done"; done_on: string | null; due_on: string | null; note: string };
export type Condition = { id: string; description: string; category: string; status: "outstanding" | "submitted" | "cleared"; note: string; updated_at: string };
export type Member = { email: string; name: string; role: Role };

export const DEFAULT_MILESTONES = ["Pre-qualification", "Pre-approval", "Offer accepted", "Conditionally approved", "Approved", "Funded"];
export const CONDITION_CATEGORIES = ["Prior to approval", "Prior to docs", "Prior to funding", "At closing"];

const NUM_COLS = ["purchase_price", "loan_amount", "interest_rate", "apr", "points", "est_escrow", "cash_to_close", "preapproval_max", "preapproval_down_pct", "earnest_money", "seller_credit",
  "monthly_taxes", "monthly_insurance", "monthly_mi", "monthly_hoa", "closing_costs"] as const;

function shape<T extends Record<string, any>>(r: Record<string, any>): T {
  const o: Record<string, any> = { ...r };
  for (const k of NUM_COLS) if (k in o) o[k] = o[k] == null ? null : Number(o[k]);
  for (const k of ["rate_lock_expires", "est_closing", "done_on", "due_on", "preapproval_expires"]) if (o[k] instanceof Date) o[k] = o[k].toISOString().slice(0, 10);
  for (const k of ["updated_at"]) if (o[k] instanceof Date) o[k] = o[k].toISOString();
  return o as T;
}

/** The viewer's role on a loan, or null if they have no access. */
export async function roleOn(user: User, loanId: string): Promise<Role | null> {
  if (!/^[0-9a-f-]{36}$/i.test(loanId)) return null;
  const sql = await db();
  const rows = await sql`select role from loan_members where loan_id = ${loanId} and email = ${user.email}`;
  return (rows[0]?.role as Role) ?? null;
}

/** "Jane Doe and John Doe" when there is a co-borrower, otherwise just the borrower. */
export const borrowerNames = (l: Pick<Loan, "borrower_name" | "co_borrower_name">) =>
  l.co_borrower_name ? `${l.borrower_name} and ${l.co_borrower_name}` : l.borrower_name;

export async function listLoansFor(user: User) {
  const sql = await db();
  const rows = await sql`
    select l.id, l.borrower_name, l.co_borrower_name, l.property_address, l.loan_program, l.est_closing, l.archived, l.updated_at, m.role,
      (select label from milestones s where s.loan_id = l.id and s.status = 'current' order by position limit 1) as current_step,
      (select label from milestones s where s.loan_id = l.id and s.status = 'done' order by position desc limit 1) as last_done,
      (select count(*)::int from conditions c where c.loan_id = l.id and c.status <> 'cleared') as open_conditions
    from loans l join loan_members m on m.loan_id = l.id and m.email = ${user.email}
    order by l.archived, l.updated_at desc`;
  return rows.map((r) => shape<Loan & { role: Role; current_step: string | null; last_done: string | null; open_conditions: number }>(r));
}

export async function getLoanBundle(loanId: string) {
  const sql = await db();
  const [loans, milestones, conditions, members] = await Promise.all([
    sql`select * from loans where id = ${loanId}`,
    sql`select id, position, label, status, done_on, due_on, note from milestones where loan_id = ${loanId} order by position`,
    sql`select id, description, category, status, note, updated_at from conditions where loan_id = ${loanId}
        order by case status when 'outstanding' then 0 when 'submitted' then 1 else 2 end, created_at`,
    sql`select email, name, role from loan_members where loan_id = ${loanId} order by role, added_at`,
  ]);
  if (!loans[0]) return null;
  return {
    loan: shape<Loan>(loans[0]),
    milestones: milestones.map((r) => shape<Milestone>(r)),
    conditions: conditions.map((r) => shape<Condition>(r)),
    members: members as Member[],
  };
}

export async function recentActivity(loanId: string) {
  const sql = await db();
  return (await sql`select actor, action, at from audit_log where loan_id = ${loanId} order by at desc limit 25`) as
    { actor: string; action: string; at: Date }[];
}

export async function audit(loanId: string, actor: string, action: string) {
  const sql = await db();
  await sql`insert into audit_log (loan_id, actor, action) values (${loanId}, ${actor}, ${action.slice(0, 300)})`;
}

/** Monthly principal and interest from amount, annual rate (%) and term in months. */
export function monthlyPI(amount: number | null, rate: number | null, months: number | null) {
  if (!amount || rate == null || !months) return null;
  const r = rate / 100 / 12;
  return r === 0 ? amount / months : (amount * r) / (1 - Math.pow(1 + r, -months));
}

export type ContractReview = { id: string; file_name: string; extracted: import("./contract").ContractTerms; created_at: string };

/** The newest purchase-agreement reading that hasn't been applied or discarded yet. */
export async function pendingContractReview(loanId: string): Promise<ContractReview | null> {
  const sql = await db();
  const rows = await sql`select id, file_name, extracted, created_at from contract_reviews
    where loan_id = ${loanId} and applied_at is null and not discarded order by created_at desc limit 1`;
  return (rows[0] as ContractReview) ?? null;
}

export type UrlaReview = { id: string; file_name: string; extracted: import("./urla").UrlaFields; created_at: string };

/** Clears 1003 readings nobody applied or discarded within 3 days. */
export async function purgeOldUrlaReviews() {
  const sql = await db();
  await sql`delete from urla_reviews where created_at < now() - interval '3 days'`;
}

/** The 1003 reading waiting for review on an existing loan. */
export async function pendingUrlaReview(loanId: string): Promise<UrlaReview | null> {
  const sql = await db();
  const rows = await sql`select id, file_name, extracted, created_at from urla_reviews
    where loan_id = ${loanId} and created_at > now() - interval '3 days' order by created_at desc limit 1`;
  return (rows[0] as UrlaReview) ?? null;
}

/** A 1003 reading the agent uploaded to start a new loan. Only the agent who uploaded it can open it. */
export async function newLoanUrlaReview(id: string, user: User): Promise<UrlaReview | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const sql = await db();
  const rows = await sql`select id, file_name, extracted, created_at from urla_reviews
    where id = ${id} and loan_id is null and created_by = ${user.email} and created_at > now() - interval '3 days'`;
  return (rows[0] as UrlaReview) ?? null;
}

// ---- Share links ----

export type ShareLink = {
  id: string; token: string; label: string; audience: "borrower" | "agent"; show_terms: boolean;
  created_by: string; created_at: string; expires_at: string | null; revoked_at: string | null;
  last_viewed_at: string | null; view_count: number;
};

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : (v as string | null));

/** All share links on a loan, newest first (agents only). */
export async function shareLinksFor(loanId: string): Promise<ShareLink[]> {
  const sql = await db();
  const rows = await sql`select * from share_links where loan_id = ${loanId} order by revoked_at is not null, created_at desc`;
  return rows.map((r) => ({
    ...(r as ShareLink),
    created_at: iso(r.created_at)!, expires_at: iso(r.expires_at), revoked_at: iso(r.revoked_at), last_viewed_at: iso(r.last_viewed_at),
  }));
}

export const SHARE_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/** Looks up a live share link (not revoked, not expired, loan not archived) and records the view. */
export async function openShareLink(token: string) {
  if (!SHARE_TOKEN_RE.test(token)) return null;
  const sql = await db();
  const rows = await sql`update share_links s set view_count = view_count + 1, last_viewed_at = now()
    from loans l where s.token = ${token} and l.id = s.loan_id and s.revoked_at is null
      and (s.expires_at is null or s.expires_at > now()) and not l.archived
    returning s.loan_id, s.label, s.audience, s.show_terms, s.expires_at, s.view_count`;
  const r = rows[0];
  if (!r) return null;
  return { loanId: r.loan_id as string, label: r.label as string, audience: r.audience as "borrower" | "agent", showTerms: !!r.show_terms, expiresAt: iso(r.expires_at), firstView: Number(r.view_count) === 1 };
}
