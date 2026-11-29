import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { SkillImportPreview } from "@devdigest/shared";
import { s } from "../../../../styles";

interface ImportReportProps {
  preview: SkillImportPreview;
  /** The URL the draft was downloaded from; absent for a file import. */
  origin?: string;
}

/** A titled list of the report; rendered only when it has items. */
function ReportSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section style={s.section}>
      <div style={s.sectionTitle}>{title}</div>
      <ul style={s.list}>{children}</ul>
    </section>
  );
}

/** What the import found: the trust warning, injection flags, warnings, skipped files and unread keys. */
export function ImportReport({ preview, origin }: ImportReportProps) {
  const t = useTranslations("skills");
  return (
    <>
      <div role="note" style={s.trust}>
        {t("import.trustWarning")}
      </div>
      <div style={s.muted}>{t("import.coreFile", { path: origin ?? preview.core_path })}</div>

      {preview.injection_flags.length > 0 && (
        <section role="alert" style={s.injection}>
          <div style={s.injectionTitle}>{t("import.injectionTitle")}</div>
          <div>{t("import.injectionBody")}</div>
          <ul style={s.list}>
            {preview.injection_flags.map((flag) => (
              <li key={flag} className="mono" style={s.flag}>
                {flag}
              </li>
            ))}
          </ul>
        </section>
      )}

      {preview.warnings.length > 0 && (
        <ReportSection title={t("import.warningsTitle")}>
          {preview.warnings.map((warning) => (
            <li key={warning} style={s.item}>
              {warning}
            </li>
          ))}
        </ReportSection>
      )}

      {preview.skipped_files.length > 0 && (
        <ReportSection title={t("import.skippedTitle")}>
          {preview.skipped_files.map((file) => (
            <li key={file.path} style={s.item}>
              <span className="mono" style={s.path}>
                {file.path}
              </span>
              <Badge color="var(--warn)">{t("import.skipped")}</Badge>
              <span style={s.muted}>{t(`import.reason.${file.reason}`)}</span>
            </li>
          ))}
        </ReportSection>
      )}

      {preview.ignored_keys.length > 0 && (
        <div style={s.muted}>{t("import.ignoredKeys", { keys: preview.ignored_keys.join(", ") })}</div>
      )}

      {preview.unreadable_keys.length > 0 && (
        <ReportSection title={t("import.unreadableTitle")}>
          {preview.unreadable_keys.map((item) => (
            <li key={`${item.key}:${item.line}`} style={s.item}>
              {t("import.unreadable", { key: item.key, line: item.line, reason: item.reason })}
            </li>
          ))}
        </ReportSection>
      )}
    </>
  );
}
