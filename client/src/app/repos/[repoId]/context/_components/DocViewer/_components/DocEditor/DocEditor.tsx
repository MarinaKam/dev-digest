/* DocEditor — the raw markdown of one document with the AC-37 warning, Save
   and Cancel. A text area of its own (not the kit's) so it can carry the path
   in its accessible name (NFR-6). */
"use client";

import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { s } from "./styles";

export interface DocEditorProps {
  path: string;
  value: string;
  /** The text differs from the loaded one. */
  dirty: boolean;
  saving: boolean;
  saveFailed: boolean;
  onChange: (value: string) => void;
  onSave: () => void;
  onCancel: () => void;
}

export function DocEditor({ path, value, dirty, saving, saveFailed, onChange, onSave, onCancel }: DocEditorProps) {
  const t = useTranslations("context");
  const common = useTranslations("common");
  return (
    <div style={s.root}>
      <p style={s.warning}>{t("editor.warning")}</p>
      <textarea
        className="mono"
        style={s.textarea}
        aria-label={t("editor.label", { path })}
        value={value}
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
      />
      {saveFailed && (
        <p role="alert" style={s.error}>
          {t("editor.saveError")}
        </p>
      )}
      <div style={s.actions}>
        <Button kind="primary" size="sm" disabled={!dirty || saving} loading={saving} onClick={onSave}>
          {saving ? t("editor.saving") : t("editor.save")}
        </Button>
        <Button kind="ghost" size="sm" onClick={onCancel}>
          {common("actions.cancel")}
        </Button>
      </div>
    </div>
  );
}
