"use client";
// A submit button that shows a waiting message while the form is being processed.
import { useFormStatus } from "react-dom";

export function SubmitButton({ label, pending }: { label: string; pending: string }) {
  const { pending: busy } = useFormStatus();
  return <button className="btn" disabled={busy} aria-busy={busy}>{busy ? pending : label}</button>;
}
