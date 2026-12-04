import { redirect } from "next/navigation";
import { ErrorBanner, Footer, Header } from "@/components/chrome";
import { SubmitButton } from "@/components/submit-button";
import { requireUser } from "@/lib/auth";
import { DEFAULT_MILESTONES, newLoanUrlaReview } from "@/lib/loans";
import { portalPurpose, programLabel, urlaOther } from "@/lib/urla";
import { createLoan, discardNewLoanUrla, readUrlaForNewLoan } from "../actions";

export const dynamic = "force-dynamic";
// Reading a 1003 can take up to a minute or two.
export const maxDuration = 180;

const PURPOSES = ["Purchase", "Refinance", "Cash-out refinance", "HELOC"];

export default async function NewLoan({ searchParams }: { searchParams: Promise<{ e?: string; r?: string }> }) {
  const user = await requireUser();
  if (!user.canCreateLoans) redirect("/portal");
  const { e, r } = await searchParams;
  const review = r ? await newLoanUrlaReview(r, user) : null;
  const t = review?.extracted;
  const v = (n: number | null | undefined) => (n == null ? "" : String(n));
  return (
    <>
      <Header email={user.email} />
      <main>
        <p className="small"><a href="/portal">← All clients</a></p>
        <div className="panel" style={{ maxWidth: 640 }}>
          <h1>Add a client loan</h1>
          <ErrorBanner code={e} />

          {!review && (
            <div className="note" style={{ marginBottom: 16 }}>
              <b>Start from a 1003 (optional).</b> Upload the borrower&apos;s loan application as a PDF or MISMO 3.x XML export (up to 4 MB).
              Claude reads the names, emails, property, and loan terms into this form for you to check. The file isn&apos;t stored, and
              SSNs, dates of birth, income, assets, and declarations aren&apos;t saved.
              <form action={readUrlaForNewLoan} className="row" style={{ marginTop: 8 }}>
                <input type="file" name="urla" accept="application/pdf,.pdf,application/xml,text/xml,.xml" required style={{ flex: "1 1 18em" }} />
                <SubmitButton label="Read 1003" pending="Reading… this can take a minute" />
              </form>
            </div>
          )}

          {review && t && (
            <div className="note" style={{ marginBottom: 16 }}>
              Filled in from <b>{review.file_name || "the 1003"}</b>. Check every value against the application before creating the loan.
              {(t.occupancy || t.mortgage_type || t.lender_loan_number) && (
                <div className="small" style={{ marginTop: 4 }}>
                  {[t.mortgage_type && `Type: ${t.mortgage_type}`, t.occupancy, t.lender_loan_number && `Loan #${t.lender_loan_number}`].filter(Boolean).join(" · ")}
                </div>
              )}
              {t.other_borrowers.length > 0 && <div className="small">Also on the application: <b>{t.other_borrowers.join(", ")}</b> (add them under People after creating the loan).</div>}
              {t.review_notes.length > 0 && <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>{t.review_notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
              <form action={discardNewLoanUrla} style={{ marginTop: 8 }}>
                <input type="hidden" name="urlaReviewId" value={review.id} />
                <button className="btn ghost sm">Start over without the 1003</button>
              </form>
            </div>
          )}

          <form action={createLoan} className="stack">
            {review && <input type="hidden" name="urlaReviewId" value={review.id} />}
            <label>Borrower name *<input name="borrower_name" required maxLength={120} defaultValue={t?.borrower?.name ?? ""} /></label>
            <label>Borrower email (they sign in with this)<input name="client_email" type="email" maxLength={254} defaultValue={t?.borrower?.email ?? ""} /></label>
            <details open={!!t?.co_borrower}>
              <summary>Add a co-borrower (optional)</summary>
              <div className="grid">
                <label>Co-borrower name<input name="co_borrower_name" maxLength={120} defaultValue={t?.co_borrower?.name ?? ""} /></label>
                <label>Co-borrower email (optional, gives them their own sign-in)<input name="co_borrower_email" type="email" maxLength={254} defaultValue={t?.co_borrower?.email ?? ""} /></label>
              </div>
            </details>
            <label>Property address<input name="property_address" maxLength={200} placeholder="Can be added later" defaultValue={t?.property_address ?? ""} /></label>
            <div className="grid">
              <label>Purpose
                <select name="loan_purpose" defaultValue={t ? portalPurpose(t.loan_purpose) : "Purchase"}>{PURPOSES.map((p) => <option key={p}>{p}</option>)}</select>
              </label>
              <label>Program<input name="loan_program" maxLength={80} placeholder="e.g. 30-yr fixed conventional" defaultValue={t ? programLabel(t) : ""} /></label>
            </div>
            {t && (
              <div className="grid">
                <label>Purchase price / value<input name="purchase_price" inputMode="decimal" defaultValue={v(t.purchase_price)} /></label>
                <label>Loan amount<input name="loan_amount" inputMode="decimal" defaultValue={v(t.loan_amount)} /></label>
                <label>Interest rate (%)<input name="interest_rate" inputMode="decimal" defaultValue={v(t.interest_rate)} /></label>
                <label>Term (months)<input name="term_months" inputMode="numeric" defaultValue={v(t.term_months)} /></label>
                <label>Property taxes / mo<input name="monthly_taxes" inputMode="decimal" defaultValue={v(t.monthly_taxes)} /></label>
                <label>Homeowners insurance / mo<input name="monthly_insurance" inputMode="decimal" defaultValue={v(t.monthly_insurance)} /></label>
                <label>Mortgage insurance / mo<input name="monthly_mi" inputMode="decimal" defaultValue={v(t.monthly_mi)} /></label>
                <label>HOA dues / mo<input name="monthly_hoa" inputMode="decimal" defaultValue={v(t.monthly_hoa)} /></label>
                <label>Other housing costs / mo<input name="est_escrow" inputMode="decimal" defaultValue={v(urlaOther(t))} /></label>
                <label>Est. cash to close<input name="cash_to_close" inputMode="decimal" defaultValue={v(t.cash_to_close)} /></label>
              </div>
            )}
            <label className="check"><input type="checkbox" name="send_invite" defaultChecked /> Email the borrower (and co-borrower) an invitation to the portal</label>
            <p className="small mut" style={{ margin: 0 }}>The tracker starts with: {DEFAULT_MILESTONES.join(" → ")}. You can rename, reorder, add, or remove steps afterwards.</p>
            <p className="note" style={{ margin: 0 }}>Never enter Social Security numbers, dates of birth, or bank/account numbers in the portal.</p>
            <div><button className="btn">Create loan</button></div>
          </form>
        </div>
      </main>
      <Footer />
    </>
  );
}
