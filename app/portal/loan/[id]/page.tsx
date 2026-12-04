import { notFound } from "next/navigation";
import { ErrorBanner, Footer, Header, day, money } from "@/components/chrome";
import { ConditionItem, DEFAULT_CLOSING_COST_PCT, Terms, Tracker, missingPiti } from "@/components/loan-view";
import { requireUser } from "@/lib/auth";
import { siteUrl } from "@/lib/email";
import { CONDITION_CATEGORIES, borrowerNames, getLoanBundle, pendingContractReview, pendingUrlaReview, type Member, type UrlaReview, recentActivity, roleOn, shareLinksFor, type Condition, type ContractReview, type Loan, type Milestone, type ShareLink } from "@/lib/loans";
import * as A from "../../actions";
import { SubmitButton } from "@/components/submit-button";
import { CopyButton } from "@/components/copy-button";
import { portalPurpose, programLabel, urlaOther } from "@/lib/urla";

export const dynamic = "force-dynamic";
// Reading a purchase agreement or 1003 can take up to a minute or two.
export const maxDuration = 180;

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
  const urla = isAgent ? await pendingUrlaReview(id) : null;
  const links = isAgent ? await shareLinksFor(id) : [];
  const Hidden = ({ section }: { section: string }) => (<><input type="hidden" name="loanId" value={id} /><input type="hidden" name="section" value={section} /></>);

  return (
    <>
      <Header email={user.email} />
      <main id="top">
        <p className="small"><a href="/portal">← {isAgent ? "All clients" : "Your loans"}</a></p>
        <h1>{isAgent ? borrowerNames(loan) : loan.property_address || "Your loan"}</h1>
        <p className="mut">{[isAgent ? loan.property_address : "", loan.loan_purpose, loan.loan_program].filter(Boolean).join(" · ")}{loan.archived && " · Archived"}</p>
        {!isAgent && loan.co_borrower_name && <p className="small mut" style={{ marginTop: -8 }}>Borrowers: {borrowerNames(loan)}</p>}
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

        {isAgent && <UrlaSection review={urla} members={members} Hidden={Hidden} />}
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
          {isAgent && missingPiti(loan).length > 0 && (
            <p className="note" style={{ marginTop: 12 }}>Still to enter: <b>{missingPiti(loan).join(", ")}</b>. Add them under <b>Edit loan terms</b> → Monthly payment
              (enter 0 for none, e.g. no HOA).{loan.est_escrow != null && " Then clear or reduce “Other housing costs” so the combined amount isn’t counted twice."}</p>
          )}
          {isAgent && <TermsEditor loan={loan} Hidden={Hidden} open={missingPiti(loan).length > 0} />}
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

        {isAgent && <ShareSection loanId={id} links={links} Hidden={Hidden} />}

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

function TermsEditor({ loan, Hidden, open }: { loan: Loan; Hidden: HiddenT; open?: boolean }) {
  const f = (name: keyof Loan, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label>{label}<input name={name} defaultValue={(loan[name] as string | number | null) ?? ""} {...extra} /></label>
  );
  return (
    <details open={open}>
      <summary>Edit loan terms</summary>
      <form action={A.updateTerms} className="stack">
        <Hidden section="terms" />
        <h3 style={{ margin: 0 }}>Monthly payment</h3>
        <p className="small mut" style={{ margin: 0 }}>Principal &amp; interest is calculated from loan amount, rate, and term below. Enter 0 for none (e.g. no HOA or no mortgage insurance); blank shows “Not entered yet”.</p>
        <div className="grid">
          {f("monthly_taxes", "Property taxes / mo ($)", { inputMode: "decimal" })}
          {f("monthly_insurance", "Homeowners insurance / mo ($)", { inputMode: "decimal" })}
          {f("monthly_mi", "Mortgage insurance (PMI/MIP) / mo ($)", { inputMode: "decimal" })}
          {f("monthly_hoa", "HOA dues / mo ($)", { inputMode: "decimal" })}
          {f("est_escrow", "Other housing costs / mo ($)", { inputMode: "decimal", placeholder: "Anything not listed above" })}
        </div>
        <h3 style={{ marginTop: 8 }}>Loan</h3>
        <div className="grid">
          {f("borrower_name", "Borrower name *", { required: true, maxLength: 120 })}
          {f("co_borrower_name", "Co-borrower name", { maxLength: 120, placeholder: "Optional" })}
          {f("property_address", "Property address", { maxLength: 200 })}
          {f("loan_purpose", "Purpose", { maxLength: 40 })}
          {f("loan_program", "Program", { maxLength: 80 })}
          {f("purchase_price", "Purchase price / value ($)", { inputMode: "decimal" })}
          {f("loan_amount", "Loan amount ($)", { inputMode: "decimal" })}
          {f("interest_rate", "Interest rate (%)", { inputMode: "decimal" })}
          {f("apr", "APR (%)", { inputMode: "decimal" })}
          {f("term_months", "Term (months)", { inputMode: "numeric", placeholder: "360" })}
          {f("points", "Points", { inputMode: "decimal" })}
          {f("rate_lock_expires", "Rate lock expires", { type: "date" })}
          {f("est_closing", "Est. closing date", { type: "date" })}
        </div>
        <h3 style={{ marginTop: 8 }}>Cash to close</h3>
        <div className="grid">
          {f("closing_costs", "Est. closing costs ($)", { inputMode: "decimal", placeholder: `Blank = ${DEFAULT_CLOSING_COST_PCT}% of price / value` })}
          {f("earnest_money", "Earnest money ($)", { inputMode: "decimal" })}
          {f("seller_credit", "Seller credit ($)", { inputMode: "decimal" })}
          {f("cash_to_close", "Est. cash to close ($)", { inputMode: "decimal" })}
        </div>
        <h3 style={{ marginTop: 8 }}>Pre-approval letter</h3>
        <div className="grid">
          {f("preapproval_max", "Max pre-approval purchase price ($)", { inputMode: "decimal", placeholder: "Blank = letters off" })}
          {f("preapproval_down_pct", "Down payment on letter (%)", { inputMode: "decimal", placeholder: "20" })}
          {f("preapproval_expires", "Pre-approval valid through", { type: "date" })}
        </div>
        <label>Extra conditions on the letter (one per line, optional)<textarea name="preapproval_terms" defaultValue={loan.preapproval_terms} maxLength={1000} /></label>
        <label>Note shown to the client<textarea name="notes" defaultValue={loan.notes} maxLength={2000} /></label>
        <p className="small mut" style={{ margin: 0 }}>Don&apos;t enter SSNs, dates of birth, or account numbers.</p>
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
          <ConditionItem key={c.id} c={c} />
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

function UrlaSection({ review, members, Hidden }: { review: UrlaReview | null; members: Member[]; Hidden: HiddenT }) {
  return (
    <section id="urla">
      <h2>Loan application (1003)</h2>
      {review ? <UrlaReviewForm review={review} members={members} Hidden={Hidden} /> : (
        <details className="panel">
          <summary>Update this loan from a 1003</summary>
          <p className="small mut">Upload the borrower&apos;s loan application (PDF or MISMO 3.x XML, up to 4 MB). Claude reads the borrower and co-borrower names and
            emails, property, and loan terms for you to check before anything is saved. The file isn&apos;t stored, and SSNs, dates of birth, income,
            assets, and declarations are never saved or shown to the client.</p>
          <form action={A.readUrlaForLoan} className="row">
            <Hidden section="urla" />
            <input type="file" name="urla" accept="application/pdf,.pdf,application/xml,text/xml,.xml" required style={{ flex: "1 1 18em" }} />
            <SubmitButton label="Read 1003" pending="Reading… this can take a minute" />
          </form>
        </details>
      )}
    </section>
  );
}

function UrlaReviewForm({ review, members, Hidden }: { review: UrlaReview; members: Member[]; Hidden: HiddenT }) {
  const t = review.extracted;
  const onLoan = (email: string | null | undefined) => !!email && members.some((m) => m.email === email);
  const row = (key: string, label: string, value: string | number | null | undefined, opts: { money?: boolean; checked?: boolean } = {}) => (
    <div className="review-row" key={key}>
      <label className="check"><input type="checkbox" name={`use_${key}`} defaultChecked={opts.checked ?? (value != null && value !== "")} /> {label}</label>
      <input name={key} inputMode={opts.money ? "decimal" : undefined} defaultValue={value ?? ""} />
    </div>
  );
  const emailRow = (key: "borrower" | "co_borrower", label: string, email: string | null | undefined) => (
    <div className="review-row" key={key}>
      <label className="check"><input type="checkbox" name={`use_${key}_email`} defaultChecked={!!email && !onLoan(email)} />
        {label}{onLoan(email) && <span className="small mut"> (already on the loan)</span>}</label>
      <input name={`${key}_email`} type="email" defaultValue={email ?? ""} />
    </div>
  );
  return (
    <div className="panel">
      <p className="small mut">Read from <b>{review.file_name || "the 1003"}</b>. Check every value against the application, fix anything wrong,
        untick what you don&apos;t want, then apply. Nothing on the loan has changed yet.</p>
      {(t.occupancy || t.mortgage_type || t.lender_loan_number) && (
        <p className="small">{[t.mortgage_type && `Type: ${t.mortgage_type}`, t.occupancy, t.lender_loan_number && `Loan #${t.lender_loan_number}`].filter(Boolean).join(" · ")}</p>
      )}
      {t.other_borrowers.length > 0 && <p className="small">Also on the application: <b>{t.other_borrowers.join(", ")}</b> (add them under People if they need access).</p>}
      {t.review_notes.length > 0 && (
        <div className="note" style={{ marginBottom: 14 }}><b>Double-check:</b><ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>{t.review_notes.map((n, i) => <li key={i}>{n}</li>)}</ul></div>
      )}
      <form action={A.applyUrla} className="stack">
        <Hidden section="terms" />
        <input type="hidden" name="reviewId" value={review.id} />
        <h3 style={{ margin: 0 }}>Borrowers</h3>
        <div className="review-grid">
          {row("borrower_name", "Borrower name", t.borrower?.name)}
          {emailRow("borrower", "Give borrower email portal access", t.borrower?.email)}
          {row("co_borrower_name", "Co-borrower name", t.co_borrower?.name)}
          {emailRow("co_borrower", "Give co-borrower email portal access", t.co_borrower?.email)}
        </div>
        <label className="check"><input type="checkbox" name="send_invite" defaultChecked /> Email anyone newly added an invitation to the portal</label>
        <h3 style={{ margin: "8px 0 0" }}>Property and loan terms</h3>
        <div className="review-grid">
          {row("property_address", "Property address", t.property_address)}
          <div className="review-row">
            <label className="check"><input type="checkbox" name="use_loan_purpose" defaultChecked={!!t.loan_purpose} /> Purpose</label>
            <select name="loan_purpose" defaultValue={portalPurpose(t.loan_purpose)}>{["Purchase", "Refinance", "Cash-out refinance", "HELOC"].map((p) => <option key={p}>{p}</option>)}</select>
          </div>
          {row("loan_program", "Program", programLabel(t))}
          {row("purchase_price", "Purchase price / value", t.purchase_price, { money: true })}
          {row("loan_amount", "Loan amount", t.loan_amount, { money: true })}
          {row("interest_rate", "Interest rate (%)", t.interest_rate, { money: true })}
          {row("term_months", "Term (months)", t.term_months, { money: true })}
          {row("monthly_taxes", "Property taxes / mo", t.monthly_taxes, { money: true })}
          {row("monthly_insurance", "Homeowners insurance / mo", t.monthly_insurance, { money: true })}
          {row("monthly_mi", "Mortgage insurance / mo", t.monthly_mi, { money: true })}
          {row("monthly_hoa", "HOA dues / mo", t.monthly_hoa, { money: true })}
          {row("est_escrow", "Other housing costs / mo", urlaOther(t), { money: true })}
          {row("cash_to_close", "Est. cash to close", t.cash_to_close, { money: true })}
        </div>
        <div className="row">
          <button className="btn">Apply to loan</button>
          <button className="btn ghost" formAction={A.discardUrla} formNoValidate>Discard</button>
        </div>
      </form>
    </div>
  );
}

function ShareSection({ loanId, links, Hidden }: { loanId: string; links: ShareLink[]; Hidden: HiddenT }) {
  const now = new Date().toISOString();
  const state = (l: ShareLink) => (l.revoked_at ? "Revoked" : l.expires_at && l.expires_at < now ? "Expired" : "Active");
  const when = (s: string | null) => (s ? new Date(s).toLocaleString("en-US", { timeZone: "America/Los_Angeles", dateStyle: "medium", timeStyle: "short" }) : "—");
  return (
    <section id="share">
      <h2>Share links</h2>
      <p className="mut small">Anyone with a link can view this loan&apos;s progress, conditions, and (if you allow it) loan terms without signing in. Links are view only:
        they can&apos;t change anything, download pre-approval letters, or see who else is on the loan. Only send a link to the person it&apos;s for, and revoke it when it&apos;s no longer needed.</p>
      <div className="panel">
        {links.length === 0 ? <p className="mut" style={{ margin: 0 }}>No links yet.</p> : (
          <div style={{ overflowX: "auto" }}>
            <table>
              <thead><tr><th>For</th><th>Link</th><th>Status</th><th>Views</th><th></th></tr></thead>
              <tbody>
                {links.map((l) => {
                  const st = state(l);
                  return (
                    <tr key={l.id}>
                      <td><b>{l.label || (l.audience === "agent" ? "Agent" : "Borrower")}</b>
                        <div className="small mut">{l.audience === "agent" ? "Agent" : "Borrower"} · {l.show_terms ? "with loan terms" : "no loan terms"}</div></td>
                      <td style={{ minWidth: "16em" }}>{st === "Active"
                        ? <div className="row" style={{ flexWrap: "nowrap", gap: 6 }}>
                            <input readOnly value={`${siteUrl()}/share/${l.token}`} aria-label="Share link" className="small" style={{ minHeight: 36 }} />
                            <CopyButton value={`${siteUrl()}/share/${l.token}`} />
                          </div>
                        : <span className="mut small">—</span>}</td>
                      <td className="small">{st}{st === "Active" && <div className="mut">{l.expires_at ? `Until ${when(l.expires_at)}` : "No expiry"}</div>}</td>
                      <td className="small">{l.view_count}{l.last_viewed_at && <div className="mut">Last {when(l.last_viewed_at)}</div>}</td>
                      <td style={{ textAlign: "right" }}>{st === "Active" && (
                        <form action={A.revokeShareLink}><Hidden section="share" /><input type="hidden" name="id" value={l.id} /><button className="btn danger sm">Revoke</button></form>
                      )}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <details open={links.length === 0}>
          <summary>Create a link</summary>
          <form action={A.createShareLink} className="stack">
            <Hidden section="share" />
            <div className="grid">
              <label>Who it&apos;s for<input name="label" maxLength={80} placeholder="e.g. Jane Smith, buyer's agent" /></label>
              <label>Type
                <select name="audience"><option value="borrower">Borrower / co-borrower</option><option value="agent">Real estate agent</option></select>
              </label>
              <label>Expires
                <select name="expires" defaultValue="30"><option value="7">In 7 days</option><option value="30">In 30 days</option><option value="90">In 90 days</option><option value="never">Never (until revoked)</option></select>
              </label>
              <label>Email it to (optional)<input name="email" type="email" maxLength={254} /></label>
            </div>
            <label className="check"><input type="checkbox" name="show_terms" defaultChecked /> Show loan terms and payment (untick to show only progress, closing date and conditions)</label>
            <div><button className="btn sm">Create link</button></div>
          </form>
        </details>
      </div>
    </section>
  );
}
