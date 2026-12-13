/* EvalCaseButton — "Turn into eval case" on a finding card. The query hook lives
   only in EvalCaseDialog, which mounts after the click, so the card itself needs
   no QueryClientProvider. */
"use client";

import { useState } from "react";
import type { KeyboardEvent, MouseEvent } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { Button, Modal } from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { CaseEditorModal } from "@/components/eval-case";
import { useEvalCaseDraft } from "@/lib/hooks/evals";

/** Keys pressed in the dialog must not reach the window shortcuts of the findings panel. */
const stopKeys = (e: KeyboardEvent) => e.stopPropagation();
/** React events bubble through a portal to the React parent: a click in the dialog must not toggle the card. */
const stopClicks = (e: MouseEvent) => e.stopPropagation();

const WRAP_STYLE = { display: "inline-block", position: "relative" } as const;
const HINT_STYLE = { position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" } as const;

const KNOWN_CODES = ["finding_without_agent", "finding_not_in_diff", "finding_not_decided"];

/** Own text per known 409 code; any other failure gets a generic line (the global toast shows the raw message). */
function messageKey(error: unknown): string {
  const code = error instanceof ApiError ? error.code : undefined;
  return code && KNOWN_CODES.includes(code) ? code : "generic";
}

function EvalCaseDialog({ findingId, onClose }: { findingId: string; onClose: () => void }) {
  const t = useTranslations("prReview");
  const draft = useEvalCaseDraft(findingId);
  if (draft.data) return <CaseEditorModal mode="draft" draft={draft.data} onClose={onClose} />;
  const failed = draft.isError;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: only stops key events from reaching window shortcuts
    <div onKeyDown={stopKeys}>
      <Modal
        width={480}
        title={t("evalCase.errorTitle")}
        onClose={onClose}
        footer={
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <Button kind="ghost" onClick={onClose}>
              {t("evalCase.close")}
            </Button>
          </div>
        }
      >
        <div role={failed ? "alert" : "status"} style={{ padding: 24, fontSize: 13 }}>
          {failed ? t(`evalCase.errors.${messageKey(draft.error)}`) : t("evalCase.loading")}
        </div>
      </Modal>
    </div>
  );
}

export function EvalCaseButton({ f }: { f: FindingRecord }) {
  const t = useTranslations("prReview");
  const [open, setOpen] = useState(false);
  const decided = !!f.accepted_at || !!f.dismissed_at;
  const hintId = `eval-case-hint-${f.id}`;
  const hint = decided ? null : t("evalCase.undecidedHint");
  return (
    <>
      <span style={WRAP_STYLE} title={hint ?? undefined}>
        <Button
          kind="ghost"
          size="sm"
          icon="Plus"
          disabled={!decided}
          aria-describedby={hint ? hintId : undefined}
          onClick={() => setOpen(true)}
        >
          {t("evalCase.button")}
        </Button>
        {hint && (
          <span id={hintId} style={HINT_STYLE}>
            {hint}
          </span>
        )}
      </span>
      {open &&
        createPortal(
          // biome-ignore lint/a11y/noStaticElementInteractions: only stops events from reaching the card and window shortcuts
          <div onClick={stopClicks} onKeyDown={stopKeys}>
            <EvalCaseDialog findingId={f.id} onClose={() => setOpen(false)} />
          </div>,
          document.body,
        )}
    </>
  );
}
