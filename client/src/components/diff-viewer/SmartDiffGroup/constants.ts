import type { SmartDiffRole } from "@devdigest/shared";

/** The UI kit has no purple variable (decision D10); same purple as the Avatar palette. */
const TESTS_COLOR = "#8b5cf6";

interface RoleMeta {
  color: string;
  /** Message keys under `prReview.smartDiff`. */
  labelKey: "coreLabel" | "testsLabel" | "wiringLabel" | "docsLabel" | "boilerplateLabel";
  descKey: "coreDesc" | "testsDesc" | "wiringDesc" | "docsDesc" | "boilerplateDesc";
  defaultOpen: boolean;
}

export const ROLE_META: Record<SmartDiffRole, RoleMeta> = {
  core: { color: "var(--accent)", labelKey: "coreLabel", descKey: "coreDesc", defaultOpen: true },
  tests: { color: TESTS_COLOR, labelKey: "testsLabel", descKey: "testsDesc", defaultOpen: true },
  wiring: { color: "var(--warn)", labelKey: "wiringLabel", descKey: "wiringDesc", defaultOpen: true },
  docs: { color: "var(--ok)", labelKey: "docsLabel", descKey: "docsDesc", defaultOpen: false },
  boilerplate: {
    color: "var(--text-muted)",
    labelKey: "boilerplateLabel",
    descKey: "boilerplateDesc",
    defaultOpen: false,
  },
};
