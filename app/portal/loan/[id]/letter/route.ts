// POST /portal/loan/:id/letter  →  downloads a pre-approval letter PDF.
// Agents and clients on the loan can use it. The purchase price can't exceed the maximum the agent set.
import { currentUser } from "@/lib/auth";
import { FormError, num, text } from "@/lib/form";
import { buildLetter } from "@/lib/letter";
import { audit, borrowerNames, getLoanBundle, roleOn } from "@/lib/loans";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const back = (e: string) => Response.redirect(new URL(`/portal/loan/${id}?e=${e}#letter`, req.url), 303);

  // Only accept form posts from this site.
  const origin = req.headers.get("origin");
  let sameSite = true;
  try { if (origin) sameSite = new URL(origin).host === req.headers.get("host"); } catch { sameSite = false; }
  if (!sameSite) return new Response("Forbidden", { status: 403 });

  const user = await currentUser();
  if (!user) return Response.redirect(new URL("/login", req.url), 303);
  const role = await roleOn(user, id);
  const bundle = role ? await getLoanBundle(id) : null;
  if (!bundle || (bundle.loan.archived && role === "client")) return new Response("Not found", { status: 404 });
  const { loan } = bundle;

  if (!loan.preapproval_max) return back("noletter");
  if (loan.preapproval_expires && loan.preapproval_expires < new Date().toISOString().slice(0, 10)) return back("expired");

  const fd = await req.formData();
  let price: number | null, property: string;
  try {
    price = num(fd, "price");
    property = text(fd, "property", 200);
  } catch (e) {
    if (e instanceof FormError) return back(e.message);
    throw e;
  }
  if (!price || price < 1000) return back("number");
  if (price > loan.preapproval_max) return back("overmax");

  const downPct = loan.preapproval_down_pct ?? 20;
  const loanAmount = Math.round(price * (1 - downPct / 100));
  const pdf = await buildLetter({
    borrower: borrowerNames(loan), property: property || loan.property_address, price, loanAmount, downPct,
    program: loan.loan_program, purpose: loan.loan_purpose, expires: loan.preapproval_expires, extraConditions: loan.preapproval_terms,
  });
  await audit(id, user.email, `Generated pre-approval letter at $${price.toLocaleString("en-US")}`);

  const name = `Pre-Approval-${loan.borrower_name.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "")}-${price}.pdf`;
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
