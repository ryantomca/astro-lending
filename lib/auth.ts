// Passwordless sign-in: a person enters their email, gets a 6-digit code by email, and enters it.
// Only emails that an agent has added to a loan (or that are listed in AGENT_EMAILS) can sign in.
// Codes and session tokens are stored only as SHA-256 hashes.
import "server-only";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "./db";

export const SESSION_COOKIE = "al_session";
export const PENDING_COOKIE = "al_login";
const SESSION_DAYS = 7;
const CODE_MINUTES = 10;
const MAX_CODES_PER_HOUR = 5;
const MAX_ATTEMPTS = 5;

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const normEmail = (s: unknown) => String(s ?? "").trim().toLowerCase().slice(0, 254);
export const isEmail = (s: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s);

/** Loan officers allowed to create new client loans (comma-separated list in AGENT_EMAILS). */
export function isListedAgent(email: string) {
  return (process.env.AGENT_EMAILS || "").split(",").map(normEmail).filter(Boolean).includes(email);
}

export const cookieOpts = (maxAgeSec: number) => ({
  httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", maxAge: maxAgeSec,
});

export async function mayHavePortal(email: string) {
  if (isListedAgent(email)) return true;
  const sql = await db();
  const rows = await sql`select 1 from loan_members m join loans l on l.id = m.loan_id where m.email = ${email} and not l.archived limit 1`;
  return rows.length > 0;
}

/** Creates a code and returns it, or null if this email asked for too many codes recently. */
export async function createLoginCode(email: string): Promise<string | null> {
  const sql = await db();
  const [{ n }] = await sql`select count(*)::int as n from login_codes where email = ${email} and created_at > now() - interval '1 hour'`;
  if (n >= MAX_CODES_PER_HOUR) return null;
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await sql`update login_codes set used = true where email = ${email} and not used`;
  await sql`insert into login_codes (email, code_hash, expires_at)
            values (${email}, ${sha(email + ":" + code)}, now() + make_interval(mins => ${CODE_MINUTES}))`;
  await sql`delete from login_codes where created_at < now() - interval '2 days'`;
  return code;
}

/** Checks a code. On success starts a session and returns true. */
export async function verifyLoginCode(email: string, code: string): Promise<boolean> {
  const sql = await db();
  const rows = await sql`select id, code_hash, attempts from login_codes
                         where email = ${email} and not used and expires_at > now()
                         order by created_at desc limit 1`;
  const row = rows[0];
  if (!row) return false;
  if (row.attempts >= MAX_ATTEMPTS) return false;
  if (row.code_hash !== sha(email + ":" + code.replace(/\D/g, ""))) {
    await sql`update login_codes set attempts = attempts + 1 where id = ${row.id}`;
    return false;
  }
  await sql`update login_codes set used = true where id = ${row.id}`;
  const token = randomBytes(32).toString("base64url");
  await sql`insert into sessions (token_hash, email, expires_at)
            values (${sha(token)}, ${email}, now() + make_interval(days => ${SESSION_DAYS}))`;
  await sql`delete from sessions where expires_at < now()`;
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, cookieOpts(SESSION_DAYS * 86400));
  jar.delete(PENDING_COOKIE);
  return true;
}

export type User = { email: string; canCreateLoans: boolean };

export async function currentUser(): Promise<User | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const sql = await db();
  const rows = await sql`select email from sessions where token_hash = ${sha(token)} and expires_at > now()`;
  if (!rows[0]) return null;
  const email = rows[0].email as string;
  return { email, canCreateLoans: isListedAgent(email) };
}

export async function requireUser(): Promise<User> {
  const u = await currentUser();
  if (!u) redirect("/login");
  return u;
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    const sql = await db();
    await sql`delete from sessions where token_hash = ${sha(token)}`;
  }
  jar.delete(SESSION_COOKIE);
}
