/* DocViewer — the right pane of Project Context: the document's header, its
   rendered markdown (Preview) or its raw text (Edit). Mount it with
   `key={path}` so another document starts a fresh editor. */
"use client";

import { useTranslations } from "next-intl";
import { Button, ErrorState, Skeleton } from "@devdigest/ui";
import { MarkdownBody } from "@/components/markdown-body";
import { KindBadge } from "@/components/project-context";
import { useContextFile } from "@/lib/hooks/context";
import { formatCompactTokens } from "@/lib/project-context";
import { DocEditor } from "./_components/DocEditor";
import { useDocEditor } from "./hooks/useDocEditor";
import { s } from "./styles";

export interface DocViewerProps {
  repoId: string;
  /** Repo-relative path of the selected document. */
  path: string;
}

export function DocViewer({ repoId, path }: DocViewerProps) {
  const t = useTranslations("context");
  const file = useContextFile(repoId, path);
  const doc = file.data;
  const editor = useDocEditor(repoId, path, doc?.content ?? "");

  if (file.isLoading) {
    return (
      <div style={s.skeleton}>
        <Skeleton height={18} width="40%" />
        <Skeleton height={14} />
        <Skeleton height={14} width="85%" />
      </div>
    );
  }
  if (!doc) return <ErrorState title={t("editor.loadError")} onRetry={() => file.refetch()} />;

  return (
    <div style={s.root}>
      <div style={s.header}>
        <span className="mono" style={s.path}>
          {path}
        </span>
        <KindBadge kind={doc.kind} />
        <span style={s.spacer} />
        <fieldset style={s.toggle} aria-label={t("editor.modeLabel")}>
          <Button size="sm" kind="secondary" active={editor.mode === "preview"} aria-pressed={editor.mode === "preview"} onClick={editor.onPreview}>
            {t("editor.preview")}
          </Button>
          <Button size="sm" kind="secondary" active={editor.mode === "edit"} aria-pressed={editor.mode === "edit"} onClick={editor.onEdit}>
            {t("editor.edit")}
          </Button>
        </fieldset>
        <span style={s.meta}>{t("page.tokens", { tokens: formatCompactTokens(doc.tokens) })}</span>
        <span style={s.meta}>{t("page.usedBy", { count: doc.used_by_agents })}</span>
        {editor.saved && (
          <span role="status" style={s.saved}>
            {t("editor.saved")}
          </span>
        )}
      </div>
      {editor.mode === "preview" ? (
        <MarkdownBody>{doc.content}</MarkdownBody>
      ) : (
        <DocEditor
          path={path}
          value={editor.value}
          dirty={editor.dirty}
          saving={editor.saving}
          saveFailed={editor.saveFailed}
          onChange={editor.onChange}
          onSave={editor.onSave}
          onCancel={editor.onCancel}
        />
      )}
    </div>
  );
}
