// Read-only pieces of a loan, shared by the signed-in portal and the no-sign-in share page.
import { day, money, pct } from "@/components/chrome";
import { monthlyPI, type Condition, type Loan, type Milestone } from "@/lib/loans";

const STATUS_LABEL = { todo: "Not started", current: "In progress", done: "Done" } as const;
const COND_LABEL = { outstanding: "Needed", submitted: "Submitted, under review", cleared: "Cleared" } as const;

export function Tracker({ milestones }: { milestones: Milestone[] }) {
  const today = new Date().toISOString().slice(0, 10);
  if (!milestones.length) return <p className="mut">No milestones yet.</p>;
  return (
    <ol className="track">
      {milestones.map((m, i) => (
        <li key={m.id} className={m.status} aria-current={m.status === "current" ? "step" : undefined}>
          <span className="dot">{m.status === "done" ? "✓" : i + 1}</span>
          <b>{m.label}</b>
          <small>{m.status === "done" ? day(m.done_on) : STATUS_LABEL[m.status]}</small>
          {m.status !== "done" && m.due_on && <small className={m.due_on < today ? "overdue" : "due"}>Due {day(m.due_on)}</small>}
          {m.note && <small style={{ marginTop: 4 }}>{m.note}</small>}
        </li>
      ))}
    </ol>
  );
}

type Line = { label: string; value: string; note?: string; total?: boolean; muted?: boolean };
type Group = { title: string; lines: Line[] };

const has = (n: number | null | undefined): n is number => n != null && Number.isFinite(n);
const yearsOrMonths = (m: number) => (m % 12 === 0 ? `${m / 12} years` : `${m} months`);

/** Mortgage insurance has a different name depending on the program. */
function miLabel(program: string) {
  if (/\bFHA\b/i.test(program)) return "Mortgage insurance (MIP)";
  if (/\bUSDA\b/i.test(program)) return "USDA annual fee";
  if (/\bVA\b/i.test(program)) return "Mortgage insurance";
  return "Mortgage insurance (PMI)";
}

/** The loan's terms as label/value lines in three groups. Lines without a value are left out. */
export function termGroups(loan: Loan): Group[] {
  const pi = monthlyPI(loan.loan_amount, loan.interest_rate, loan.term_months);
  const itemized = [loan.monthly_taxes, loan.monthly_insurance, loan.monthly_mi, loan.monthly_hoa];
  const anyItemized = itemized.some(has);
  const housing = [...itemized, loan.est_escrow].filter(has);
  const monthly: Line[] = [];
  const add = (lines: Line[], label: string, n: number | null | undefined, fmt: (n: number) => string, note?: string) => {
    if (has(n)) lines.push({ label, value: fmt(n), note });
  };
  const m$ = (n: number) => money(n, true);
  // Taxes, insurance, MI and HOA always get their own line so the payment is broken out the same way on every loan.
  // 0 means "none"; blank means the loan officer hasn't entered it yet.
  const piti = (label: string, n: number | null | undefined) =>
    monthly.push(has(n) ? { label, value: n === 0 ? "None" : m$(n), muted: n === 0 } : { label, value: "Not entered yet", muted: true });
  if (pi != null || housing.length) {
    add(monthly, "Principal & interest", pi, m$);
    piti("Property taxes", loan.monthly_taxes);
    piti("Homeowners insurance", loan.monthly_insurance);
    piti(miLabel(loan.loan_program), loan.monthly_mi);
    piti("HOA dues", loan.monthly_hoa);
    add(monthly, anyItemized ? "Other housing costs" : "Taxes, insurance, HOA & MI combined", loan.est_escrow, m$,
      anyItemized ? undefined : "Not yet split into the lines above");
  }
  if (pi != null && housing.length) {
    monthly.push({ label: "Est. monthly payment", value: m$(pi + housing.reduce((a, b) => a + b, 0)), total: true });
  }

  const purchase = loan.loan_purpose === "Purchase";
  const down = purchase && has(loan.purchase_price) && has(loan.loan_amount) && loan.purchase_price > loan.loan_amount
    ? loan.purchase_price - loan.loan_amount : null;
  const ltv = has(loan.loan_amount) && loan.purchase_price ? (loan.loan_amount / loan.purchase_price) * 100 : null;
  const details: Line[] = [];
  add(details, purchase ? "Purchase price" : "Home value", loan.purchase_price, (n) => money(n));
  add(details, "Loan amount", loan.loan_amount, (n) => money(n));
  add(details, "Loan-to-value", ltv, (n) => `${n.toFixed(1)}%`);
  add(details, "Interest rate", loan.interest_rate, (n) => pct(n));
  add(details, "APR", loan.apr, (n) => pct(n));
  add(details, "Term", loan.term_months, yearsOrMonths);
  add(details, "Points", loan.points, String);
  if (loan.rate_lock_expires) details.push({ label: "Rate locked until", value: day(loan.rate_lock_expires) });
  if (loan.est_closing) details.push({ label: "Est. closing date", value: day(loan.est_closing) });

  const cash: Line[] = [];
  add(cash, "Down payment", down, (n) => money(n), has(loan.purchase_price) && down != null ? `${((down / loan.purchase_price) * 100).toFixed(1)}% of price` : undefined);
  add(cash, "Est. closing costs", loan.closing_costs, (n) => money(n));
  add(cash, "Earnest money", loan.earnest_money, (n) => `−${money(n)}`, "Already paid, credited at closing");
  add(cash, "Seller credit", loan.seller_credit, (n) => `−${money(n)}`);
  add(cash, "Est. cash to close", loan.cash_to_close, (n) => money(n));
  const last = cash[cash.length - 1];
  if (last?.label === "Est. cash to close" && cash.length > 1) last.total = true;

  return [
    { title: "Monthly payment", lines: monthly },
    { title: "Loan details", lines: details },
    { title: "Cash to close", lines: cash },
  ].filter((g) => g.lines.length > 0);
}

/** Which of taxes, insurance, MI and HOA the loan officer still needs to enter. */
export function missingPiti(loan: Loan) {
  return ([["property taxes", loan.monthly_taxes], ["homeowners insurance", loan.monthly_insurance], ["mortgage insurance", loan.monthly_mi], ["HOA dues", loan.monthly_hoa]] as const)
    .filter(([, n]) => !has(n)).map(([k]) => k);
}

export function Terms({ loan }: { loan: Loan }) {
  const groups = termGroups(loan);
  if (!groups.length) return <p className="mut">Loan terms haven&apos;t been entered yet.</p>;
  return (
    <div className="terms">
      {groups.map((g) => (
        <div key={g.title} className="terms-group">
          <h3>{g.title}</h3>
          <dl>
            {g.lines.map((l) => (
              <div key={l.label} className={l.total ? "total" : l.muted ? "muted" : undefined}>
                <dt>{l.label}{l.note && <small>{l.note}</small>}</dt>
                <dd>{l.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  );
}

export function ConditionItem({ c }: { c: Condition }) {
  return (
    <div className={`cond ${c.status}`}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <span className="desc">{c.description}</span>
        <span className={`pill ${c.status}`}>{COND_LABEL[c.status]}</span>
      </div>
      <div className="small mut">{c.category}{c.note && ` · ${c.note}`}</div>
    </div>
  );
}
