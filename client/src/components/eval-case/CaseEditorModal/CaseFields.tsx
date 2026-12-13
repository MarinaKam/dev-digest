/* CaseFields — the form fields of CaseEditorModal; each shows its own error. Native controls, so a label names each one. */
"use client";

import { useId } from "react";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { CaseForm, FieldName } from "../case-form";

const CONTROL = {
  width: "100%",
  padding: "10px 12px",
  borderRadius: 7,
  border: "1px solid var(--border-strong)",
  background: "var(--bg-elevated)",
  color: "var(--text-primary)",
  fontSize: 14,
} as const;
const ERROR = { fontSize: 12, color: "var(--crit)", marginTop: 6 } as const;
const LABEL = { display: "block", fontSize: 13, fontWeight: 600, color: "var(--text-secondary)", marginBottom: 6 } as const;

interface FieldProps {
  label: string;
  error?: string;
  hint?: string;
  children: (id: string, describedBy: string | undefined, invalid: boolean) => ReactNode;
}

function Field({ label, error, hint, children }: FieldProps) {
  const id = useId();
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div style={{ marginBottom: 16 }}>
      <label htmlFor={id} style={LABEL}>
        {label}
      </label>
      {children(id, describedBy, !!error)}
      {hint && !error && (
        <div id={`${id}-hint`} style={{ ...ERROR, color: "var(--text-muted)" }}>
          {hint}
        </div>
      )}
      {error && (
        <div id={`${id}-error`} role="alert" style={ERROR}>
          {error}
        </div>
      )}
    </div>
  );
}

interface CaseFieldsProps {
  form: CaseForm;
  files: string[];
  file: string;
  errors: Partial<Record<FieldName, string>>;
  onChange: (patch: Partial<CaseForm>) => void;
}

export function CaseFields({ form, files, file, errors, onChange }: CaseFieldsProps) {
  const t = useTranslations("evalCase.editor");
  const e = errors;
  const fileOptions = file && !files.includes(file) ? [...files, file] : files;
  const text = (name: FieldName, key: keyof CaseForm, label: string, withError = true) => (
    <Field label={label} error={withError ? e[name] : undefined}>
      {(id, d, bad) => (
        <input
          id={id}
          style={CONTROL}
          value={String(form[key])}
          aria-invalid={bad}
          aria-describedby={d}
          onChange={(ev) => onChange({ [key]: ev.target.value })}
        />
      )}
    </Field>
  );
  return (
    <>
      {text("name", "name", t("fields.name"))}
      <Field label={t("fields.type")}>
        {(id) => (
          <select
            id={id}
            style={CONTROL}
            value={form.type}
            onChange={(ev) => onChange({ type: ev.target.value as CaseForm["type"] })}
          >
            <option value="must_find">{t("types.must_find")}</option>
            <option value="must_not_flag">{t("types.must_not_flag")}</option>
          </select>
        )}
      </Field>
      {text("title", "title", t("fields.title"))}
      <Field label={t("fields.body")} error={e.body}>
        {(id, d, bad) => (
          <textarea
            id={id}
            rows={3}
            style={CONTROL}
            value={form.body}
            aria-invalid={bad}
            aria-describedby={d}
            onChange={(ev) => onChange({ body: ev.target.value })}
          />
        )}
      </Field>
      <Field label={t("fields.diff")} error={e.input_diff} hint={t("fields.diffHint")}>
        {(id, d, bad) => (
          <textarea
            id={id}
            rows={8}
            className="mono"
            style={CONTROL}
            value={form.diff}
            aria-invalid={bad}
            aria-describedby={d}
            onChange={(ev) => onChange({ diff: ev.target.value })}
          />
        )}
      </Field>
      <Field label={t("fields.file")} error={e.file}>
        {(id, d, bad) => (
          <select
            id={id}
            style={CONTROL}
            value={file}
            aria-invalid={bad}
            aria-describedby={d}
            onChange={(ev) => onChange({ file: ev.target.value })}
          >
            <option value="">{t("fields.filePlaceholder")}</option>
            {fileOptions.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        )}
      </Field>
      {form.type === "must_not_flag" && (
        <label style={{ display: "flex", gap: 8, marginBottom: 16, fontSize: 14 }}>
          <input
            type="checkbox"
            checked={form.wholeFile}
            onChange={(ev) => onChange({ wholeFile: ev.target.checked })}
          />
          {t("fields.wholeFile")}
        </label>
      )}
      {!(form.type === "must_not_flag" && form.wholeFile) && (
        <div style={{ display: "flex", gap: 12 }}>
          <div style={{ flex: 1 }}>{text("lines", "start", t("fields.start"))}</div>
          <div style={{ flex: 1 }}>{text("lines", "end", t("fields.end"), false)}</div>
        </div>
      )}
      <Field label={t("fields.notes")} error={e.notes}>
        {(id, d, bad) => (
          <textarea
            id={id}
            rows={2}
            style={CONTROL}
            value={form.notes}
            aria-invalid={bad}
            aria-describedby={d}
            onChange={(ev) => onChange({ notes: ev.target.value })}
          />
        )}
      </Field>
    </>
  );
}
