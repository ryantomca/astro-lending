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

export function Terms({ loan }: { loan: Loan }) {
  const pi = monthlyPI(loan.loan_amount, loan.interest_rate, loan.term_months);
  const total = pi != null ? pi + (loan.est_escrow ?? 0) : null;
  const ltv = loan.loan_amount && loan.purchase_price ? (loan.loan_amount / loan.purchase_price) * 100 : null;
  const cells: [string, string, boolean?][] = [
    ["Est. monthly payment", money(total, true), true],
    ["Principal & interest", money(pi, true)],
    ["Taxes, insurance, HOA, MI", money(loan.est_escrow, true)],
    ["Loan amount", money(loan.loan_amount)],
    ["Purchase price / value", money(loan.purchase_price)],
    ["Down payment", loan.purchase_price && loan.loan_amount ? money(loan.purchase_price - loan.loan_amount) : "—"],
    ["Loan-to-value", ltv == null ? "—" : `${ltv.toFixed(1)}%`],
    ["Interest rate", pct(loan.interest_rate)],
    ["APR", pct(loan.apr)],
    ["Term", loan.term_months ? (loan.term_months % 12 === 0 ? `${loan.term_months / 12} years` : `${loan.term_months} months`) : "—"],
    ["Points", loan.points == null ? "—" : String(loan.points)],
    ["Est. cash to close", money(loan.cash_to_close)],
    ["Earnest money", money(loan.earnest_money)],
    ["Seller credit", money(loan.seller_credit)],
    ["Rate lock expires", day(loan.rate_lock_expires)],
    ["Est. closing date", day(loan.est_closing)],
  ];
  return (
    <dl className="terms" style={{ margin: 0 }}>
      {cells.map(([k, v, hl]) => <div key={k} className={hl ? "hl" : ""}><dt>{k}</dt><dd>{v}</dd></div>)}
    </dl>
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
