import { redirect } from "next/navigation";
import { Footer, Header } from "@/components/chrome";
import { requireUser } from "@/lib/auth";
import { allReviews, publicName, type Review, type ReviewStatus } from "@/lib/reviews";
import { decideReview } from "./actions";

export const dynamic = "force-dynamic";

const stars = (n: number) => "★★★★★".slice(0, n) + "☆☆☆☆☆".slice(0, 5 - n);
const when = (s: string) => new Date(s).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

function Act({ id, to, label, kind = "ghost" }: { id: string; to: ReviewStatus | "delete"; label: string; kind?: string }) {
  return (
    <form action={decideReview}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="to" value={to} />
      <button className={`btn sm ${kind}`}>{label}</button>
    </form>
  );
}

function Item({ r }: { r: Review }) {
  return (
    <div className="crev" id={`r-${r.id}`}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div>
          <span className="stars" aria-label={`${r.rating} out of 5 stars`}>{stars(r.rating)}</span>{" "}
          <b>{r.name}</b> <span className="small mut">{r.email}</span>
        </div>
        <span className={`pill ${r.known_client ? "cleared" : "outstanding"}`}>
          {r.known_client ? "Matches a portal client" : "Email not found in portal"}
        </span>
      </div>
      <div className="small mut">{r.loan_type} · sent {when(r.created_at)} · shows on the site as <b>{publicName(r.name)}</b>
        {r.decided_at && r.status !== "pending" && <> · {r.status} {when(r.decided_at)} by {r.decided_by}</>}
      </div>
      <p className="crev-text">{r.comment}</p>
      <div className="row">
        {r.status !== "published" && <Act id={r.id} to="published" label="Publish" kind="" />}
        {r.status !== "hidden" && <Act id={r.id} to="hidden" label={r.status === "published" ? "Unpublish" : "Don't publish"} />}
        {r.status === "hidden" && <Act id={r.id} to="pending" label="Move back to waiting" kind="link" />}
        <Act id={r.id} to="delete" label="Delete" kind="danger" />
      </div>
    </div>
  );
}

export default async function Reviews() {
  const user = await requireUser();
  if (!user.canCreateLoans) redirect("/portal");
  const all = await allReviews();
  const groups: [ReviewStatus, string, string][] = [
    ["pending", "Waiting for approval", "Nothing waiting. New reviews from the site's Reviews page land here and are emailed to you."],
    ["published", "Published on the site", "No reviews are published yet."],
    ["hidden", "Not published", "None."],
  ];
  return (
    <>
      <Header email={user.email} />
      <main id="top">
        <p className="small"><a href="/portal">← Your clients</a></p>
        <h1>Client reviews</h1>
        <div className="note" style={{ marginBottom: 24 }}>
          Publish every genuine review from a real client, including critical ones. Under the FTC&apos;s rule on consumer
          reviews, a business can&apos;t hold back reviews just because they&apos;re negative. Leave a review unpublished
          only if it includes personal or financial details, offensive language, spam, or isn&apos;t about the
          reviewer&apos;s own loan. Never post reviews you wrote yourself or ones given in exchange for anything.
        </div>
        {groups.map(([status, title, empty]) => {
          const list = all.filter((r) => r.status === status);
          return (
            <section key={status}>
              <h2>{title} <span className="mut small">({list.length})</span></h2>
              {list.length === 0 ? <p className="mut">{empty}</p> : <div className="panel">{list.map((r) => <Item key={r.id} r={r} />)}</div>}
            </section>
          );
        })}
      </main>
      <Footer />
    </>
  );
}
