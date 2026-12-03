import { notFound } from "next/navigation";
import { ErrorBanner, Footer, Header, day, money, pct } from "@/components/chrome";
import { requireUser } from "@/lib/auth";
import { CONDITION_CATEGORIES, getLoanBundle, monthlyPI, pendingContractReview, recentActivity, roleOn, type Condition, type ContractReview, type Loan, type Milestone } from "@/lib/loans";
import * as A from "../../actions";
import { SubmitButton } from "@/components/submit-button";

export const dynamic = "force-dynamic";
// Reading a purchase agreement can take up to a minute or two.
export const maxDuration = 180;

const STATUS_LABEL = { todo: "Not started", current: "In progress", done: "Done" } as const;
const COND_LABEL = { outstanding: "Needed", submitted: "Submitted, under review", cleared: "Cleared" } as const;

export default async function LoanPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ e?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const { e } = await searchParams;
  const role = await roleOn(user, id);
  if (!role) notFound();
  const bundle = await getLoanBundle(id);
  if (!bundle) notFound();
  const { loan, milestones, conditions, members } = bundle;
  if (loan.archived && role === "client") notFound();
  const isAgent = role === "agent";
  const activity = isAgent ? await recentActivity(id) : [];
  const review = isAgent ? await pendingContractReview(id) : null;
  const Hidden = ({ section }: { section: string }) => (<><input type="hidden" name="loanId" value={id} /><input type="hidden" name="section" value={section} /></>);

  return (
    <>
      <Header email={user.email} />
      <main id="top">
        <p className="small"><a href="/portal">← {isAgent ? "All clients" : "Your loans"}</a></p>
        <h1>{isAgent ? loan.borrower_name : loan.property_address || "Your loan"}</h1>
        <p className="mut">{[isAgent ? loan.property_address : "", loan.loan_purpose, loan.loan_program].filter(Boolean).join(" · ")}{loan.archived && " · Archived"}</p>
        <ErrorBanner code={e} />

        {(loan.summary || isAgent) && (
          <section id="summary">
            <h2>Transaction summary</h2>
            {loan.summary ? <div className="panel" style={{ whiteSpace: "pre-wrap" }}>{loan.summary}</div>
              : <p className="mut">No summary yet. Write one below, or upload the purchase agreement and one will be drafted for you.</p>}
            {isAgent && (
              <details>
                <summary>Edit summary</summary>
                <form action={A.saveSummary} className="stack">
                  <Hidden section="summary" />
                  <textarea name="summary" defaultValue={loan.summary} maxLength={2000} rows={5} placeholder="A few sentences the client will see at the top of their portal." />
                  <div><button className="btn sm">Save summary</button></div>
                </form>
              </details>
            )}
          </section>
        )}

        {isAgent && <ContractSection loanId={id} review={review} Hidden={Hidden} />}

        <section id="tracker">
          <h2>Loan progress</h2>
          <Tracker milestones={milestones} />
          {isAgent && <MilestoneEditor milestones={milestones} Hidden={Hidden} />}
        </section>

        <section id="terms">
          <h2>Loan terms</h2>
          <Terms loan={loan} />
          {loan.notes && <p className="note" style={{ marginTop: 12, whiteSpace: "pre-wrap" }}>{loan.notes}</p>}
          {isAgent && <TermsEditor loan={loan} Hidden={Hidden} />}
        </section>

        <Letter loan={loan} isAgent={isAgent} />

        <section id="conditions">
          <h2>Underwriting conditions</h2>
          <p className="mut small">Items the underwriter needs before your loan can move forward. Send documents to your loan officer, not through this page.</p>
          <Conditions conditions={conditions} isAgent={isAgent} Hidden={Hidden} />
        </section>

        {isAgent && (
          <section id="people">
            <h2>Who can see this loan</h2>
            <div className="panel">
              <table>
                <tbody>
                  {members.map((m) => (
                    <tr key={m.email}>
                      <td>{m.name && <b>{m.name} </b>}<span className="mut">{m.email}</span></td>
                      <td><span className={`pill ${m.role}`}>{m.role === "agent" ? "Agent (can edit)" : "Client (view only)"}</span></td>
                      <td style={{ textAlign: "right" }}>
                        {m.email !== user.email && (
                          <form action={A.removeMember}><Hidden section="people" /><input type="hidden" name="email" value={m.email} /><button className="btn danger sm">Remove</button></form>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <details>
                <summary>Add a person</summary>
                <form action={A.addMember} className="stack">
                  <Hidden section="people" />
                  <div className="grid">
                    <label>Email *<input name="email" type="email" required maxLength={254} /></label>
                    <label>Name<input name="name" maxLength={120} /></label>
                    <label>Access
                      <select name="role"><option value="client">Client: view only (borrower, co-borrower)</option><option value="agent">Agent: can edit (realtor, processor)</option></select>
                    </label>
                  </div>
                  <label className="check"><input type="checkbox" name="send_invite" defaultChecked /> Email them an invitation</label>
                  <div><button className="btn sm">Add</button></div>
                </form>
              </details>
            </div>
          </section>
        )}

        {isAgent && (
          <section id="activity">
            <h2>Recent activity</h2>
            <div className="panel small">
              {activity.length === 0 ? <span className="mut">Nothing yet.</span> : (
                <table><tbody>{activity.map((a, i) => (
                  <tr key={i}><td className="mut" style={{ whiteSpace: "nowrap" }}>{new Date(a.at).toLocaleString("en-US", { timeZone: "America/Los_Angeles", dateStyle: "medium", timeStyle: "short" })}</td><td>{a.actor}</td><td>{a.action}</td></tr>
                ))}</tbody></table>
              )}
            </div>
            <form action={A.setArchived} style={{ marginTop: 14 }}>
              <Hidden section="top" />
              <input type="hidden" name="archived" value={loan.archived ? "0" : "1"} />
              <button className="btn ghost sm">{loan.archived ? "Restore this loan" : "Archive this loan (hides it from the client)"}</button>
            </form>
          </section>
        )}
      </main>
      <Footer />
    </>
  );
}

function Tracker({ milestones }: { milestones: Milestone[] }) {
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

type HiddenT = (p: { section: string }) => React.ReactElement;

function MilestoneEditor({ milestones, Hidden }: { milestones: Milestone[]; Hidden: HiddenT }) {
  return (
    <details>
      <summary>Edit milestones</summary>
      {milestones.map((m, i) => (
        <form key={m.id} action={A.saveMilestone} className="edit-row">
          <Hidden section="tracker" />
          <input type="hidden" name="id" value={m.id} />
          <label>Step<input name="label" defaultValue={m.label} required maxLength={80} /></label>
          <label>Status
            <select name="status" defaultValue={m.status}>
              <option value="todo">Not started</option><option value="current">In progress</option><option value="done">Done</option>
            </select>
          </label>
          <label>Due date<input name="due_on" type="date" defaultValue={m.due_on ?? ""} /></label>
          <label>Date done<input name="done_on" type="date" defaultValue={m.done_on ?? ""} /></label>
          <label className="wide">Note for client<input name="note" defaultValue={m.note} maxLength={500} /></label>
          <div className="row wide" style={{ gap: 4 }}>
            <button className="btn sm">Save</button>
            <label className="check small" title="Email the borrower when this step changes"><input type="checkbox" name="notify" /> Email client</label>
            <button className="btn link" formAction={A.moveMilestone} name="dir" value="up" disabled={i === 0} aria-label="Move up">↑</button>
            <button className="btn link" formAction={A.moveMilestone} name="dir" value="down" disabled={i === milestones.length - 1} aria-label="Move down">↓</button>
            <button className="btn link" formAction={A.deleteMilestone} style={{ color: "var(--err)" }}>Remove</button>
          </div>
        </form>
      ))}
      <form action={A.addMilestone} className="row" style={{ marginTop: 14 }}>
        <Hidden section="tracker" />
        <input name="label" placeholder="New step, e.g. Appraisal received" required maxLength={80} style={{ flex: "1 1 16em" }} />
        <button className="btn sm">Add step</button>
      </form>
    </details>
  );
}

function Terms({ loan }: { loan: Loan }) {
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

function TermsEditor({ loan, Hidden }: { loan: Loan; Hidden: HiddenT }) {
  const f = (name: keyof Loan, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label>{label}<input name={name} defaultValue={(loan[name] as string | number | null) ?? ""} {...extra} /></label>
  );
  return (
    <details>
      <summary>Edit loan terms</summary>
      <form action={A.updateTerms} className="stack">
        <Hidden section="terms" />
        <div className="grid">
          {f("borrower_name", "Borrower name *", { required: true, maxLength: 120 })}
          {f("property_address", "Property address", { maxLength: 200 })}
          {f("loan_purpose", "Purpose", { maxLength: 40 })}
          {f("loan_program", "Program", { maxLength: 80 })}
          {f("purchase_price", "Purchase price / value ($)", { inputMode: "decimal" })}
          {f("loan_amount", "Loan amount ($)", { inputMode: "decimal" })}
          {f("interest_rate", "Interest rate (%)", { inputMode: "decimal" })}
          {f("apr", "APR (%)", { inputMode: "decimal" })}
          {f("term_months", "Term (months)", { inputMode: "numeric", placeholder: "360" })}
          {f("points", "Points", { inputMode: "decimal" })}
          {f("est_escrow", "Monthly taxes, ins., HOA, MI ($)", { inputMode: "decimal" })}
          {f("cash_to_close", "Est. cash to close ($)", { inputMode: "decimal" })}
          {f("earnest_money", "Earnest money ($)", { inputMode: "decimal" })}
          {f("seller_credit", "Seller credit ($)", { inputMode: "decimal" })}
          {f("rate_lock_expires", "Rate lock expires", { type: "date" })}
          {f("est_closing", "Est. closing date", { type: "date" })}
        </div>
        <h3 style={{ marginTop: 8 }}>Pre-approval letter</h3>
        <div className="grid">
          {f("preapproval_max", "Max pre-approval purchase price ($)", { inputMode: "decimal", placeholder: "Blank = letters off" })}
          {f("preapproval_down_pct", "Down payment on letter (%)", { inputMode: "decimal", placeholder: "20" })}
          {f("preapproval_expires", "Pre-approval valid through", { type: "date" })}
        </div>
        <label>Extra conditions on the letter (one per line, optional)<textarea name="preapproval_terms" defaultValue={loan.preapproval_terms} maxLength={1000} /></label>
        <label>Note shown to the client<textarea name="notes" defaultValue={loan.notes} maxLength={2000} /></label>
        <p className="small mut" style={{ margin: 0 }}>Monthly principal &amp; interest is calculated from loan amount, rate, and term. Don&apos;t enter SSNs, dates of birth, or account numbers.</p>
        <div><button className="btn sm">Save terms</button></div>
      </form>
    </details>
  );
}

function Conditions({ conditions, isAgent, Hidden }: { conditions: Condition[]; isAgent: boolean; Hidden: HiddenT }) {
  const open = conditions.filter((c) => c.status !== "cleared").length;
  return (
    <div className="panel">
      <p style={{ marginBottom: 6 }}><b>{open}</b> open of {conditions.length}</p>
      {conditions.length === 0 && <p className="mut" style={{ margin: 0 }}>No conditions yet.</p>}
      {conditions.map((c) =>
        isAgent ? (
          <form key={c.id} action={A.saveCondition} className="edit-row">
            <Hidden section="conditions" />
            <input type="hidden" name="id" value={c.id} />
            <label>Condition<input name="description" defaultValue={c.description} required maxLength={500} /></label>
            <label>Type<select name="category" defaultValue={c.category}>{CONDITION_CATEGORIES.map((x) => <option key={x}>{x}</option>)}</select></label>
            <label>Status
              <select name="status" defaultValue={c.status}><option value="outstanding">Needed</option><option value="submitted">Submitted</option><option value="cleared">Cleared</option></select>
            </label>
            <label className="wide">Note for client<input name="note" defaultValue={c.note} maxLength={500} /></label>
            <div className="row wide" style={{ gap: 4 }}>
              <button className="btn sm">Save</button>
              <button className="btn link" formAction={A.deleteCondition} style={{ color: "var(--err)" }}>Remove</button>
            </div>
          </form>
        ) : (
          <div key={c.id} className={`cond ${c.status}`}>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <span className="desc">{c.description}</span>
              <span className={`pill ${c.status}`}>{COND_LABEL[c.status]}</span>
            </div>
            <div className="small mut">{c.category}{c.note && ` · ${c.note}`}</div>
          </div>
        ),
      )}
      {isAgent && (
        <form action={A.addCondition} className="row" style={{ marginTop: 14 }}>
          <Hidden section="conditions" />
          <input name="description" placeholder="e.g. Two most recent bank statements, all pages" required maxLength={500} style={{ flex: "3 1 18em" }} />
          <select name="category" style={{ flex: "1 1 10em" }}>{CONDITION_CATEGORIES.map((x) => <option key={x}>{x}</option>)}</select>
          <button className="btn sm">Add condition</button>
        </form>
      )}
    </div>
  );
}

function Letter({ loan, isAgent }: { loan: Loan; isAgent: boolean }) {
  const today = new Date().toISOString().slice(0, 10);
  const expired = !!loan.preapproval_expires && loan.preapproval_expires < today;
  if (!loan.preapproval_max) {
    return isAgent ? (
      <section id="letter">
        <h2>Pre-approval letter</h2>
        <p className="note">Letters are off for this loan. To turn them on, open <b>Edit loan terms</b> below and set the maximum pre-approval purchase price.</p>
      </section>
    ) : null;
  }
  const down = loan.preapproval_down_pct ?? 20;
  return (
    <section id="letter">
      <h2>Pre-approval letter</h2>
      <div className="panel">
        <p>
          Pre-approved up to <b>{money(loan.preapproval_max)}</b> purchase price with {+down.toFixed(2)}% down
          {loan.preapproval_expires && <>, valid through <b>{day(loan.preapproval_expires)}</b></>}.
          Make a letter for the exact price of your offer so sellers don&apos;t see your maximum.
        </p>
        {expired ? (
          <p className="alert" style={{ margin: 0 }}>This pre-approval has expired. {isAgent ? "Update the date in Edit loan terms to renew it." : "Contact your loan officer to renew it."}</p>
        ) : (
          <form method="post" action={`/portal/loan/${loan.id}/letter`} className="row" style={{ alignItems: "end" }}>
            <label style={{ flex: "1 1 12em" }}>Purchase price on letter ($)
              <input name="price" type="number" min={1000} max={loan.preapproval_max} step={1} required defaultValue={loan.preapproval_max} />
            </label>
            <label style={{ flex: "2 1 18em" }}>Property address (optional)
              <input name="property" maxLength={200} defaultValue={loan.property_address} placeholder="To be determined" />
            </label>
            <button className="btn">Download PDF letter</button>
          </form>
        )}
      </div>
    </section>
  );
}

function ContractSection({ loanId, review, Hidden }: { loanId: string; review: ContractReview | null; Hidden: HiddenT }) {
  return (
    <section id="contract">
      <h2>Purchase agreement</h2>
      {review ? <ContractReviewForm review={review} Hidden={Hidden} /> : (
        <div className="panel">
          <p className="small mut">Upload the signed purchase agreement (PDF, up to 4 MB, include counter offers and addenda). Claude reads it and
            fills in the price, earnest money, contingency deadlines, closing date, and a short summary for you to check before anything is saved.
            The PDF itself isn&apos;t stored in the portal.</p>
          <form action={A.readContract} className="row">
            <Hidden section="contract" />
            <input type="file" name="contract" accept="application/pdf,.pdf" required style={{ flex: "1 1 18em" }} />
            <SubmitButton label="Read agreement" pending="Reading… this can take a minute" />
          </form>
        </div>
      )}
    </section>
  );
}

function ContractReviewForm({ review, Hidden }: { review: ContractReview; Hidden: HiddenT }) {
  const t = review.extracted;
  const row = (key: string, label: string, value: string | number | null, type: "text" | "date" | "money" = "text") => (
    <div className="review-row" key={key}>
      <label className="check"><input type="checkbox" name={`use_${key}`} defaultChecked={value != null && value !== ""} /> {label}</label>
      <input name={key} type={type === "date" ? "date" : "text"} inputMode={type === "money" ? "decimal" : undefined} defaultValue={value ?? ""} />
    </div>
  );
  return (
    <div className="panel">
      <p className="small mut">Read from <b>{review.file_name || "purchase agreement"}</b>. Check every value against the contract, fix anything wrong,
        untick what you don&apos;t want, then apply. Nothing on the loan has changed yet.</p>
      {(t.buyers.length > 0 || t.sellers.length > 0) && (
        <p className="small">Buyers: <b>{t.buyers.join(", ") || "—"}</b> · Sellers: <b>{t.sellers.join(", ") || "—"}</b>
          {t.loan_type && <> · Financing: <b>{t.loan_type}</b></>}{t.escrow_company && <> · Escrow: <b>{t.escrow_company}</b></>}</p>
      )}
      {t.review_notes.length > 0 && (
        <div className="note" style={{ marginBottom: 14 }}><b>Double-check:</b><ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>{t.review_notes.map((n, i) => <li key={i}>{n}</li>)}</ul></div>
      )}
      <form action={A.applyContract} className="stack">
        <Hidden section="tracker" />
        <input type="hidden" name="reviewId" value={review.id} />
        <h3 style={{ margin: 0 }}>Loan terms</h3>
        <div className="review-grid">
          {row("property_address", "Property address", t.property_address)}
          {row("purchase_price", "Purchase price", t.purchase_price, "money")}
          {row("loan_amount", "Loan amount", t.loan_amount, "money")}
          {row("earnest_money", "Earnest money", t.earnest_money, "money")}
          {row("seller_credit", "Seller credit", t.seller_credit, "money")}
        </div>
        <h3 style={{ margin: "8px 0 0" }}>Tracker dates</h3>
        <div className="review-grid">
          {row("acceptance_date", "Offer accepted (marks that step done)", t.acceptance_date, "date")}
          {row("earnest_money_due", "Earnest money deposit due", t.earnest_money_due, "date")}
          {row("inspection_contingency", "Inspection contingency removal", t.inspection_contingency, "date")}
          {row("appraisal_contingency", "Appraisal contingency removal", t.appraisal_contingency, "date")}
          {row("loan_contingency", "Loan contingency removal", t.loan_contingency, "date")}
          {row("close_of_escrow", "Close of escrow (sets est. closing date)", t.close_of_escrow, "date")}
        </div>
        <label className="check"><input type="checkbox" name="use_summary" defaultChecked /> Transaction summary (the client sees this)</label>
        <textarea name="summary" defaultValue={t.summary} maxLength={2000} rows={5} />
        <div className="row">
          <button className="btn">Apply to loan</button>
          <button className="btn ghost" formAction={A.discardContract} formNoValidate>Discard</button>
        </div>
      </form>
    </div>
  );
}
