import { useTranslations } from "next-intl";
import type { Skill } from "@devdigest/shared";
import { useDeleteSkill } from "@/lib/hooks/skills";
import { useToast } from "@/lib/toast";

/** Deletes the skill after the user confirms, with the same prompt and toast as the editor's Delete. */
export function useConfirmDeleteSkill(skill: Skill, onDeleted: (id: string) => void) {
  const t = useTranslations("skills");
  const toast = useToast();
  const remove = useDeleteSkill();

  const confirmDelete = () => {
    const message = t("config.deleteConfirm", { name: skill.name, count: skill.used_by.length });
    if (!window.confirm(message)) return;
    // Failures reach the user through the global mutation error toast.
    remove.mutate(skill.id, {
      onSuccess: () => {
        toast.success(t("config.deletedToast"));
        onDeleted(skill.id);
      },
    });
  };

  return { confirmDelete, pending: remove.isPending };
}
