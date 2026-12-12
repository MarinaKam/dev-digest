/* DocListToolbar — Refresh, Reindex and Download for the Project Context list.
   Refresh re-reads the local clone and keeps edits; Reindex fetches GitHub and
   replaces saved edits, so it asks first (AC-40). Download saves the open
   document's loaded text (AC-42). */
"use client";

import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { ReindexDialog } from "./_components/ReindexDialog";
import { useDocListToolbar } from "./hooks/useDocListToolbar";
import { s } from "./styles";

export interface DocListToolbarProps {
  repoId: string;
  selectedPath: string | null;
  /** The repository has no finished clone: there is nothing to reindex. */
  cloneMissing: boolean;
  refreshing: boolean;
  onRefresh: () => void;
}

export function DocListToolbar({ repoId, selectedPath, cloneMissing, refreshing, onRefresh }: DocListToolbarProps) {
  const t = useTranslations("context");
  const bar = useDocListToolbar(repoId, selectedPath);
  const refreshLabel = refreshing ? t("page.refreshing") : t("page.refresh");
  const reindexLabel = bar.reindexing ? t("toolbar.reindexing") : t("toolbar.reindex");

  return (
    <div style={s.bar}>
      <Button
        kind="ghost"
        size="sm"
        icon="RefreshCw"
        aria-label={refreshLabel}
        title={refreshLabel}
        disabled={bar.reindexing}
        loading={refreshing}
        onClick={onRefresh}
      />
      <Button
        kind="ghost"
        size="sm"
        icon="Database"
        aria-label={reindexLabel}
        title={reindexLabel}
        disabled={cloneMissing}
        loading={bar.reindexing}
        onClick={bar.onAskReindex}
      />
      <Button
        kind="ghost"
        size="sm"
        icon="Download"
        aria-label={t("toolbar.download")}
        title={t("toolbar.download")}
        disabled={!bar.canDownload}
        onClick={bar.onDownload}
      />
      {bar.confirming && (
        <ReindexDialog reindexing={bar.reindexing} onCancel={bar.onCancelReindex} onConfirm={bar.onConfirmReindex} />
      )}
    </div>
  );
}
