import { redirect } from "next/navigation";
import { Footer, Header, day } from "@/components/chrome";
import { requireUser } from "@/lib/auth";
import { listLoansFor } from "@/lib/loans";
import { pendingReviewCount } from "@/lib/reviews";

export const dynamic = "force-dynamic";

export default async function Portal({ searchParams }: { searchParams: Promise<{ archived?: string }> }) {
  const user = await requireUser();
  const showArchived = (await searchParams).archived === "1";
  const all = await listLoansFor(user);
  const agentLoans = all.filter((l) => l.role === "agent");
  const clientLoans = all.filter((l) => l.role === "client" && !l.archived);
  const isAgent = user.canCreateLoans || agentLoans.length > 0;

  // A borrower with a single loan goes straight to it.
  if (!isAgent && clientLoans.length === 1) redirect(`/portal/loan/${clientLoans[0].id}`);

  const shown = agentLoans.filter((l) => l.archived === showArchived);
  const archivedCount = agentLoans.filter((l) => l.archived).length;
  const waitingReviews = user.canCreateLoans ? await pendingReviewCount().catch(() => 0) : 0;

  return (
    <>
      <Header email={user.email} />
      <main>
        {isAgent && (
          <section>
            <div className="row" style={{ justifyContent: "space-between", marginBottom: 14 }}>
              <h1 style={{ margin: 0 }}>{showArchived ? "Archived clients" : "Your clients"}</h1>
              {user.canCreateLoans && (
                <div className="row">
                  <a className="btn ghost" href="/portal/reviews">Client reviews{waitingReviews > 0 && ` (${waitingReviews} waiting)`}</a>
                  <a className="btn" href="/portal/new">Add a client loan</a>
                </div>
              )}
            </div>
            {shown.length === 0 ? (
              <div className="panel"><p className="mut" style={{ margin: 0 }}>{showArchived ? "No archived loans." : "No client loans yet."}</p></div>
            ) : (
              <div className="panel" style={{ overflowX: "auto" }}>
                <table>
                  <thead><tr><th>Borrower</th><th>Property</th><th>Stage</th><th>Open conditions</th><th>Est. closing</th></tr></thead>
                  <tbody>
                    {shown.map((l) => (
                      <tr key={l.id}>
                        <td><a href={`/portal/loan/${l.id}`}><b>{l.borrower_name}</b></a>{l.co_borrower_name && <div className="small">&amp; {l.co_borrower_name}</div>}<div className="small mut">{l.loan_program}</div></td>
                        <td>{l.property_address || <span className="mut">—</span>}</td>
                        <td>{l.current_step ?? (l.last_done ? `${l.last_done} ✓` : "Not started")}</td>
                        <td>{l.open_conditions || <span className="mut">0</span>}</td>
                        <td>{day(l.est_closing)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="small" style={{ marginTop: 10 }}>
              {showArchived ? <a href="/portal">Back to active clients</a> : archivedCount > 0 && <a href="/portal?archived=1">Show {archivedCount} archived</a>}
            </p>
          </section>
        )}

        {(!isAgent || clientLoans.length > 0) && (
          <section>
            <h1>{isAgent ? "Loans where you are the borrower" : "Your loans"}</h1>
            {clientLoans.length === 0 ? (
              <div className="panel"><p style={{ margin: 0 }}>There&apos;s no active loan on this account yet. If you think that&apos;s a mistake, contact your loan officer.</p></div>
            ) : (
              <div className="grid">
                {clientLoans.map((l) => (
                  <a key={l.id} href={`/portal/loan/${l.id}`} className="panel" style={{ textDecoration: "none", color: "inherit" }}>
                    <h3>{l.property_address || l.borrower_name}</h3>
                    <div className="mut small">{l.current_step ?? l.last_done ?? ""}</div>
                  </a>
                ))}
              </div>
            )}
          </section>
        )}
      </main>
      <Footer />
    </>
  );
}
