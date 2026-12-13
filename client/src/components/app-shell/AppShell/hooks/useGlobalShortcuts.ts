"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useActiveRepo } from "@/lib/repo-context";
import { G_NAV_TIMEOUT_MS } from "../constants";
import { shortcutFor } from "../helpers";

interface GlobalShortcutHandlers {
  onOpenPalette: () => void;
  onOpenHelp: () => void;
}

/**
 * Binds the global keyboard shortcuts: Cmd/Ctrl+K opens the command
 * palette, `?` opens shortcuts help, and `g`-then-key navigates to a section.
 */
export function useGlobalShortcuts({ onOpenPalette, onOpenHelp }: GlobalShortcutHandlers): void {
  const router = useRouter();
  const { repoId } = useActiveRepo();

  useEffect(() => {
    let gPending = false;
    let gTimer: ReturnType<typeof setTimeout> | undefined;
    const onKey = (e: KeyboardEvent) => {
      const action = shortcutFor(e, gPending, repoId);
      switch (action?.type) {
        case "palette":
          e.preventDefault();
          onOpenPalette();
          break;
        case "help":
          onOpenHelp();
          break;
        case "gPrefix":
          gPending = true;
          clearTimeout(gTimer);
          gTimer = setTimeout(() => (gPending = false), G_NAV_TIMEOUT_MS);
          break;
        case "go":
          gPending = false;
          if (action.href) router.push(action.href);
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      clearTimeout(gTimer);
    };
  }, [router, repoId, onOpenPalette, onOpenHelp]);
}
