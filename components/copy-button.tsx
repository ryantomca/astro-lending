"use client";
// Copies a value (e.g. a share link) to the clipboard.
import { useState } from "react";

export function CopyButton({ value }: { value: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="btn ghost sm" onClick={async () => {
      try { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 2000); } catch { /* the field can still be selected by hand */ }
    }}>{done ? "Copied" : "Copy"}</button>
  );
}
