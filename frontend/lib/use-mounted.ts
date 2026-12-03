// useMounted: false during the server render and the first client render,
// true after hydration (set in an effect). Use it to gate browser-only
// rendering so the server and the initial client render produce identical
// markup — the client-only content appears as a normal post-hydration
// update, never as a hydration mismatch.
"use client";
import { useEffect, useState } from "react";

export function useMounted(): boolean {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  return mounted;
}
