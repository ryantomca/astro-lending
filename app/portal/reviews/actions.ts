"use server";
// Publishing, hiding and deleting client reviews. Only loan officers listed in AGENT_EMAILS can do this.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { deleteReview, setReviewStatus } from "@/lib/reviews";

async function asListedAgent() {
  const user = await requireUser();
  if (!user.canCreateLoans) redirect("/portal");
  return user;
}

export async function decideReview(fd: FormData) {
  const user = await asListedAgent();
  const id = String(fd.get("id") ?? "");
  const to = String(fd.get("to") ?? "");
  if (to === "published" || to === "hidden" || to === "pending") await setReviewStatus(id, to, user.email);
  else if (to === "delete") await deleteReview(id);
  revalidatePath("/portal/reviews");
  redirect(`/portal/reviews#${to === "delete" ? "top" : "r-" + id}`);
}
