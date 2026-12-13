import { useEffect, useRef, useState } from "react";

/**
 * Copies text to the clipboard and reports `copied` for `resetMs`, for a brief "Copied"
 * confirmation. A second copy restarts the full window; unmounting clears the pending reset.
 */
export function useCopyToClipboard(resetMs: number) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const copy = (text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), resetMs);
  };
  return { copied, copy };
}
