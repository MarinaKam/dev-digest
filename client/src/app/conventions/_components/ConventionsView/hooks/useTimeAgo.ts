import { useFormatter, useNow } from "next-intl";

/** How often "5 minutes ago" is refreshed while the page is open. */
const REFRESH_MS = 5_000;

/**
 * A formatter for "5 minutes ago" that moves on while the page is open and
 * never says "in 5 seconds": the database clock may run a little ahead, so a
 * time later than now is shown as now.
 */
export function useTimeAgo(): (iso: string) => string {
  const format = useFormatter();
  const now = useNow({ updateInterval: REFRESH_MS });
  return (iso) => format.relativeTime(new Date(Math.min(Date.parse(iso), now.getTime())), now);
}
