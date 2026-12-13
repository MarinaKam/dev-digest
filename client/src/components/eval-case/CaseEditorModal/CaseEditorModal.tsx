/* CaseEditorModal — create, edit or confirm (draft) one eval case. Stores nothing until saved.
   Mount it fresh per case (conditional render, or `key` = case id): the form starts from the props. */
"use client";

import { useMemo, useState } from "react";
import type { KeyboardEvent } from "react";
import { useTranslations } from "next-intl";
import { Button, Modal } from "@devdigest/ui";
import type { EvalCase, EvalCaseDraft, EvalCaseInput } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { useCreateEvalCase, useUpdateEvalCase } from "@/lib/hooks/evals";
import {
  diffFiles,
  effectiveFile,
  emptyForm,
  formFromInput,
  serverError,
  toInput,
  validateForm,
  type CaseForm,
  type FieldErrors,
  type FieldName,
} from "../case-form";
import { CaseFields } from "./CaseFields";
import { CaseSummary } from "./CaseSummary";

export type CaseEditorModalProps = { onClose: () => void } & (
  | { mode: "create"; agentId: string }
  | { mode: "edit"; evalCase: EvalCase }
  | { mode: "draft"; draft: EvalCaseDraft }
);

type Texts = Partial<Record<FieldName | "general", string>>;

function baseOf(props: CaseEditorModalProps): EvalCaseInput | null {
  if (props.mode === "draft") return props.draft.case;
  if (props.mode !== "edit") return null;
  const { id: _id, owner_kind: _k, owner_id: _o, last_outcome: _l, ...input } = props.evalCase;
  return input;
}

/** Keys of the window shortcuts of the findings panel must not leak out of the dialog. */
const stopKeys = (e: KeyboardEvent) => e.stopPropagation();

export function CaseEditorModal(props: CaseEditorModalProps) {
  const t = useTranslations("evalCase");
  const base = baseOf(props);
  const [form, setForm] = useState<CaseForm>(() => (base ? formFromInput(base) : emptyForm()));
  const [errors, setErrors] = useState<Texts>({});
  const create = useCreateEvalCase(props.mode === "create" ? props.agentId : props.mode === "draft" ? props.draft.agent_id : null);
  const update = useUpdateEvalCase();
  const pending = create.isPending || update.isPending;
  const files = useMemo(() => diffFiles(form.diff), [form.diff]);
  const file = effectiveFile(form, files);
  const silent = props.mode === "draft" && form.type === "must_not_flag";

  const fail = (err: unknown) => {
    const e = err instanceof ApiError ? serverError(err.code, err.details, err.message) : serverError(undefined, null, undefined);
    setErrors({ [e.field]: e.message || t(`errors.${e.key}`) });
  };

  const submit = async () => {
    const found: FieldErrors = validateForm(form, file, files);
    const texts: Texts = {};
    for (const [k, v] of Object.entries(found)) texts[k as FieldName] = t(`errors.${v.key}`, { max: v.max ?? 0 });
    setErrors(texts);
    if (Object.keys(texts).length > 0) return;
    const input = toInput(form, file, base);
    try {
      if (props.mode === "edit") await update.mutateAsync({ id: props.evalCase.id, input });
      else await create.mutateAsync(input);
      props.onClose();
    } catch (err) {
      fail(err);
    }
  };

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
          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
            <Button kind="ghost" onClick={props.onClose}>
              {t("editor.cancel")}
            </Button>
            <Button kind="primary" onClick={submit} disabled={pending}>
              {pending ? t("editor.saving") : saveLabel}
            </Button>
          </div>
        }
      >
        <div style={{ padding: 24 }}>
          <CaseSummary draft={props.mode === "draft"} form={form} file={file} base={base} />
          {errors.general && (
            <p role="alert" style={{ color: "var(--crit)", fontSize: 13, marginBottom: 12 }}>
              {errors.general}
            </p>
          )}
          <CaseFields
            form={form}
            files={files}
            file={file}
            errors={errors}
            onChange={(patch) => setForm((f) => ({ ...f, ...patch }))}
          />
        </div>
      </Modal>
    </div>
  );
}
