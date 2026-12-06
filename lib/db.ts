// Database access (Postgres on Neon). DATABASE_URL is filled in automatically when the
// Neon database is connected to the project from the Vercel dashboard (Storage tab).
// Tables are created on first use, so there is no separate setup step.
import "server-only";
import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

type Sql = NeonQueryFunction<false, false>;
let client: Sql | null = null;
let ready: Promise<void> | null = null;

const SCHEMA = [
  `create table if not exists loans (
     id uuid primary key,
     borrower_name text not null,
     property_address text not null default '',
     loan_program text not null default '',
     loan_purpose text not null default 'Purchase',
     purchase_price numeric,
     loan_amount numeric,
     interest_rate numeric,
     apr numeric,
     term_months int,
     points numeric,
     est_escrow numeric,
     cash_to_close numeric,
     rate_lock_expires date,
     est_closing date,
     notes text not null default '',
     archived boolean not null default false,
     created_by text not null,
     created_at timestamptz not null default now(),
     updated_at timestamptz not null default now())`,
  `create table if not exists loan_members (
     loan_id uuid not null references loans(id) on delete cascade,
     email text not null,
     name text not null default '',
     role text not null check (role in ('agent','client')),
     added_at timestamptz not null default now(),
     primary key (loan_id, email))`,
  `create index if not exists loan_members_email on loan_members(email)`,
  `create table if not exists milestones (
     id uuid primary key,
     loan_id uuid not null references loans(id) on delete cascade,
     position int not null,
     label text not null,
     status text not null default 'todo' check (status in ('todo','current','done')),
     done_on date,
     note text not null default '')`,
  `create index if not exists milestones_loan on milestones(loan_id, position)`,
  `create table if not exists conditions (
     id uuid primary key,
     loan_id uuid not null references loans(id) on delete cascade,
     description text not null,
     category text not null default 'Prior to docs',
     status text not null default 'outstanding' check (status in ('outstanding','submitted','cleared')),
     note text not null default '',
     created_at timestamptz not null default now(),
     updated_at timestamptz not null default now())`,
  `create index if not exists conditions_loan on conditions(loan_id)`,
  `create table if not exists login_codes (
     id bigserial primary key,
     email text not null,
     code_hash text not null,
     attempts int not null default 0,
     used boolean not null default false,
     expires_at timestamptz not null,
     created_at timestamptz not null default now())`,
  `create index if not exists login_codes_email on login_codes(email, created_at)`,
  `create table if not exists sessions (
     token_hash text primary key,
     email text not null,
     expires_at timestamptz not null,
     created_at timestamptz not null default now())`,
  `create table if not exists audit_log (
     id bigserial primary key,
     loan_id uuid references loans(id) on delete cascade,
     actor text not null,
     action text not null,
     at timestamptz not null default now())`,
  `create index if not exists audit_log_loan on audit_log(loan_id, at)`,
  // Pre-approval letter settings (added after the first release, so added as columns)
  `alter table loans add column if not exists preapproval_max numeric`,
  `alter table loans add column if not exists preapproval_down_pct numeric`,
  `alter table loans add column if not exists preapproval_expires date`,
  `alter table loans add column if not exists preapproval_terms text not null default ''`,
  // Purchase agreement reader and transaction summary
  `alter table loans add column if not exists summary text not null default ''`,
  `alter table loans add column if not exists earnest_money numeric`,
  `alter table loans add column if not exists seller_credit numeric`,
  `alter table milestones add column if not exists due_on date`,
  `create table if not exists contract_reviews (
     id uuid primary key,
     loan_id uuid not null references loans(id) on delete cascade,
     file_name text not null default '',
     extracted jsonb not null,
     created_by text not null,
     created_at timestamptz not null default now(),
     applied_at timestamptz,
     discarded boolean not null default false)`,
  `create index if not exists contract_reviews_loan on contract_reviews(loan_id, created_at)`,
  // Optional co-borrower
  `alter table loans add column if not exists co_borrower_name text not null default ''`,
  // Read-only share links: anyone with the link can view the loan without signing in, until it expires or is revoked.
  `create table if not exists share_links (
     id uuid primary key,
     loan_id uuid not null references loans(id) on delete cascade,
     token text not null unique,
     label text not null default '',
     audience text not null default 'borrower' check (audience in ('borrower','agent')),
     show_terms boolean not null default true,
     created_by text not null,
     created_at timestamptz not null default now(),
     expires_at timestamptz,
     revoked_at timestamptz,
     last_viewed_at timestamptz,
     view_count int not null default 0)`,
  `create index if not exists share_links_loan on share_links(loan_id, created_at)`,
  // 1003 / URLA reader: fields read from an uploaded application, waiting for the agent to review them.
  // loan_id is null while the agent is creating a new loan from the application. Rows are deleted as soon as they
  // are applied or discarded, and after 3 days if neither happens. No SSN, DOB, income or asset data is ever saved here.
  `create table if not exists urla_reviews (
     id uuid primary key,
     loan_id uuid references loans(id) on delete cascade,
     file_name text not null default '',
     extracted jsonb not null,
     created_by text not null,
     created_at timestamptz not null default now())`,
  `create index if not exists urla_reviews_loan on urla_reviews(loan_id, created_at)`,
  // Itemized monthly housing payment (PITI) and closing costs. est_escrow stays as "other" (or one combined amount on older loans).
  `alter table loans add column if not exists monthly_taxes numeric`,
  `alter table loans add column if not exists monthly_insurance numeric`,
  `alter table loans add column if not exists monthly_mi numeric`,
  `alter table loans add column if not exists monthly_hoa numeric`,
  `alter table loans add column if not exists closing_costs numeric`,
  // Client reviews from the public site. Every review starts as 'pending' and shows on the site only after a listed
  // agent publishes it. The reviewer's email is private (used to check they were a client) and is never shown.
  `create table if not exists reviews (
     id uuid primary key,
     name text not null,
     email text not null,
     rating int not null check (rating between 1 and 5),
     loan_type text not null default '',
     comment text not null,
     status text not null default 'pending' check (status in ('pending','published','hidden')),
     known_client boolean not null default false,
     ip_hash text not null default '',
     created_at timestamptz not null default now(),
     decided_at timestamptz,
     decided_by text)`,
  `create index if not exists reviews_status on reviews(status, created_at)`,
];

export async function db(): Promise<Sql> {
  if (!client) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set. Connect a Neon database in Vercel → Storage.");
    client = neon(url);
  }
  if (!ready) {
    const c = client;
    ready = (async () => { for (const s of SCHEMA) await c.query(s); })().catch((e) => { ready = null; throw e; });
  }
  await ready;
  return client;
}
