/* case-form.ts — pure rules of the case editor: form state, files of a diff, limits, server field names. */
import type { EvalCaseInput, EvalExpectationType } from "@devdigest/shared";

/** Limits of the request (NFR-4); values cannot be imported from `@devdigest/shared` in app code. */
export const LIMITS = { name: 80, input_diff: 200_000, title: 300, body: 20_000, notes: 2_000 } as const;

export type FieldName = "name" | "input_diff" | "title" | "body" | "file" | "lines" | "notes";
export type FieldError = { key: string; max?: number };
export type FieldErrors = Partial<Record<FieldName, FieldError>>;

export interface CaseForm {
  name: string;
  diff: string;
  title: string;
  body: string;
  type: EvalExpectationType;
  file: string;
  start: string;
  end: string;
  wholeFile: boolean;
  notes: string;
}

export function emptyForm(): CaseForm {
  return {
    name: "",
    diff: "",
    title: "",
    body: "",
    type: "must_find",
    file: "",
    start: "",
    end: "",
    wholeFile: false,
    notes: "",
  };
}

export function formFromInput(c: EvalCaseInput): CaseForm {
  const { expectation: e } = c;
  return {
    name: c.name,
    diff: c.input_diff,
    title: c.input_meta.title,
    body: c.input_meta.body,
    type: e.type,
    file: e.file,
    start: e.start_line == null ? "" : String(e.start_line),
    end: e.end_line == null ? "" : String(e.end_line),
    wholeFile: e.start_line == null && e.end_line == null && e.type === "must_not_flag",
    notes: c.notes ?? "",
  };
}

const GIT_HEADER = "diff --git a/";
const NEW_SIDE = " b/";

/** New-side path of a `diff --git` or `+++ b/` line; linear, no backtracking. */
function pathOfLine(line: string): string | undefined {
  if (line.startsWith("+++ b/")) return line.slice(6);
  if (!line.startsWith(GIT_HEADER)) return undefined;
  const at = line.lastIndexOf(NEW_SIDE);
  return at < GIT_HEADER.length - 1 ? undefined : line.slice(at + NEW_SIDE.length);
}

/** Files named by a pasted unified diff, in order, without duplicates (new-side path); a text over the limit is not parsed. */
export function diffFiles(diff: string): string[] {
  if (diff.length > LIMITS.input_diff) return [];
  const files = new Set<string>();
  for (const line of diff.split("\n")) {
    const file = pathOfLine(line)?.trim();
    if (file) files.add(file);
  }
  return [...files];
}

/** The chosen file; a diff with a single file needs no choice. */
export function effectiveFile(form: CaseForm, files: string[]): string {
  return form.file || (files.length === 1 ? (files[0] ?? "") : "");
}

const tooLong = (value: string, max: number): FieldError | undefined =>
  value.length > max ? { key: "tooLong", max } : undefined;

function lineError(form: CaseForm): FieldError | undefined {
  if (form.type === "must_not_flag" && form.wholeFile) return undefined;
  const [a, b] = [form.start.trim(), form.end.trim()];
  if (!/^[1-9]\d*$/.test(a) || !/^[1-9]\d*$/.test(b)) return { key: "lineNumber" };
  return Number(a) > Number(b) ? { key: "lineOrder" } : undefined;
}

function fileError(file: string, files: string[]): FieldError | undefined {
  if (!file) return { key: "required" };
  return files.length > 0 && !files.includes(file) ? { key: "fileNotInDiff" } : undefined;
}

/** A non-empty diff that names no file is not a diff: one error at the diff, none at the file. */
const hasNoFile = (form: CaseForm, files: string[]) => form.diff.trim() !== "" && files.length === 0;

/** Checks done before sending: limits and the required values. */
export function validateForm(form: CaseForm, file: string, files: string[]): FieldErrors {
  const all: FieldErrors = {
    name: form.name.trim() ? tooLong(form.name, LIMITS.name) : { key: "required" },
    input_diff: form.diff.trim()
      ? (tooLong(form.diff, LIMITS.input_diff) ?? (hasNoFile(form, files) ? { key: "noFileInDiff" } : undefined))
      : { key: "required" },
    title: tooLong(form.title, LIMITS.title),
    body: tooLong(form.body, LIMITS.body),
    notes: tooLong(form.notes, LIMITS.notes),
    file: hasNoFile(form, files) ? undefined : fileError(file, files),
    lines: lineError(form),
  };
  const errors: FieldErrors = {};
  for (const k of Object.keys(all) as FieldName[]) {
    const e = all[k];
    if (e) errors[k] = e;
  }
  return errors;
}

/** `details.field` of an `eval_case_invalid` error; both `file` and `expectation.file` are accepted. */
export function fieldOfServerError(details: unknown): FieldName | null {
  const raw = (details as { field?: unknown } | null | undefined)?.field;
  if (typeof raw !== "string") return null;
  const field = raw.replace(/^expectation\./, "");
  if (field === "start_line" || field === "end_line") return "lines";
  return field === "input_diff" || field === "file" ? field : null;
}

/** The request body; severity, category, title and the source finding come from the opened case. */
export function toInput(form: CaseForm, file: string, base: EvalCaseInput | null): EvalCaseInput {
  const whole = form.type === "must_not_flag" && form.wholeFile;
  const e = base?.expectation;
  return {
    name: form.name.trim(),
    input_diff: form.diff,
    input_meta: { title: form.title, body: form.body, head_sha: base?.input_meta.head_sha ?? null },
    expectation: {
      type: form.type,
      file,
      start_line: whole ? null : Number(form.start),
      end_line: whole ? null : Number(form.end),
      severity: e?.severity ?? null,
      category: e?.category ?? null,
      title: e?.title ?? null,
    },
    source_finding_id: base?.source_finding_id ?? null,
    notes: form.notes.trim() ? form.notes : null,
  };
}

export type ServerError = { field: FieldName | "general"; key: string; message?: string };

/** Where a refused save is shown: the name, the field of `eval_case_invalid`, or the general line. */
export function serverError(code: string | undefined, details: unknown, message: string | undefined): ServerError {
  if (code === "eval_case_name_taken") return { field: "name", key: "nameTaken" };
  const field = code === "eval_case_invalid" ? fieldOfServerError(details) : null;
  return field ? { field, key: "invalid", message } : { field: "general", key: "general", message };
}

/** What a test run covers (AC-18): diff, title, description, type, file and lines. A name or notes edit keeps the result. */
export function contentKey(form: CaseForm, file: string): string {
  const whole = form.type === "must_not_flag" && form.wholeFile;
  const lines = whole ? null : [form.start.trim(), form.end.trim()];
  return JSON.stringify([form.diff, form.title, form.body, form.type, file, lines]);
}

/** Where a refused test run is shown: busy and rate limit as a line by the buttons, else like a refused save. */
export function trialError(status: number | undefined, code: string | undefined, details: unknown, message: string | undefined): ServerError {
  if (code === "eval_trial_busy") return { field: "general", key: "trialBusy" };
  if (status === 429) return { field: "general", key: "trialTooMany" };
  const refused = serverError(code, details, message);
  return refused.field === "general" ? { field: "general", key: "trialFailed", message } : refused;
}
