import { useState } from "react";

/** Copies text to the clipboard and reports `copied` for `resetMs`, for a brief "Copied" confirmation. */
export function useCopyToClipboard(resetMs: number) {
  const [copied, setCopied] = useState(false);
  const copy = (text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), resetMs);
  };
  return { copied, copy };
}
