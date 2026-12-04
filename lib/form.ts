// Reading and checking form fields. Free-text fields are length-limited and refuse anything
// that looks like a Social Security number, so that kind of data never lands in the portal.
import "server-only";

export class FormError extends Error {}

export const SSN_LIKE = /\b\d{3}[-\s]\d{2}[-\s]\d{4}\b|(?<![\d.])\d{9}(?![\d.])/;

export function text(fd: FormData, key: string, max = 200, required = false): string {
  const v = String(fd.get(key) ?? "").replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim().slice(0, max);
  if (required && !v) throw new FormError("missing");
  if (SSN_LIKE.test(v)) throw new FormError("ssn");
  return v;
}

export function num(fd: FormData, key: string, max = 1e9): number | null {
  const raw = String(fd.get(key) ?? "").replace(/[$,%\s]/g, "");
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > max) throw new FormError("number");
  return n;
}

export function date(fd: FormData, key: string): string | null {
  const v = String(fd.get(key) ?? "").trim();
  if (!v) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(Date.parse(v))) throw new FormError("date");
  return v;
}

export function oneOf<T extends string>(fd: FormData, key: string, allowed: readonly T[], fallback: T): T {
  const v = String(fd.get(key) ?? "") as T;
  return allowed.includes(v) ? v : fallback;
}

export const ERRORS: Record<string, string> = {
  missing: "Please fill in the required fields.",
  ssn: "That looks like a Social Security number. Please don't store SSNs, dates of birth, or account numbers in the portal.",
  number: "One of the numbers isn't valid.",
  date: "One of the dates isn't valid.",
  email: "Please enter a valid email address.",
  coname: "Please enter the co-borrower's name along with their email.",
  self: "You can't remove yourself from a loan.",
  overmax: "That purchase price is above the maximum pre-approval amount. Please enter a lower price.",
  noletter: "Pre-approval letters aren't available for this loan yet. Your loan officer needs to set the maximum amount first.",
  expired: "This pre-approval has expired. Please contact your loan officer to renew it.",
  notpdf: "Please upload the purchase agreement as a PDF file.",
  toobig: "That PDF is larger than 4 MB. Try saving it with a smaller file size (for example, print to PDF) and upload again.",
  nokey: "Document reading isn't set up yet: ANTHROPIC_API_KEY is missing or invalid in Vercel.",
  badpdf: "The PDF couldn't be read. It may be password protected, scanned too faintly, or over 100 pages.",
  busy: "The document reader is busy right now. Please try again in a minute.",
  noread: "The contract couldn't be read automatically. Please enter the dates by hand.",
  not1003: "Please upload the 1003 as a PDF or a MISMO 3.x XML export (up to 4 MB).",
  fnm: "Fannie Mae 3.2 (.fnm) files aren't supported. Export the application from your LOS as a PDF or MISMO 3.4 XML instead.",
  xmlbig: "That XML export is too large to read. Upload the 1003 as a PDF instead.",
  noread1003: "The application couldn't be read automatically. Please enter the details by hand.",
  code: "That code is incorrect or expired. Please try again or request a new one.",
  limit: "Too many codes requested. Please wait an hour and try again.",
  config: "The portal isn't fully set up yet (database or email settings are missing).",
};
