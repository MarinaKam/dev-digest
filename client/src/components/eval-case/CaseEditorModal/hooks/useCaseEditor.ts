/* useCaseEditor — form state, validation, save and test run of the case dialog. */
"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import type { EvalCaseInput, SaveEvalCaseInput } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { useCreateEvalCase, useUpdateEvalCase } from "@/lib/hooks/evals";
import {
  contentKey,
  diffFiles,
  effectiveFile,
  emptyForm,
  formFromInput,
  serverError,
  toInput,
  trialError,
  validateForm,
  type CaseForm,
  type FieldErrors,
  type FieldName,
} from "../../case-form";
import { agentOf, baseOf, type CaseEditorModalProps } from "../types";
import { useCaseTrial } from "./useCaseTrial";

export type Texts = Partial<Record<FieldName | "general", string>>;

export function useCaseEditor(props: CaseEditorModalProps) {
  const t = useTranslations("evalCase");
  const base = baseOf(props);
  const [form, setForm] = useState<CaseForm>(() => (base ? formFromInput(base) : emptyForm()));
  const [errors, setErrors] = useState<Texts>({});
  const [runError, setRunError] = useState<string | null>(null);
  const agentId = agentOf(props);
  const create = useCreateEvalCase(agentId);
  const update = useUpdateEvalCase();
  const trial = useCaseTrial(agentId);
  const files = useMemo(() => diffFiles(form.diff), [form.diff]);
  const file = effectiveFile(form, files);
  const key = contentKey(form, file);
  const finished = trial.phase === "finished";
  const savedId = finished && trial.key === key ? trial.id : null;

  /** The request body when the form passes the checks of a save; field errors are shown otherwise. */
  const check = (): EvalCaseInput | null => {
    const found: FieldErrors = validateForm(form, file, files);
    const texts: Texts = {};
    for (const [k, v] of Object.entries(found)) texts[k as FieldName] = t(`errors.${v.key}`, { max: v.max ?? 0 });
    setErrors(texts);
    return Object.keys(texts).length > 0 ? null : toInput(form, file, base);
  };

  const submit = async () => {
    setRunError(null);
    const input = check();
    if (!input) return;
    if (savedId && !(await trial.stillKnown())) return;
    const body: SaveEvalCaseInput = savedId ? { ...input, trial_id: savedId } : input;
    try {
      if (props.mode === "edit") await update.mutateAsync({ id: props.evalCase.id, input: body });
      else await create.mutateAsync(body);
      props.onClose();
    } catch (err) {
      const e = err instanceof ApiError ? serverError(err.code, err.details, err.message) : serverError(undefined, null, undefined);
      setErrors({ [e.field]: e.message || t(`errors.${e.key}`) });
    }
  };

  const runCase = async () => {
    setRunError(null);
    const input = check();
    if (!input) return;
    const err = await trial.run(input, key);
    if (!err) return;
    const e =
      err instanceof ApiError
        ? trialError(err.status, err.code, err.details, err.message)
        : trialError(undefined, undefined, null, undefined);
    const text = e.message || t(`errors.${e.key}`);
    if (e.field === "general") setRunError(text);
    else setErrors({ [e.field]: text });
  };

  return {
    base,
    form,
    errors,
    files,
    file,
    trial,
    runError,
    stale: finished && trial.key !== key,
    saved: savedId !== null,
    pending: create.isPending || update.isPending,
    change: (patch: Partial<CaseForm>) => setForm((f) => ({ ...f, ...patch })),
    submit,
    runCase,
  };
}
