// ─────────────────────────────────────────────────────────────────────────────
// PRE-APPROVAL LETTER WORDING: edit this file to change what the letter says.
// IMPORTANT: this is starter wording. Have Corva Lending compliance review and
// approve it before letters are sent to clients or listing agents.
//
// Placeholders you can use in any text below:
//   {borrower}  {date}  {expires}  {price}  {loanAmount}  {downPct}  {program}  {purpose}  {property}
// ─────────────────────────────────────────────────────────────────────────────

export const LETTER = {
  company: "Corva Lending",
  companyLines: ["NMLS #941606", "15650 Devonshire St #202, Granada Hills, CA 91344"],
  brand: "Astro Lending",

  title: "Pre-Approval Letter",

  greeting: "Dear {borrower},",

  intro:
    "Congratulations! Based on our review of your loan application, credit report, and the income and asset " +
    "documentation you provided, you are pre-approved for mortgage financing on the following terms:",

  // Rows of the summary table. Remove a row to leave it off the letter.
  rows: [
    ["Borrower(s)", "{borrower}"],
    ["Property", "{property}"],
    ["Purchase price", "{price}"],
    ["Loan amount", "{loanAmount}"],
    ["Down payment", "{downPct}"],
    ["Loan program", "{program}"],
    ["Loan purpose", "{purpose}"],
    ["Pre-approval valid through", "{expires}"],
  ] as [string, string][],

  // Standard conditions shown under the table. Loan-specific conditions (set by the agent) are added after these.
  conditions: [
    "This pre-approval is subject to: a satisfactory appraisal; clear and marketable title; a fully executed purchase contract; " +
      "final underwriting approval; and no material change in your income, assets, employment, or credit before closing.",
    "This letter is not a commitment to lend or a guarantee of loan approval. Your interest rate is not locked. " +
      "Final loan terms will be provided in your Loan Estimate and Closing Disclosure.",
  ],

  closing: "If you have any questions, please contact me directly.",

  signer: {
    name: "Ryan Mehlert Tom",
    title: "Mortgage Loan Originator",
    nmls: "NMLS #2606920",
    email: "r.tom@corvalending.com",
    phone: "", // add a phone number here if you want it on the letter
  },

  footer:
    "Corva Lending, NMLS #941606. Equal Housing Opportunity. Licensed in California by the Department of Financial " +
    "Protection and Innovation. This is not a commitment to lend. Programs, rates, terms, and conditions are subject to change without notice.",
};
