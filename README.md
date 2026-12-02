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
| APPLY_FROM_EMAIL | Astro Lending <applications@astrolending.com> |
| CRM_WEBHOOK_URL | (optional, later) CRM/POS webhook that receives the record |

## Application record
Every submission is one JSON record (`schema: "lead.v1"`) with `borrower`, `loan`, `property`,
`finances`, `notes` and `consent`. No SSN or date of birth is collected.
Outside California the server only accepts investment-property, business-purpose applications.
