import type { EvalCase, EvalCaseDraft, EvalCaseInput } from "@devdigest/shared";

export type CaseEditorModalProps = { onClose: () => void } & (
  | { mode: "create"; agentId: string }
  | { mode: "edit"; evalCase: EvalCase }
  | { mode: "draft"; draft: EvalCaseDraft }
);

/** The case the form starts from; a new case starts empty. */
export function baseOf(props: CaseEditorModalProps): EvalCaseInput | null {
  if (props.mode === "draft") return props.draft.case;
  if (props.mode !== "edit") return null;
  const { id: _id, owner_kind: _k, owner_id: _o, last_outcome: _l, ...input } = props.evalCase;
  return input;
}

/** The agent whose model a test run uses. */
export function agentOf(props: CaseEditorModalProps): string {
  if (props.mode === "create") return props.agentId;
  return props.mode === "draft" ? props.draft.agent_id : props.evalCase.owner_id;
}
