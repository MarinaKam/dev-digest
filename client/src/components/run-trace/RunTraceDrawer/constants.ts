/** Constants for the Run Trace + Live Log drawer (A5). */
import type { RunStatus } from "@devdigest/shared";
import type { DrawerRunStatus } from "./helpers";

/** Drawer width (px). */
export const DRAWER_WIDTH = 720;

/** Live-log stream viewport height (px). */
export const LOG_HEIGHT = 420;

/** Tab keys (Trace / Live log). */
export const TABS = ["trace", "log"] as const;
export type TraceTab = (typeof TABS)[number];

/** Prompt-assembly block accent colours (by leg). */
export const PROMPT_COLORS = {
  system: "var(--text-muted)",
  skills: "var(--accent)",
  memory: "var(--warn)",
  repoMap: "var(--accent)",
  specs: "var(--text-secondary)",
  callers: "var(--warn)",
  user: "var(--ok)",
} as const;

/** How long a Copy button shows "Copied" (ms). */
export const RAW_COPIED_MS = 1500;
export const PROMPT_COPIED_MS = 1200;

/** The drawer header's word for each run status, exhaustive over the contract's `RunStatus`. */
export const DRAWER_STATUS = {
  running: "running",
  done: "completed",
  failed: "failed",
  cancelled: "cancelled",
} as const satisfies Record<RunStatus, DrawerRunStatus>;

/** A run row without a status (or one this client does not know) reads as unavailable. */
export const DRAWER_STATUS_FALLBACK: DrawerRunStatus = "unavailable";
