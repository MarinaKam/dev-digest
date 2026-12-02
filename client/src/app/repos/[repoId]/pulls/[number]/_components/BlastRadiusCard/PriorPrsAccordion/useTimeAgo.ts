import { useFormatter, useNow } from "next-intl";

const REFRESH_MS = 60_000;

/** "2 days ago" for an ISO date; a time after now (clock skew) is shown as now. `''` gives `null`. */
export function useTimeAgo(): (iso: string) => string | null {
  const format = useFormatter();
  const now = useNow({ updateInterval: REFRESH_MS });
  return (iso) => {
    const ms = Date.parse(iso);
    if (!iso || Number.isNaN(ms)) return null;
    return format.relativeTime(new Date(Math.min(ms, now.getTime())), now);
  };
}
