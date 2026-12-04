// Reads a Uniform Residential Loan Application (Fannie Mae Form 1003 / Freddie Mac Form 65) with Claude and
// returns only the fields the portal uses: names, emails, property, and loan terms.
//
// Privacy rules for this file:
// - The uploaded file is sent to the Anthropic API for reading and is NOT stored or logged by the portal.
// - The schema below has no place for SSNs, dates of birth, income, assets, liabilities, employment, declarations,
//   or demographic information, and the prompt tells Claude to leave them out. Anything that still looks like an
//   SSN is blanked before the result is saved.
// - MISMO XML exports are trimmed before sending: the sensitive sections are removed, so they never leave the portal.
import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { SSN_LIKE } from "./form";
import { isEmail, normEmail } from "./auth";

const money = z.number().nullable().describe("Dollar amount as a plain number, or null if not stated");
const person = z.object({
  name: z.string().describe("Full name as written (first, middle, last, suffix)"),
  email: z.string().nullable().describe("Email address, or null if none"),
});

export const UrlaFields = z.object({
  borrower: person.nullable().describe("The primary borrower (the first borrower on the application)"),
  co_borrower: person.nullable().describe("The second borrower, if there is one; null otherwise"),
  other_borrowers: z.array(z.string()).describe("Names of any third or later borrowers"),
  property_address: z.string().nullable().describe("Subject property: street, unit, city, state ZIP on one line. Null if TBD / not yet identified"),
  loan_purpose: z.enum(["Purchase", "Refinance", "Cash-out refinance", "Other"]).nullable(),
  mortgage_type: z.enum(["Conventional", "FHA", "VA", "USDA", "Other"]).nullable(),
  amortization: z.enum(["Fixed", "ARM"]).nullable(),
  term_months: z.number().nullable().describe("Loan term in months, e.g. 360"),
  interest_rate: z.number().nullable().describe("Note rate as a percent, e.g. 6.375"),
  loan_amount: money.describe("Base or total loan amount (say which in review_notes if they differ)"),
  purchase_price: money.describe("Purchase price for a purchase; for a refinance, the estimated property value"),
  monthly_taxes: money.describe("Proposed monthly property taxes for the subject property (Proposed Monthly Payment section)"),
  monthly_insurance: money.describe("Proposed monthly homeowner's insurance, plus any supplemental property insurance (flood, wind)"),
  monthly_mi: money.describe("Proposed monthly mortgage insurance (PMI, FHA MIP, or USDA annual fee)"),
  monthly_hoa: money.describe("Proposed monthly association / HOA / condo / project dues"),
  monthly_other: money.describe("Any other proposed monthly housing cost not in the four fields above (e.g. ground rent, special assessments). Null if none"),
  monthly_escrow: money.describe("Total of the proposed monthly housing costs other than principal and interest, only if the application gives one total and no breakdown; otherwise null"),
  cash_to_close: money.describe("Cash from the borrower at closing, if stated. Null if the borrower receives cash"),
  occupancy: z.enum(["Primary residence", "Second home", "Investment property", "FHA secondary residence"]).nullable(),
  lender_loan_number: z.string().nullable().describe("Lender loan number / Universal Loan Identifier, if shown"),
  review_notes: z.array(z.string()).describe("Short notes on anything uncertain: unsigned or draft application, conflicting numbers, handwritten changes, how the monthly housing costs were split or added up. No personal identifiers."),
});
export type UrlaFields = z.infer<typeof UrlaFields>;

export class UrlaReadError extends Error {}

const PROMPT = `You are helping a mortgage loan officer copy information from a Uniform Residential Loan Application (URLA, Form 1003) into a loan tracking portal.
Extract only the fields in the output schema. Rules:
- The borrower is the first borrower on the application; the co-borrower is the second (often on an "Additional Borrower" page or a joint application).
- Use null for anything the application doesn't state. Never guess a number.
- Do NOT include, anywhere in your answer (including review_notes): Social Security or taxpayer numbers, dates of birth, income, employment, assets, account or loan numbers other than the lender loan number, liabilities, credit details, declarations, military service, citizenship, marital status, or demographic information.`;

/** Sections of a MISMO 3.x XML file that the portal never needs; they are removed before anything is sent. */
const XML_DROP = [
  "EMBEDDED_FILE", "FOREIGN_OBJECTS", "DOCUMENT_SETS", "DOCUMENTS",
  "ASSETS", "LIABILITIES", "EXPENSES", "CURRENT_INCOME", "EMPLOYERS", "EMPLOYMENT",
  "DECLARATION", "DECLARATION_DETAIL", "GOVERNMENT_MONITORING", "HMDA_ETHNICITIES", "HMDA_RACES", "HMDA_ETHNICITY_ORIGINS",
  "MILITARY_SERVICES", "CREDIT_SCORES", "CREDIT_SCORE", "CREDIT_RESPONSE", "CREDIT_REQUEST", "CREDIT_FILES",
  "TAXPAYER_IDENTIFIERS", "TaxpayerIdentifierValue", "BirthDate", "DependentAgeYearsCount", "MaritalStatusType",
  "CitizenshipResidencyType", "INCOME_DETAIL", "BANKRUPTCIES", "OWNED_PROPERTIES", "BORROWER_DETAIL",
  "SignatoryLegalEntityName", "SIGNATORIES",
];

