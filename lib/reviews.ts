// Client reviews: submitted on the public site (POST /api/reviews), held as 'pending', and shown on the site
// (GET /api/reviews) only after a listed agent publishes them at /portal/reviews.
//
// Compliance notes (FTC rule on consumer reviews, 16 CFR Part 465, and mortgage advertising rules):
// - Never publish made-up reviews or reviews written by staff, family, or anyone paid for one.
// - Don't hold back a review because it is negative. Hide only for personal or financial details, offensive or
//   harassing language, spam, or content that isn't about the reviewer's own loan experience.
// - Don't offer anything in exchange for a review.
import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { db } from "./db";
import { SSN_LIKE } from "./form";

export const LOAN_TYPES = [
  "Home purchase", "First home purchase", "Refinance", "Cash-out refinance", "Home equity / HELOC",
  "VA loan", "FHA loan", "Investment property", "Other",
] as const;

export type ReviewStatus = "pending" | "published" | "hidden";
export type Review = {
  id: string; name: string; email: string; rating: number; loan_type: string; comment: string;
  status: ReviewStatus; known_client: boolean; created_at: string; decided_at: string | null; decided_by: string | null;
};
export type PublicReview = { id: string; name: string; rating: number; loanType: string; comment: string; date: string };

const clean = (v: unknown, max: number) =>
  String(v ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").replace(/[ \t]+/g, " ").trim().slice(0, max);

/** "Jane Q. Doe" -> "Jane D." so a full name is never shown publicly. */
export function publicName(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return parts[0] || "Client";
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

export type ReviewInput = { name: string; email: string; rating: number; loanType: string; comment: string };

/** Checks a submission. Returns the cleaned review, or an error message to show the reviewer. */
export function checkReview(body: Record<string, unknown>): ReviewInput | string {
  const name = clean(body.name, 80);
  const email = clean(body.email, 254).toLowerCase();
  const rating = Number(body.rating);
  const loanType = clean(body.loanType, 40);
  const comment = String(body.comment ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!name) return "Please enter your name.";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return "Please enter a valid email address.";
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return "Please choose a star rating.";
  if (!(LOAN_TYPES as readonly string[]).includes(loanType)) return "Please choose your loan type.";
  if (comment.length < 20) return "Please write at least a sentence about your experience.";
  if (comment.length > 2000) return "Please keep your review under 2,000 characters.";
  if (SSN_LIKE.test(comment) || SSN_LIKE.test(name)) return "Please remove numbers that look like a Social Security or account number.";
  if ((comment.match(/https?:\/\/|www\./gi) || []).length > 0) return "Please remove links from your review.";
  if (body.consent !== true) return "Please agree to let us publish your review.";
  return { name, email, rating, loanType, comment };
}

const ipHash = (ip: string) => createHash("sha256").update("reviews:" + ip).digest("hex").slice(0, 32);

/** Saves a review as pending. Returns false when the same email or network sent too many reviews today. */
export async function saveReview(r: ReviewInput, ip: string): Promise<{ saved: boolean; knownClient: boolean }> {
  const sql = await db();
  const h = ip ? ipHash(ip) : "";
  const [{ byEmail, byIp }] = await sql`
    select count(*) filter (where email = ${r.email})::int as "byEmail",
           count(*) filter (where ${h} <> '' and ip_hash = ${h})::int as "byIp"
    from reviews where created_at > now() - interval '1 day'`;
  if (byEmail >= 2 || byIp >= 5) return { saved: false, knownClient: false };
  const known = await sql`select 1 from loan_members where email = ${r.email} and role = 'client' limit 1`;
  const knownClient = known.length > 0;
  await sql`insert into reviews (id, name, email, rating, loan_type, comment, known_client, ip_hash)
            values (${randomUUID()}, ${r.name}, ${r.email}, ${r.rating}, ${r.loanType}, ${r.comment}, ${knownClient}, ${h})`;
  return { saved: true, knownClient };
}

/** Published reviews for the public site, newest first. No emails, only first name and last initial. */
export async function publishedReviews(limit = 100): Promise<PublicReview[]> {
  const sql = await db();
  const rows = await sql`select id, name, rating, loan_type, comment, coalesce(decided_at, created_at) as at
                         from reviews where status = 'published' order by created_at desc limit ${limit}`;
  return rows.map((r) => ({
    id: r.id, name: publicName(r.name), rating: r.rating, loanType: r.loan_type, comment: r.comment,
    date: new Date(r.at).toISOString().slice(0, 10),
  }));
}

export async function allReviews(): Promise<Review[]> {
  const sql = await db();
  const rows = await sql`select id, name, email, rating, loan_type, comment, status, known_client,
                                created_at, decided_at, decided_by
                         from reviews order by (status = 'pending') desc, created_at desc limit 500`;
  return rows as Review[];
}

export async function setReviewStatus(id: string, status: ReviewStatus, by: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  const sql = await db();
  await sql`update reviews set status = ${status}, decided_at = now(), decided_by = ${by} where id = ${id}`;
}

export async function deleteReview(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  const sql = await db();
  await sql`delete from reviews where id = ${id}`;
}

export async function pendingReviewCount(): Promise<number> {
  const sql = await db();
  const [{ n }] = await sql`select count(*)::int as n from reviews where status = 'pending'`;
  return n;
}
