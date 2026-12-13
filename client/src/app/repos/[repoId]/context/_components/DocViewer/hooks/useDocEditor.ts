/* useDocEditor — Preview / Edit state of one document. `draft` is null until
   the user types, so a refetch of the same document never overwrites typing;
   the parent resets the whole editor with `key={path}` (AC-31, AC-38). */
"use client";

import { useState } from "react";
import { useSaveContextFile } from "@/lib/hooks/context";

export type DocMode = "preview" | "edit";

export function useDocEditor(repoId: string, path: string, content: string) {
  const [mode, setMode] = useState<DocMode>("preview");
  const [draft, setDraft] = useState<string | null>(null);
  const save = useSaveContextFile(repoId);

  const value = draft ?? content;
  const dirty = draft !== null && draft !== content;

  const edit = () => {
    save.reset();
    setMode("edit");
  };
  const preview = () => setMode("preview");
  const cancel = () => {
    save.reset();
    setDraft(null);
    setMode("preview");
  };
  const submit = () => {
    if (!dirty || save.isPending) return;
    // On failure the draft stays and the error shows inline.
    save.mutate(
      { path, content: value },
      {
        onSuccess: () => {
          setDraft(null);
          setMode("preview");
        },
      },
    );
  };

  return {
    mode,
    value,
    dirty,
    saving: save.isPending,
    saveFailed: save.isError,
    saved: save.isSuccess && mode === "preview",
    onEdit: edit,
    onPreview: preview,
    onChange: setDraft,
    onCancel: cancel,
    onSave: submit,
  };
}
