"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { PENDING_COOKIE, cookieOpts, createLoginCode, endSession, isEmail, mayHavePortal, normEmail, verifyLoginCode } from "@/lib/auth";
import { sendEmail } from "@/lib/email";

export async function requestCode(fd: FormData) {
  const email = normEmail(fd.get("email"));
  if (!isEmail(email)) redirect("/login?e=email");
  let outcome: "sent" | "limit" | "config" = "sent";
  try {
    // People who don't have a portal see the same "check your email" screen, so the form can't be used to discover clients.
    if (await mayHavePortal(email)) {
      const code = await createLoginCode(email);
      if (!code) outcome = "limit";
      else if (!(await sendEmail(email, `Your Astro Lending sign-in code: ${code}`, [
        `Your sign-in code is <b style="font-size:22px;letter-spacing:3px">${code}</b>`,
        "It expires in 10 minutes. Never share this code with anyone, including people who say they work with us.",
      ]))) outcome = "config";
    }
  } catch (e) {
    console.error("requestCode failed", e);
    outcome = "config";
  }
  if (outcome !== "sent") redirect(`/login?e=${outcome}`);
  (await cookies()).set(PENDING_COOKIE, email, cookieOpts(15 * 60));
  redirect("/login?step=code");
}

export async function checkCode(fd: FormData) {
  const email = normEmail((await cookies()).get(PENDING_COOKIE)?.value);
  const code = String(fd.get("code") ?? "").slice(0, 20);
  if (!email) redirect("/login");
  if (!(await verifyLoginCode(email, code))) redirect("/login?step=code&e=code");
  redirect("/portal");
}

export async function signOut() {
  await endSession();
  redirect("/login");
}
