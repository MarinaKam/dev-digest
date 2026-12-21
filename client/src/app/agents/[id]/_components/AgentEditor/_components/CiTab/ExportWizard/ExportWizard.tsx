"use client";
import { useTranslations } from "next-intl";
import { Button, ExportWizardSteps } from "@devdigest/ui";
import { useExportWizard } from "./hooks/useExportWizard";
import { useWizardDialog } from "./hooks/useWizardDialog";
import { PreviewStep } from "./PreviewStep";
import { ConfigureStep } from "./ConfigureStep";
import { TargetStep } from "./TargetStep";
import { InstallStep } from "./InstallStep";
import { styles as s } from "../styles";

const STEPS = ["target", "preview", "configure", "install"] as const;
interface ExportWizardProps { agentId: string; agentName: string; onClose: () => void }
export function ExportWizard({ agentId, agentName, onClose }: ExportWizardProps) {
  const t = useTranslations("ci.wizard");
  const wizard = useExportWizard(agentId);
  const dialog = useWizardDialog();
  return <dialog ref={dialog} style={s.dialog} aria-labelledby="ci-wizard-title" onCancel={(event) => { event.preventDefault(); if (!wizard.pending) onClose(); }}>
    <header style={s.dialogHeader}>
      <div style={{ flex: 1 }}><h2 id="ci-wizard-title" style={s.heading}>{t("title")}</h2><p style={{ ...s.muted, marginTop: 4 }}>{t("subtitle", { agentName })}</p></div>
      <Button kind="tertiary" size="sm" icon="X" aria-label={t("cancel")} disabled={wizard.pending} onClick={onClose} />
    </header>
    <div style={s.dialogBody}>
      <section style={{ overflowX: "auto", paddingBottom: 4 }} aria-label={t("progress", { step: wizard.step + 1 })}>
        <ExportWizardSteps step={wizard.step} labels={STEPS.map((step) => t(`steps.${step}`))} />
      </section>
      {wizard.step === 0 && <TargetStep repo={wizard.repo} onChange={wizard.setRepo} />}
      {wizard.step === 1 && wizard.preview && <PreviewStep files={wizard.preview.files} override={wizard.override} onChange={wizard.setOverride} />}
      {wizard.step === 2 && <ConfigureStep reopened={wizard.reopened} postAs={wizard.postAs} onChange={wizard.changeConfig} />}
      {wizard.step === 3 && <InstallStep wizard={wizard} />}
      {wizard.error && <p role="alert" style={{ ...s.notice, color: "var(--crit)" }}>{wizard.error.message}</p>}
    </div>
    <footer style={s.dialogFooter}>
      <Button disabled={wizard.pending || wizard.step === 0} onClick={wizard.back}>{t("back")}</Button>
      {wizard.step < 3 && <Button kind="primary" loading={wizard.pending} disabled={!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(wizard.repo)} onClick={wizard.next}>{wizard.pending ? t("working") : t("next")}</Button>}
      {wizard.step === 3 && <Button disabled={wizard.pending} onClick={onClose}>{t("cancel")}</Button>}
    </footer>
  </dialog>;
}
