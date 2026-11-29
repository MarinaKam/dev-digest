import { useState } from "react";
import type { ConventionCandidate } from "@devdigest/shared";
import { SKILL_BODY_MAX, SKILL_DESCRIPTION_MAX } from "../../../constants";
import { conventionsToDraft, isValidSkillName, type ConventionsSkillDraft } from "../../../helpers";

type Overrides = Partial<ConventionsSkillDraft>;

/**
 * The form of "Create skill from conventions". The draft is built from the
 * checked conventions; a field the user edited keeps the edit when the
 * selection changes, and the body's title follows the typed name until the
 * body itself is edited.
 */
export function useConventionsSkillForm(conventions: ConventionCandidate[], repoName: string) {
  const [checked, setChecked] = useState<ReadonlySet<string>>(() => new Set(conventions.map((c) => c.id)));
  const [overrides, setOverrides] = useState<Overrides>({});
  const [enabled, setEnabled] = useState(true);

  const selected = conventions.filter((c) => checked.has(c.id));
  const draft = conventionsToDraft(selected, repoName, overrides.name);
  const name = draft.name;
  const description = overrides.description ?? draft.description;
  const body = overrides.body ?? draft.body;

  const nameOk = isValidSkillName(name);
  const descriptionOk = description.trim().length > 0 && description.length <= SKILL_DESCRIPTION_MAX;
  const bodyOk = body.trim().length > 0 && body.length <= SKILL_BODY_MAX;

  const toggle = (id: string, on: boolean) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const edit = (field: keyof ConventionsSkillDraft) => (value: string) =>
    setOverrides((o) => ({ ...o, [field]: value }));

  return {
    checked,
    toggle,
    selected,
    name,
    description,
    body,
    enabled,
    setEnabled,
    setName: edit("name"),
    setDescription: edit("description"),
    setBody: edit("body"),
    nameOk,
    bodyOk,
    valid: selected.length > 0 && nameOk && descriptionOk && bodyOk,
    /** The request body of the create call. */
    input: {
      convention_ids: selected.map((c) => c.id),
      name,
      description: description.trim(),
      body: body.trim(),
      enabled,
    },
  };
}
