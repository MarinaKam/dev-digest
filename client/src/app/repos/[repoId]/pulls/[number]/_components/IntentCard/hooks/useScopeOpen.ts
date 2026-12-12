"use client";

import { useCallback, useEffect, useState } from "react";

const keyOf = (prId: string) => `intent-scope-open:${prId}`;

/** Open state of the scope lists, remembered per PR. Read after mount: the server render has no storage. */
export function useScopeOpen(prId: string): [boolean, () => void] {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    try {
      setOpen(localStorage.getItem(keyOf(prId)) === "1");
    } catch {
      setOpen(false);
    }
  }, [prId]);

  const toggle = useCallback(() => {
    const next = !open;
    setOpen(next);
    try {
      localStorage.setItem(keyOf(prId), next ? "1" : "0");
    } catch {
      /* storage unavailable: the state still works for this visit */
    }
  }, [open, prId]);

  return [open, toggle];
}
