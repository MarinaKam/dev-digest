import type { OnboardingSectionKind } from "@devdigest/shared";

/** The DOM id of a section card; the table of contents scrolls to it. */
export function sectionAnchorId(kind: OnboardingSectionKind): string {
  return `tour-${kind.replaceAll("_", "-")}`;
}
