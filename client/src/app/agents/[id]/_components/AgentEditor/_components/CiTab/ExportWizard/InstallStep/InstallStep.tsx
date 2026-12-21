import { useTranslations } from "next-intl";
import { Badge, Button, Card, SectionLabel } from "@devdigest/ui";
import type { useExportWizard } from "../hooks/useExportWizard";
import { PreviewStep } from "../PreviewStep";
import { styles as s } from "../../styles";

interface InstallStepProps { wizard: ReturnType<typeof useExportWizard> }
export function InstallStep({ wizard }: InstallStepProps) {
  const t = useTranslations("ci.wizard");
  if (!wizard.preview) return null;
  return <div style={s.stack}>
    <details>
      <summary style={{ cursor: "pointer", fontSize: 13, marginBottom: 12 }}>{t("finalPreview")}</summary>
      <PreviewStep files={wizard.preview.files} />
    </details>
    <label style={s.row}><input type="checkbox" checked={wizard.accepted} onChange={(event) => wizard.setAccepted(event.target.checked)} /> {t("accept")}</label>
    <Card style={s.card}>
      <div style={s.row}><SectionLabel>{t("openPr")}</SectionLabel><Badge color="var(--ok)">{t("recommended")}</Badge></div>
      <p style={s.muted}>{t("installDescription", { repo: wizard.repo, count: wizard.preview.files.length })}</p>
      <div><Button kind="primary" icon="GitPullRequest" loading={wizard.pending} disabled={!wizard.accepted || !!wizard.prUrl} onClick={() => wizard.install("open_pr")}>{wizard.pending ? t("installing") : t("install")}</Button></div>
      {wizard.prUrl && <a href={wizard.prUrl} target="_blank" rel="noreferrer" style={{ color: "var(--accent)", fontSize: 13 }}>{t("viewPr")}</a>}
    </Card>
    <Card style={s.card}>
      <SectionLabel>{t("zip")}</SectionLabel>
      <p style={s.muted}>{t("zipHint")}</p>
      <div><Button icon="Copy" disabled={!wizard.accepted || wizard.pending} onClick={() => wizard.install("files")}>{t("zip")}</Button></div>
      {wizard.downloaded && <p role="status" style={s.muted}>{t("downloaded")}</p>}
    </Card>
    <p style={s.muted}>{t("secretHint")}</p><p style={s.muted}>{t("blockingHint")}</p>
  </div>;
}
