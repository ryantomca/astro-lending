import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Footer, Header, ErrorBanner } from "@/components/chrome";
import { PENDING_COOKIE, currentUser } from "@/lib/auth";
import { checkCode, requestCode } from "./actions";

export const dynamic = "force-dynamic";

export default async function Login({ searchParams }: { searchParams: Promise<{ step?: string; e?: string }> }) {
  const sp = await searchParams;
  if (await currentUser().catch(() => null)) redirect("/portal");
  const pending = (await cookies()).get(PENDING_COOKIE)?.value;
  const codeStep = sp.step === "code" && pending;
  return (
    <>
      <Header />
      <main>
        <div className="panel narrow">
          <h1>Client/Agent Login</h1>
          <ErrorBanner code={sp.e} />
          {codeStep ? (
            <form action={checkCode} className="stack">
              <p className="mut">If <b>{pending}</b> has a portal, we just emailed it a 6-digit code. It expires in 10 minutes.</p>
              <label>Sign-in code
                <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required autoFocus />
              </label>
              <button className="btn">Sign in</button>
              <p className="small"><a href="/login">Use a different email or send a new code</a></p>
            </form>
          ) : (
            <form action={requestCode} className="stack">
              <p className="mut">For clients and agents of Astro Lending. Enter the email your loan officer has on file and we&apos;ll send you a one-time code.</p>
              <label>Email
                <input name="email" type="email" autoComplete="email" required autoFocus />
              </label>
              <button className="btn">Email me a code</button>
            </form>
          )}
        </div>
      </main>
      <Footer />
    </>
  );
}
