# Astro Lending website

The whole site is `public/site.html` (served at `/`). Loan applications post to `app/api/apply/route.ts`,
which emails them through Resend and can later forward the same JSON record to a CRM or POS.

## Run locally
    npm install
    cp .env.example .env.local   # then fill in the values
    npm run dev                  # http://localhost:3000

## Settings (Vercel → Project → Settings → Environment Variables)
| Name | Value |
|---|---|
| RESEND_API_KEY | API key from resend.com |
| APPLY_TO_EMAIL | r.tom@corvalending.com |
| APPLY_FROM_EMAIL | Astro Lending <applications@astrolending.io> |
| CRM_WEBHOOK_URL | (optional, later) CRM/POS webhook that receives the record |
| DATABASE_URL | Added automatically when a Neon database is connected (Vercel → Storage) |
| AGENT_EMAILS | Emails that may create client loans in the portal, comma-separated |
| PORTAL_FROM_EMAIL | (optional) Sender for portal emails; defaults to APPLY_FROM_EMAIL |
| ANTHROPIC_API_KEY | Claude API key, used to read uploaded purchase agreements and 1003s |
| SITE_URL | (optional) e.g. https://astrolending.io, used in links inside portal emails |

## Application record
Every submission is one JSON record (`schema: "lead.v1"`) with `borrower`, `loan`, `property`,
`finances`, `notes` and `consent`. No SSN or date of birth is collected.
Applications from Hawaii and New York are rejected.

## Client & agent portal
`/login` → `/portal`. People sign in with their email and a 6-digit code sent through Resend (no passwords).
Only emails listed in `AGENT_EMAILS`, or added to a loan by an agent, can sign in.

- **Agents** (anyone listed in `AGENT_EMAILS`) create client loans and edit the milestone tracker, loan terms,
  underwriting conditions, pre-approval letter settings, and who can see each loan. A realtor or processor can be
  added to a single loan as an "agent" so they can view and edit just that loan.
- **Clients** see their tracker, loan terms, and conditions (view only) and can download a pre-approval letter for any
  price up to the maximum the agent set.
- Pre-approval letter wording: `lib/letter-template.ts` (needs compliance approval before use).
- Data lives in Postgres (Neon). Tables are created automatically on first use.
- The portal refuses text that looks like an SSN. Don't store SSNs, dates of birth, or account numbers.
- Every change and every generated letter is recorded in the loan's activity log.
- **Purchase agreement reader** (agents only): upload the signed agreement PDF on a loan page. Claude (`lib/contract.ts`)
  extracts price, earnest money, contingency deadlines, closing date, and drafts a transaction summary. The agent reviews
  and corrects everything before it is applied; the PDF is sent to the Anthropic API for reading and is not stored.
- **1003 reader** (agents only): on *Add a client loan*, upload the borrower's URLA / 1003 (PDF or MISMO 3.x XML) to fill in
  the new-loan form, or use *Update this loan from a 1003* on a loan page. Claude (`lib/urla.ts`) reads borrower and
  co-borrower names and emails, property address, purpose, program, price, loan amount, rate, term, the monthly housing costs
  (taxes, insurance, mortgage insurance, HOA, other) and cash to close. The agent reviews every field before it is saved. The file is not stored. SSNs, dates of birth, income,
  assets, liabilities, employment, declarations and demographics are not extracted or saved; MISMO XML has those sections
  removed before anything is sent. Unapplied readings are deleted after 3 days. Fannie Mae 3.2 (.fnm) isn't supported.
  **Corva compliance should approve sending 1003s to the Anthropic API before this is used with real applications.**
- **Transaction summary**: a short note at the top of each loan, shown to the client, editable by agents.
- **Co-borrower** (optional): add a co-borrower's name (and email, so they get their own sign-in) when creating a loan, or
  later under Edit loan terms. Their name appears with the borrower's on the loan and on pre-approval letters.
- **Share links**: on a loan page, agents can create a view-only link for a borrower or real estate agent to open the loan
  without signing in. Each link is a 256-bit random token, can expire (7/30/90 days or never), can hide loan terms (for
  realtors), shows view counts, and can be revoked at any time. Shared pages show the tracker, summary, conditions and
  (optionally) terms; they never show who is on the loan, the activity log, the pre-approval maximum, or letter downloads.
  Links stop working when the loan is archived.

## Client reviews
The site's **Reviews** tab shows published reviews and has a form for past clients (name, email, star rating, loan type,
review, and a consent box). Reviews post to `app/api/reviews/route.ts` and are saved as *waiting for approval*; the first
email in `AGENT_EMAILS` gets an email for each one. Nothing appears on the site until it's published at `/portal/reviews`
(linked from the portal as "Client reviews"), where each review shows whether its email matches a client in the portal.

- The site shows only the first name and last initial. The reviewer's email is never shown.
- Reviews with links or numbers that look like an SSN or account number are refused. Each email can send 2 reviews a day.
- **Compliance:** under the FTC rule on consumer reviews (16 CFR Part 465), don't hold back genuine reviews because they're
  negative, don't post reviews written by yourself, staff or family, and don't offer anything for a review. Leave a review
  unpublished only for personal details, offensive content, spam, or content that isn't about the reviewer's own loan.
  Corva compliance should confirm its own testimonial policy before reviews go live.
