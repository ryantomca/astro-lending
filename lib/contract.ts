// Reads a purchase agreement PDF with Claude and returns the key terms and dates.
// The PDF is sent to the Anthropic API for reading and is NOT stored by the portal;
// only the extracted terms are saved, and only after the agent reviews them.
import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";

const date = z.string().nullable().describe("Calendar date as YYYY-MM-DD, or null if the contract doesn't say");
const money = z.number().nullable().describe("Dollar amount as a plain number, or null if not stated");

export const ContractTerms = z.object({
  property_address: z.string().nullable(),
  buyers: z.array(z.string()).describe("Buyer names exactly as written"),
  sellers: z.array(z.string()).describe("Seller names exactly as written"),
  purchase_price: money,
  loan_amount: money,
  down_payment: money,
  loan_type: z.string().nullable().describe("e.g. Conventional, FHA, VA, Cash"),
  earnest_money: money,
  seller_credit: money.describe("Seller credit or concessions toward buyer's closing costs"),
  acceptance_date: date.describe("Date the offer was accepted / contract effective date"),
  earnest_money_due: date,
  inspection_contingency: date.describe("Deadline to remove the inspection / investigation contingency"),
  appraisal_contingency: date.describe("Deadline to remove the appraisal contingency"),
  loan_contingency: date.describe("Deadline to remove the loan / financing contingency"),
  close_of_escrow: date.describe("Scheduled close of escrow / closing date"),
  escrow_company: z.string().nullable(),
  summary: z.string().describe("Plain-English transaction summary for the buyer, 3 to 5 sentences, no personal identifiers beyond names and the property address"),
  review_notes: z.array(z.string()).describe("Short notes on anything uncertain: how relative deadlines were calculated, missing pages, conflicting numbers, handwritten changes, addenda"),
});
export type ContractTerms = z.infer<typeof ContractTerms>;

export class ContractReadError extends Error {}

const PROMPT = `You are helping a mortgage loan officer read a residential real estate purchase agreement (it may include counter offers and addenda).
Extract the key terms and deadlines. Rules:
- When a deadline is written relative to acceptance (for example "17 days after acceptance"), calculate the calendar date from the acceptance date and say how you calculated it in review_notes. Follow the contract's own rules for counting days if it states them; otherwise count calendar days.
- If a counter offer or addendum changes a term, use the final agreed term and mention the change in review_notes.
- Use null for anything the contract doesn't state. Never guess a number.
- Do not include Social Security numbers, dates of birth, bank or account numbers, or signatures' details anywhere in your answer.`;

export async function readPurchaseAgreement(pdf: Buffer): Promise<ContractTerms> {
  if (!process.env.ANTHROPIC_API_KEY) throw new ContractReadError("nokey");
  const client = new Anthropic();
  let res;
  try {
    res = await client.beta.messages.parse({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      output_config: { effort: "medium", format: betaZodOutputFormat(ContractTerms) },
      // If the main model declines, the API retries on a fallback model in the same call.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      messages: [{
        role: "user",
        content: [
          { type: "document", source: { type: "base64", media_type: "application/pdf", data: pdf.toString("base64") } },
          { type: "text", text: PROMPT },
        ],
      }],
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new ContractReadError("nokey");
    if (e instanceof Anthropic.BadRequestError) { console.error("Claude rejected the PDF", e.message); throw new ContractReadError("badpdf"); }
    if (e instanceof Anthropic.RateLimitError || e instanceof Anthropic.APIConnectionError || e instanceof Anthropic.InternalServerError) {
      console.error("Claude unavailable", e); throw new ContractReadError("busy");
    }
    throw e;
  }
  if (res.stop_reason === "refusal" || !res.parsed_output) {
    console.error("Contract read gave no result", res.stop_reason);
    throw new ContractReadError("noread");
  }
  return res.parsed_output;
}
