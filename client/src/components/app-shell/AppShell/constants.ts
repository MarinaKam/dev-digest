/** Constants for AppShell (extracted magic values). */
import type { RepoAccessCode } from "@devdigest/shared";

/** Window (ms) to press the second key of a `g`-then-key navigation chord. */
export const G_NAV_TIMEOUT_MS = 1200;

/** Message key in `shell.repoAccess` for each access code (keys are camelCase). */
export const ACCESS_LABEL_KEY = {
  no_access: "noAccess",
  not_found: "notFound",
  auth_failed: "authFailed",
  network: "network",
  unknown: "unknown",
} as const satisfies Record<RepoAccessCode, string>;
