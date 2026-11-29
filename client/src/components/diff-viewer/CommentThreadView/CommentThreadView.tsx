/* CommentThreadView — a single thread (root comment + replies) with an inline
   reply composer. */
"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { CommentThread, DiffCommentApi } from "../comments";
import { cs } from "../styles";
import { CommentCard } from "../CommentCard";
import { InlineComposer } from "../InlineComposer";

interface CommentThreadViewProps {
  thread: CommentThread;
  commenting: DiffCommentApi;
  path: string;
}

export function CommentThreadView({ thread, commenting, path }: CommentThreadViewProps) {
  const t = useTranslations("shell");
  const [replying, setReplying] = useState(false);
  return (
    <div style={cs.thread}>
      {thread.comments.map((c) => (
        <CommentCard key={c.id} c={c} />
      ))}
      {commenting.canComment &&
        (replying ? (
          <InlineComposer
            commenting={commenting}
            path={path}
            line={thread.line!}
            side={thread.side}
            inReplyTo={thread.rootId}
            onClose={() => setReplying(false)}
          />
        ) : (
          <div>
            <Button
              kind="ghost"
              size="sm"
              icon="CornerDownRight"
              onClick={() => setReplying(true)}
            >
              {t("diffViewer.reply")}
            </Button>
          </div>
        ))}
    </div>
  );
}
