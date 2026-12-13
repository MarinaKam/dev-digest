import { useState } from "react";
import { useTranslations } from "next-intl";
import type { SkillImportPreview } from "@devdigest/shared";
import { useCreateSkill } from "@/lib/hooks/skills";
import { hasErrors, validateSkillForm, type SkillFormValues } from "../../../../helpers";
import { fitVersionNote } from "../helpers";

/**
 * The editable draft of an imported skill and its save. The draft starts from
 * the parsed preview; a body with injection flags starts disabled (spec 004).
 * The version note names where the skill came from.
 */
export function useImportForm(preview: SkillImportPreview, origin: string | undefined, onSaved: (id: string) => void) {
  const t = useTranslations("skills");
  const create = useCreateSkill();
  const [form, setForm] = useState<SkillFormValues>(() => ({
    name: preview.draft.name,
    description: preview.draft.description,
    type: preview.draft.type,
    body: preview.draft.body,
    enabled: preview.injection_flags.length === 0,
  }));

  const save = () =>
    create.mutate(
      {
        ...form,
        source: preview.draft.source,
        version_note: fitVersionNote(
          origin
            ? t("import.versionNoteUrl", { url: origin })
            : t("import.versionNote", { file: preview.core_path }),
        ),
      },
      { onSuccess: (skill) => onSaved(skill.id) },
    );

  return {
    form,
    change: (patch: Partial<SkillFormValues>) => setForm((prev) => ({ ...prev, ...patch })),
    invalid: hasErrors(validateSkillForm(form)),
    saving: create.isPending,
    save,
  };
}
