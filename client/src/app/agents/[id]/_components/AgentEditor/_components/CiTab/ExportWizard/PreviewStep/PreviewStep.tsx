import { useState } from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Card, SectionLabel } from "@devdigest/ui";
import type { CiFile } from "@devdigest/shared";
import { styles as s } from "../../styles";

interface PreviewStepProps { files: CiFile[]; override?: string; onChange?: (value: string) => void }
export function PreviewStep({ files, override, onChange }: PreviewStepProps) {
  const t = useTranslations("ci.wizard");
  const [path, setPath] = useState(".github/workflows/devdigest-review.yml");
  const file = files.find((entry) => entry.path === path) ?? files[0];
  if (!file) return null;
  const editable = file.editable && !!onChange;
  return <div style={s.stack}>
    <SectionLabel>{t("filesToCreate")}</SectionLabel>
    <Card pad={false} style={{ overflow: "hidden" }}>
      <div style={{ display: "flex", flexWrap: "wrap" }}>
        <nav aria-label={t("file")} style={{ flex: "1 1 240px", minWidth: 0, padding: 12, display: "grid", alignContent: "start", gap: 4, maxHeight: 360, overflow: "auto" }}>
          {files.map((entry) => <Button key={entry.path} kind="tertiary" active={entry.path === file.path}
            aria-pressed={entry.path === file.path} onClick={() => setPath(entry.path)}
            style={{ justifyContent: "flex-start", textAlign: "left", whiteSpace: "normal", overflowWrap: "anywhere", fontSize: 12 }}>
            <span className="mono">{entry.path}</span>
          </Button>)}
        </nav>
        <div style={{ flex: "2 1 340px", minWidth: 0, padding: 12, borderLeft: "1px solid var(--border)", display: "grid", gap: 12 }}>
          <div style={s.row}><Badge>{editable ? t("editable") : t("readOnly")}</Badge><span className="mono" style={{ ...s.muted, overflowWrap: "anywhere" }}>{file.path}</span></div>
          <textarea aria-label={file.path} style={s.code} spellCheck={false} readOnly={!editable}
            value={file.editable && override !== undefined ? override : file.contents}
            onChange={(event) => onChange?.(event.target.value)} />
        </div>
      </div>
    </Card>
    <p style={s.muted}>{t("editingHint")}</p>
    <p style={s.muted}>{t("fileCount", { count: files.length })}</p>
  </div>;
}
