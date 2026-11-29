import { useState } from "react";
import { CONVENTION_RULE_MAX } from "../../../constants";

/**
 * Inline editing of a convention's rule: `draft` is null while the rule is
 * shown, the edited text while it is edited. `save` sends a trimmed, changed,
 * non-empty rule of at most `CONVENTION_RULE_MAX` characters and closes the
 * editor either way.
 */
export function useRuleDraft(rule: string, onRule: (rule: string) => void) {
  const [draft, setDraft] = useState<string | null>(null);
  const trimmed = draft?.trim() ?? "";
  const canSave = trimmed.length > 0 && trimmed.length <= CONVENTION_RULE_MAX && trimmed !== rule;

  const save = () => {
    if (canSave) onRule(trimmed);
    setDraft(null);
  };

  return {
    draft,
    canSave,
    edit: () => setDraft(rule),
    change: setDraft,
    cancel: () => setDraft(null),
    save,
  };
}
