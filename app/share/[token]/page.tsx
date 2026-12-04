// /share/:token: a view-only copy of one loan for a borrower or agent who has the link, no sign-in needed.
// The loan officer creates and revokes these links on the loan page. The link shows the tracker, summary, conditions,
// and (if allowed) loan terms. It never shows who is on the loan, the activity log, the pre-approval maximum, or
// anything that changes the loan or makes a letter.
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Footer, Header, day } from "@/components/chrome";
import { ConditionItem, Terms, Tracker } from "@/components/loan-view";
import { audit, borrowerNames, getLoanBundle, openShareLink } from "@/lib/loans";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Loan status · Astro Lending", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function SharedLoan({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const link = await openShareLink(token);
  if (!link) return <Unavailable />;
  const bundle = await getLoanBundle(link.loanId);
  if (!bundle) notFound();
  const { loan, milestones, conditions } = bundle;
  if (link.firstView) await audit(loan.id, "Share link", `Share link${link.label ? ` for ${link.label}` : ""} opened for the first time`);
  const open = conditions.filter((c) => c.status !== "cleared").length;

  return (
    <>
      <Header />
      <main id="top">
        <p className="note small">View-only loan status shared by your loan officer.{link.expiresAt && <> This link works until {new Date(link.expiresAt).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric", year: "numeric" })}.</>}</p>
        <h1>{loan.property_address || "Loan status"}</h1>
        <p className="mut">{[borrowerNames(loan), loan.loan_purpose, loan.loan_program].filter(Boolean).join(" · ")}</p>

        {loan.summary && (
          <section id="summary">
            <h2>Transaction summary</h2>
            <div className="panel" style={{ whiteSpace: "pre-wrap" }}>{loan.summary}</div>
          </section>
        )}

        <section id="tracker">
          <h2>Loan progress</h2>
          <Tracker milestones={milestones} />
          {!link.showTerms && loan.est_closing && <p style={{ marginTop: 12 }}>Estimated closing date: <b>{day(loan.est_closing)}</b></p>}
        </section>

        {link.showTerms && (
          <section id="terms">
            <h2>Loan terms</h2>
            <Terms loan={loan} />
            {loan.notes && <p className="note" style={{ marginTop: 12, whiteSpace: "pre-wrap" }}>{loan.notes}</p>}
          </section>
        )}

        <section id="conditions">
          <h2>Underwriting conditions</h2>
          <div className="panel">
            <p style={{ marginBottom: 6 }}><b>{open}</b> open of {conditions.length}</p>
            {conditions.length === 0 && <p className="mut" style={{ margin: 0 }}>No conditions yet.</p>}
            {conditions.map((c) => <ConditionItem key={c.id} c={c} />)}
          </div>
        </section>

        <p className="small mut">Questions? Contact your loan officer. Borrowers can also <a href="/login">sign in to the portal</a> to download pre-approval letters.</p>
      </main>
      <Footer />
    </>
  );
}

function Unavailable() {
  return (
    <>
      <Header />
      <main>
        <div className="panel narrow">
          <h1>Link not available</h1>
          <p style={{ margin: 0 }}>This link has expired or was turned off. Please ask your loan officer for a new one.</p>
        </div>
      </main>
      <Footer />
    </>
  );
}
