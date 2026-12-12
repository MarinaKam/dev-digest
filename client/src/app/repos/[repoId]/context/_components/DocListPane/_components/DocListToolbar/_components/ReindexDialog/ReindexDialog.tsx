/* ReindexDialog — confirmation before Reindex replaces the local documents
   with the default branch on GitHub (AC-40). Cancel sends nothing. */
"use client";

import { useTranslations } from "next-intl";
import { Button, Modal } from "@devdigest/ui";
import { s } from "./styles";

export interface ReindexDialogProps {
  reindexing: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ReindexDialog({ reindexing, onCancel, onConfirm }: ReindexDialogProps) {
  const t = useTranslations("context");
  return (
    <Modal
      width={440}
      title={t("reindexDialog.title")}
      onClose={onCancel}
      footer={
        <div style={s.footer}>
          <Button kind="ghost" onClick={onCancel}>
            {t("reindexDialog.cancel")}
          </Button>
          <Button kind="primary" icon="Database" onClick={onConfirm} disabled={reindexing}>
            {reindexing ? t("toolbar.reindexing") : t("reindexDialog.confirm")}
          </Button>
        </div>
      }
    >
      <div style={s.body}>
        <p style={s.text}>{t("reindexDialog.body")}</p>
      </div>
    </Modal>
  );
}
