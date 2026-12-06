// Client reviews for the public site.
// GET: published reviews (first name and last initial only). POST: a new review, held for approval at /portal/reviews.
import { esc, sendEmail, siteUrl } from "@/lib/email";
import { checkReview, publishedReviews, saveReview } from "@/lib/reviews";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const reviews = await publishedReviews();
    const average = reviews.length ? Math.round((reviews.reduce((s, r) => s + r.rating, 0) / reviews.length) * 10) / 10 : null;
    return Response.json({ count: reviews.length, average, reviews }, {
      headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600" },
    });
  } catch (e) {
    console.error("Reviews list failed", e);
    return Response.json({ error: "Reviews are unavailable." }, { status: 503 });
  }
}

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return Response.json({ error: "Bad request" }, { status: 400 }); }
  if (!body || typeof body !== "object") return Response.json({ error: "Bad request" }, { status: 400 });
  if (body.website) return Response.json({ ok: true }); // spam trap filled in: pretend success
  const r = checkReview(body);
  if (typeof r === "string") return Response.json({ error: r }, { status: 422 });

  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  let result;
  try { result = await saveReview(r, ip); } catch (e) {
    console.error("Review save failed", e);
    return Response.json({ error: "Reviews can't be received right now." }, { status: 503 });
  }
  if (!result.saved) return Response.json({ error: "We've already received your review today. Thank you!" }, { status: 429 });

  // Let the loan officer know there is a review to look at. The email links to the portal; nothing is published yet.
  const to = (process.env.AGENT_EMAILS || process.env.APPLY_TO_EMAIL || "").split(",")[0].trim();
  if (to) {
    await sendEmail(to, `New ${r.rating}-star review waiting for approval`, [
      `<b>${esc(r.name)}</b> (${esc(r.email)}) left a ${r.rating}-star review for a ${esc(r.loanType.toLowerCase())}.` +
        (result.knownClient ? " This email matches a client in the portal." : " This email doesn't match a client in the portal."),
      `&ldquo;${esc(r.comment).replace(/\n/g, "<br>")}&rdquo;`,
      `Publish or hide it at <a href="${esc(siteUrl())}/portal/reviews">${esc(siteUrl())}/portal/reviews</a>. It won&#39;t appear on the site until you publish it.`,
    ]).catch(() => false);
  }
  return Response.json({ ok: true });
}