/** Removes sensitive sections and anything SSN-shaped from a MISMO XML export. */
export function trimMismoXml(xml: string): string {
  let out = xml;
  for (const tag of XML_DROP) {
    const name = `(?:[A-Za-z_][\\w.-]*:)?${tag}`;
    out = out.replace(new RegExp(`<${name}\\b[^>]*\\/>`, "g"), "");
    out = out.replace(new RegExp(`<(${name})\\b[^>]*>[\\s\\S]*?<\\/\\1>`, "g"), "");
  }
  return out
    .replace(/\b\d{3}-\d{2}-\d{4}\b|(?<![\d.])\d{9}(?![\d.])/g, "[removed]")
    .replace(/>\s+</g, "><"); // whitespace between tags costs tokens and carries nothing
}

const clean = (s: string | null | undefined, max: number) => {
  const v = (s ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);
  return v && !SSN_LIKE.test(v) ? v : null;
};
const amount = (n: number | null | undefined, max = 1e9) => (n != null && Number.isFinite(n) && n >= 0 && n <= max ? n : null);

/** Last line of defence: drops anything SSN-shaped, bad emails, and out-of-range numbers before the result is saved. */
export function scrub(f: UrlaFields): UrlaFields {
  const p = (x: UrlaFields["borrower"]) => {
    const name = clean(x?.name, 120);
    if (!name) return null;
    const email = normEmail(x?.email ?? "");
    return { name, email: email && isEmail(email) ? email : null };
  };
  return {
    ...f,
    borrower: p(f.borrower),
    co_borrower: p(f.co_borrower),
    other_borrowers: f.other_borrowers.map((n) => clean(n, 120)).filter((n): n is string => !!n),
    property_address: clean(f.property_address, 200),
    term_months: amount(f.term_months, 600),
    interest_rate: amount(f.interest_rate, 30),
    loan_amount: amount(f.loan_amount),
    purchase_price: amount(f.purchase_price),
    monthly_taxes: amount(f.monthly_taxes),
    monthly_insurance: amount(f.monthly_insurance),
    monthly_mi: amount(f.monthly_mi),
    monthly_hoa: amount(f.monthly_hoa),
    monthly_other: amount(f.monthly_other),
    monthly_escrow: amount(f.monthly_escrow),
    cash_to_close: amount(f.cash_to_close),
    lender_loan_number: clean(f.lender_loan_number, 60),
    review_notes: f.review_notes.map((n) => clean(n, 400)).filter((n): n is string => !!n),
  };
}

/** "30-yr fixed conventional" from the extracted mortgage type, amortization and term. */
export function programLabel(f: Pick<UrlaFields, "mortgage_type" | "amortization" | "term_months">) {
  const term = f.term_months ? (f.term_months % 12 === 0 ? `${f.term_months / 12}-yr` : `${f.term_months}-mo`) : "";
  const type = f.mortgage_type && f.mortgage_type !== "Other" ? (f.mortgage_type === "Conventional" ? "conventional" : f.mortgage_type) : "";
  return [term, f.amortization === "ARM" ? "ARM" : f.amortization === "Fixed" ? "fixed" : "", type].filter(Boolean).join(" ");
}

/** What goes in the loan's "other housing costs": the "other" line, or the single total when the application had no breakdown.
 *  Readings saved before the itemized fields existed only have the total. */
export function urlaOther(f: Partial<Pick<UrlaFields, "monthly_taxes" | "monthly_insurance" | "monthly_mi" | "monthly_hoa" | "monthly_other" | "monthly_escrow">>) {
  const itemized = [f.monthly_taxes, f.monthly_insurance, f.monthly_mi, f.monthly_hoa].some((n) => n != null);
  return f.monthly_other ?? (itemized ? null : f.monthly_escrow ?? null);
}

/** Loan purpose as the portal stores it. */
export const portalPurpose = (p: UrlaFields["loan_purpose"]) => (p && p !== "Other" ? p : "Purchase");

export type UrlaUpload = { kind: "pdf"; data: Buffer } | { kind: "xml"; text: string };

export async function readUrla(file: UrlaUpload): Promise<UrlaFields> {
  if (!process.env.ANTHROPIC_API_KEY) throw new UrlaReadError("nokey");
  const client = new Anthropic();
  const doc = file.kind === "pdf"
    ? { type: "document" as const, source: { type: "base64" as const, media_type: "application/pdf" as const, data: file.data.toString("base64") } }
    : { type: "document" as const, title: "URLA (MISMO XML export, sensitive sections removed)", source: { type: "text" as const, media_type: "text/plain" as const, data: file.text } };
  let res;
  try {
    res = await client.beta.messages.parse({
      model: "claude-opus-5-5",
      max_tokens: 8000,
      output_config: { effort: "low", format: betaZodOutputFormat(UrlaFields) },
      // If the main model declines, the API retries on a fallback model in the same call.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      messages: [{ role: "user", content: [doc, { type: "text", text: PROMPT }] }],
    });
  } catch (e) {
    // Only the error class and status are logged: never the request, which holds the application.
    if (e instanceof Anthropic.AuthenticationError) throw new UrlaReadError("nokey");
    if (e instanceof Anthropic.BadRequestError) { console.error("Claude rejected the 1003 upload", e.status); throw new UrlaReadError("badpdf"); }
    if (e instanceof Anthropic.RateLimitError || e instanceof Anthropic.APIConnectionError || e instanceof Anthropic.InternalServerError) {
      console.error("Claude unavailable", e.constructor.name); throw new UrlaReadError("busy");
    }
    throw new UrlaReadError("busy");
  }
  if (res.stop_reason === "refusal" || !res.parsed_output) {
    console.error("1003 read gave no result", res.stop_reason);
    throw new UrlaReadError("noread1003");
  }
  return scrub(res.parsed_output);
}
