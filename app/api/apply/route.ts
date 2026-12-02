// Receives a loan application from the website form and delivers it.
// Today: email to APPLY_TO_EMAIL via Resend. Later: also POST the same record to CRM_WEBHOOK_URL.

type Rec = Record<string, any>;

const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const money = (n: unknown) => (typeof n === "number" && n ? "$" + n.toLocaleString("en-US") : "");
const SERVED = new Set("AL AK AZ AR CA CO CT DE FL GA ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(" "));

function validate(r: Rec): string | null {
  const b = r?.borrower, p = r?.property, l = r?.loan;
  if (r?.schema !== "lead.v1" || !b || !p || !l) return "Malformed application.";
  if (!b.firstName || !b.lastName) return "Name is required.";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b.email || "")) return "A valid email is required.";
  if (String(b.phone || "").replace(/\D/g, "").length < 10) return "A valid phone is required.";
  if (!SERVED.has(p.state)) return "We do not lend in that state.";
  if (r?.consent?.contact !== true) return "Consent is required.";
  if (JSON.stringify(r).length > 20000) return "Application too large.";
  return null;
}

function emailHtml(r: Rec) {
  const b = r.borrower, p = r.property, l = r.loan, f = r.finances;
  const rows: [string, unknown][] = [
    ["Name", `${b.firstName} ${b.lastName}`], ["Email", b.email], ["Phone", b.phone], ["Prefers", b.contactPreference],
    ["Purpose", l.purpose], ["Program", l.program], ["Timeline", l.timeline],
    ["State / ZIP", `${p.state} ${p.zip || ""}`], ["Address", p.address], ["Occupancy", p.occupancy], ["Property type", p.type],
    ["Value / price", money(p.value)], ["Down payment", money(p.downPayment)], ["Current balance", money(p.currentBalance)],
    ["Credit (self-reported)", b.creditRange], ["First-time buyer", b.firstTimeBuyer ? "Yes" : "No"], ["Military / veteran", b.militaryOrVeteran ? "Yes" : "No"],
    ["Co-borrower", b.hasCoBorrower ? "Yes" : "No"], ["Employment", f?.employment], ["Years in line of work", f?.yearsInLine],
    ["Annual income", money(f?.annualIncome)], ["Assets", money(f?.assets)], ["Notes", r.notes],
  ];
  return `<h2 style="font-family:sans-serif">New application: ${esc(b.firstName)} ${esc(b.lastName)}</h2>
<table style="font-family:sans-serif;border-collapse:collapse">${rows
    .filter(([, v]) => v !== "" && v != null)
    .map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#555">${esc(k)}</td><td style="padding:4px 0"><b>${esc(v)}</b></td></tr>`)
    .join("")}</table>
<p style="font-family:sans-serif;color:#777;font-size:12px">Submitted ${esc(r.submittedAt)} from astrolending.io. Full record attached as JSON.</p>`;
}

export async function POST(req: Request) {
  let r: Rec;
  try { r = await req.json(); } catch { return Response.json({ error: "Bad request" }, { status: 400 }); }
  if (r.website) return Response.json({ ok: true }); // spam trap filled in: pretend success
  delete r.website;
  const err = validate(r);
  if (err) return Response.json({ error: err }, { status: 422 });
  r.receivedAt = new Date().toISOString();

  const key = process.env.RESEND_API_KEY, to = process.env.APPLY_TO_EMAIL, from = process.env.APPLY_FROM_EMAIL;
  if (!key || !to || !from) return Response.json({ error: `Email is not configured: missing ${[!key && "RESEND_API_KEY", !to && "APPLY_TO_EMAIL", !from && "APPLY_FROM_EMAIL"].filter(Boolean).join(", ")}` }, { status: 500 });

  const json = JSON.stringify(r, null, 2);
  const sent = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from, to: [to], reply_to: r.borrower.email,
      subject: `New loan application: ${r.borrower.firstName} ${r.borrower.lastName} (${r.loan.purpose}, ${r.property.state})`,
      html: emailHtml(r),
      attachments: [{ filename: "application.json", content: Buffer.from(json).toString("base64") }],
    }),
  });
  if (!sent.ok) {
    const body = await sent.text();
    console.error("Resend error", sent.status, body);
    let reason = "";
    try { reason = String(JSON.parse(body).message ?? ""); } catch {}
    return Response.json({ error: `Email service error (${sent.status})${reason ? ": " + reason.slice(0, 200) : ""}` }, { status: 502 });
  }

  // Later: forward the same record to a CRM or POS. Failure here never loses the application, since email already went out.
  const hook = process.env.CRM_WEBHOOK_URL;
  if (hook) await fetch(hook, { method: "POST", headers: { "Content-Type": "application/json" }, body: json }).catch((e) => console.error("CRM webhook failed", e));

  return Response.json({ ok: true });
}
