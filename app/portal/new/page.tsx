import { redirect } from "next/navigation";
import { ErrorBanner, Footer, Header } from "@/components/chrome";
import { requireUser } from "@/lib/auth";
import { DEFAULT_MILESTONES } from "@/lib/loans";
import { createLoan } from "../actions";

export const dynamic = "force-dynamic";

export default async function NewLoan({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const user = await requireUser();
  if (!user.canCreateLoans) redirect("/portal");
  const { e } = await searchParams;
  return (
    <>
      <Header email={user.email} />
      <main>
        <p className="small"><a href="/portal">← All clients</a></p>
        <div className="panel" style={{ maxWidth: 640 }}>
          <h1>Add a client loan</h1>
          <ErrorBanner code={e} />
          <form action={createLoan} className="stack">
            <label>Borrower name *<input name="borrower_name" required maxLength={120} /></label>
            <label>Borrower email (they sign in with this)<input name="client_email" type="email" maxLength={254} /></label>
            <details>
              <summary>Add a co-borrower (optional)</summary>
              <div className="grid">
                <label>Co-borrower name<input name="co_borrower_name" maxLength={120} /></label>
                <label>Co-borrower email (optional, gives them their own sign-in)<input name="co_borrower_email" type="email" maxLength={254} /></label>
              </div>
            </details>
            <label>Property address<input name="property_address" maxLength={200} placeholder="Can be added later" /></label>
            <div className="grid">
              <label>Purpose
                <select name="loan_purpose"><option>Purchase</option><option>Refinance</option><option>Cash-out refinance</option><option>HELOC</option></select>
              </label>
              <label>Program<input name="loan_program" maxLength={80} placeholder="e.g. 30-yr fixed conventional" /></label>
            </div>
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
