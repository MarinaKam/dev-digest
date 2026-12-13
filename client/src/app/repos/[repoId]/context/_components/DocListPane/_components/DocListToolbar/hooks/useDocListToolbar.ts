/* useDocListToolbar — state of the toolbar: the Reindex confirmation, the busy
   flag and the Download of the selected document's loaded text (AC-40, AC-42). */
"use client";

import { useState } from "react";
import { useContextFile, useReindexContext } from "@/lib/hooks/context";
import { baseName, saveTextFile } from "@/lib/download";

export function useDocListToolbar(repoId: string, selectedPath: string | null) {
  const [confirming, setConfirming] = useState(false);
  const reindex = useReindexContext(repoId);
  // Same query key as the viewer: no extra request.
  const file = useContextFile(repoId, selectedPath);
  const text = file.data?.content;

  return {
    confirming,
    reindexing: reindex.isPending,
    canDownload: !!selectedPath && text !== undefined,
    onAskReindex: () => setConfirming(true),
    onCancelReindex: () => setConfirming(false),
    // The failure toast comes from the mutation cache; either way the dialog closes.
    onConfirmReindex: () => reindex.mutate(undefined, { onSettled: () => setConfirming(false) }),
    onDownload: () => {
      if (selectedPath && text !== undefined) saveTextFile(baseName(selectedPath), text);
    },
  };
}
