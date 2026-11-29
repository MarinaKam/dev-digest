/** Constants for RepoAccessBanner. */
import type { RepoAccessCode } from "@devdigest/shared";

/** Message block in `prReview.access` for each access code (keys are camelCase). */
export const ACCESS_MESSAGE_KEY = {
  no_access: "noAccess",
  not_found: "notFound",
  auth_failed: "authFailed",
  network: "network",
  unknown: "unknown",
} as const satisfies Record<RepoAccessCode, string>;
