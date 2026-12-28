"use client";

import { useRouter } from "next/navigation";
import { useEffect, useTransition } from "react";

/** Gets the newest rows from the server (a link to the same page may show a saved copy), and does so by itself while the page is open. */
export function RefreshButton({ everySeconds }: { everySeconds?: number }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  useEffect(() => {
    if (!everySeconds) return;
    const t = setInterval(() => document.visibilityState === "visible" && router.refresh(), everySeconds * 1000);
    return () => clearInterval(t);
  }, [router, everySeconds]);
  return <button type="button" disabled={busy} onClick={() => start(() => router.refresh())} className="btn btn-ghost !py-2.5 !text-sm text-ink disabled:opacity-60"><span>{busy ? "Refreshing…" : "Refresh"}</span></button>;
}
