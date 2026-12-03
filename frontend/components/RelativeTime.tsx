// RelativeTime: renders the deterministic absolute UTC date on the server
// and on the first client render (identical markup), then switches to the
// relative "5m ago" form after hydration. Calling timeAgo() directly in
// render would differ between server and client because it reads Date.now().
"use client";
import { formatDateTime, timeAgo } from "../lib/api";
import { useMounted } from "../lib/use-mounted";

export function RelativeTime({ iso }: { iso: string }) {
  const mounted = useMounted();
  return <span title={formatDateTime(iso)}>{mounted ? timeAgo(iso) : formatDateTime(iso)}</span>;
}
