/* InlineComposer — shared inline comment composer (new comment or reply to a
   thread). Posts live to GitHub via the DiffCommentApi. */
"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Textarea, Button } from "@devdigest/ui";
import type { DiffCommentApi } from "../comments";
import { cs } from "../styles";

interface InlineComposerProps {
  commenting: DiffCommentApi;
  path: string;
  line: number;
  side: "LEFT" | "RIGHT";
  inReplyTo?: number;
  onClose: () => void;
}

export function InlineComposer({ commenting, path, line, side, inReplyTo, onClose }: InlineComposerProps) {
  const t = useTranslations("shell");
  const [text, setText] = useState("");
  const submit = async () => {
    const body = text.trim();
    if (!body) return;
    try {
      await commenting.onSubmit({
        path,
        line,
        side,
        body,
        ...(inReplyTo != null ? { in_reply_to: inReplyTo } : {}),
      });
      setText("");
      onClose();
    } catch {
      /* error toast is raised by the caller; keep the draft open */
    }
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the wrapper catches Escape and Cmd/Ctrl+Enter typed in the textarea inside it
    <div
      style={cs.thread}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") void submit();
      }}
    >
      <Textarea
        value={text}
        onChange={setText}
        rows={3}
        placeholder={t("diffViewer.commentPlaceholder")}
      />
      <div style={cs.composerActions}>
        <Button
          kind="primary"
          size="sm"
          icon="MessageSquare"
          loading={commenting.posting}
          disabled={commenting.posting || !text.trim()}
          onClick={() => void submit()}
        >
          {t("diffViewer.post")}
        </Button>
        <Button kind="ghost" size="sm" onClick={onClose} disabled={commenting.posting}>
          {t("diffViewer.cancel")}
        </Button>
        <span style={cs.hint}>{t("diffViewer.postedToGitHub")}</span>
      </div>
    </div>
  );
}
