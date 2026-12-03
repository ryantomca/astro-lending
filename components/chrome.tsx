import { signOut } from "@/app/login/actions";
import { ERRORS } from "@/lib/form";

export function Header({ email }: { email?: string }) {
  return (
    <header className="top">
      <div className="bar">
        <a className="brand" href={email ? "/portal" : "/"}>Astro Lending<small>Loan portal</small></a>
        {email ? (
          <form action={signOut} className="row">
            <span className="small mut">{email}</span>
            <button className="btn ghost sm">Sign out</button>
          </form>
        ) : (
          <a className="btn ghost sm" href="/">Back to site</a>
        )}
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer>
      Ryan Mehlert Tom, Mortgage Loan Originator, NMLS #2606920 · Corva Lending, NMLS #941606 · Equal Housing Opportunity.
      Figures in this portal are estimates for your reference and are not a commitment to lend; your Loan Estimate and
      Closing Disclosure are the official terms.
    </footer>
  );
}

export function ErrorBanner({ code }: { code?: string }) {
  const msg = code ? ERRORS[code] : "";
  return msg ? <div className="alert" role="alert">{msg}</div> : null;
}

export const money = (n: number | null | undefined, cents = false) =>
  n == null ? "—" : n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: cents ? 2 : 0 });
export const pct = (n: number | null | undefined, d = 3) => (n == null ? "—" : `${n.toFixed(d).replace(/0+$/, "").replace(/\.$/, "")}%`);
export const day = (s: string | null | undefined) =>
  s ? new Date(s + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—";
