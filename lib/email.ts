// Sends portal emails (sign-in codes, invitations, milestone notices) through Resend.
// Emails never include loan figures or personal details: they only point people to the portal.
import "server-only";

export function siteUrl() {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return "http://localhost:3000";
}

/** Escapes text for use inside an email's HTML. Use it on anything a person typed. */
export const esc = (v: string) =>
  v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

const toText = (html: string) =>
  html.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

/** Sends an email. Each paragraph is HTML: wrap anything a person typed in esc(). */
export async function sendEmail(to: string, subject: string, paragraphs: string[]): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.PORTAL_FROM_EMAIL || process.env.APPLY_FROM_EMAIL;
  if (!key || !from) {
    console.error("Portal email not sent: RESEND_API_KEY or APPLY_FROM_EMAIL is missing");
    return false;
  }
  const html = `<div style="font-family:sans-serif;font-size:16px;line-height:1.5;max-width:520px">${paragraphs
    .map((p) => `<p>${p}</p>`)
    .join("")}<p style="color:#777;font-size:12px">Astro Lending · Corva Lending, NMLS #941606. If you did not expect this email you can ignore it.</p></div>`;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject, html, text: paragraphs.map(toText).join("\n\n") }),
  }).catch((e) => { console.error("Resend request failed", e); return null; });
  if (!res?.ok) console.error("Resend error", res?.status, await res?.text().catch(() => ""));
  return !!res?.ok;
}

export function portalLink() {
  const url = `${siteUrl()}/login`;
  return `<a href="${esc(url)}">${esc(url)}</a>`;
}
