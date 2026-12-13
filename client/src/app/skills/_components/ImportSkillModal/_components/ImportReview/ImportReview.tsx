"use client";

import { useTranslations } from "next-intl";
import { Button, Card } from "@devdigest/ui";
import type { SkillImportPreview } from "@devdigest/shared";
import { MarkdownBody } from "@/components/markdown-body";
import { SkillFields } from "../../../SkillFields";
import { s } from "../../styles";
import { ImportReport } from "./_components/ImportReport";
import { useImportForm } from "./hooks/useImportForm";

interface ImportReviewProps {
  preview: SkillImportPreview;
  /** The URL the draft was downloaded from; absent for a file import. */
  origin?: string;
  onClose: () => void;
  /** Called with the id of the saved skill. */
  onCreated: (id: string) => void;
}

/** The parsed draft, the import report and the Save skill button. Saves nothing until Save skill. */
export function ImportReview({ preview, origin, onClose, onCreated }: ImportReviewProps) {
  const t = useTranslations("skills");
  const { form, change, invalid, saving, save } = useImportForm(preview, origin, (id) => {
    onCreated(id);
    onClose();
  });

  return (
    <>
      <ImportReport preview={preview} origin={origin} />

      <SkillFields values={form} onChange={change} />

      <section style={s.section}>
        <div style={s.sectionTitle}>{t("import.previewTitle")}</div>
        <Card style={s.rendered}>
          <MarkdownBody>{form.body}</MarkdownBody>
        </Card>
      </section>

      {/* A failed save is reported by the global mutation error toast. */}
      <div style={s.actions}>
        <Button kind="secondary" onClick={onClose}>
          {t("import.cancel")}
        </Button>
        <Button kind="primary" icon="Check" onClick={save} disabled={invalid || saving}>
          {saving ? t("import.saving") : t("import.save")}
        </Button>
      </div>
    </>
  );
}
