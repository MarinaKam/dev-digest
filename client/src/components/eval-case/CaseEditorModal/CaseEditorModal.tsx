/* CaseEditorModal — create, edit or confirm (draft) one eval case. Stores nothing until saved; "Run case" tests it first.
   Mount it fresh per case (conditional render, or `key` = case id): the form starts from the props. */
"use client";

import type { KeyboardEvent } from "react";
import { useTranslations } from "next-intl";
import { Modal } from "@devdigest/ui";
import { CaseFields } from "./CaseFields";
import { CaseFooter } from "./CaseFooter";
import { CaseSummary } from "./CaseSummary";
import { CaseTrialResult } from "./CaseTrialResult";
import { useCaseEditor } from "./hooks/useCaseEditor";
import type { CaseEditorModalProps } from "./types";

export type { CaseEditorModalProps } from "./types";

/** Keys of the window shortcuts of the findings panel must not leak out of the dialog. */
const stopKeys = (e: KeyboardEvent) => e.stopPropagation();

export function CaseEditorModal(props: CaseEditorModalProps) {
  const t = useTranslations("evalCase");
  const ed = useCaseEditor(props);
  const silent = props.mode === "draft" && ed.form.type === "must_not_flag";
  const saveLabel = silent
    ? t("editor.saveDraftSilent")
    : t(`editor.${{ create: "saveCreate", edit: "saveEdit", draft: "saveDraftFind" }[props.mode]}`);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: only stops key events from reaching window shortcuts
    <div onKeyDown={stopKeys}>
      <Modal
        width={720}
        title={t(`editor.${{ create: "titleCreate", edit: "titleEdit", draft: "titleDraft" }[props.mode]}`)}
        subtitle={props.mode === "draft" ? t("editor.subtitleDraft") : t("editor.subtitleAgent")}
        onClose={props.onClose}
        footer={
          <CaseFooter
            trial={ed.trial}
            stale={ed.stale}
            saved={ed.saved}
            runError={ed.runError}
            saveLabel={saveLabel}
            pending={ed.pending}
            onCancel={props.onClose}
            onRun={ed.runCase}
            onSave={ed.submit}
          />
        }
      >
        <div style={{ padding: 24 }}>
          <CaseSummary draft={props.mode === "draft"} form={ed.form} file={ed.file} base={ed.base} />
          {ed.errors.general && (
            <p role="alert" style={{ color: "var(--crit)", fontSize: 13, marginBottom: 12 }}>
              {ed.errors.general}
            </p>
          )}
          <CaseFields form={ed.form} files={ed.files} file={ed.file} errors={ed.errors} onChange={ed.change} />
          <CaseTrialResult trial={ed.trial} />
        </div>
      </Modal>
    </div>
  );
}
