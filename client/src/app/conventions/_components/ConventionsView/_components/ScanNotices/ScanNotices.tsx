import Link from "next/link";
import { useTranslations } from "next-intl";
import type { ConventionRun, ConventionScan, Skill } from "@devdigest/shared";
import { Icon } from "@devdigest/ui";
import { useTimeAgo } from "../../hooks/useTimeAgo";
import { s } from "./styles";

export interface ScanNoticesProps {
  scanning: boolean;
  running: ConventionRun | null;
  failure: Error | null;
  created: Skill | null;
  lastScan: ConventionScan | null;
}

/** The status lines above the list: run in flight, failure, skill created, last result. */
export function ScanNotices({ scanning, running, failure, created, lastScan }: ScanNoticesProps) {
  const t = useTranslations("conventions");
  const ago = useTimeAgo();

  return (
    <>
      {scanning && (
        <div role="status" style={s.notice("info")}>
          <Icon.RefreshCw size={14} style={s.spin} />
          <span>
            <strong>{t("page.runningTitle")}</strong>
            {running && ` · ${t("page.runningStarted", { when: ago(running.started_at) })}`}
            {running?.files_sampled != null && ` · ${t("page.runningFiles", { files: running.files_sampled })}`}
            {running?.model && ` · ${running.model}`}
          </span>
        </div>
      )}
      {failure && (
        <div role="alert" style={s.notice("error")}>
          <Icon.AlertTriangle size={14} />
          <span>
            {t("page.extractionFailed")}: {failure.message}
          </span>
        </div>
      )}
      {created && (
        <div role="status" style={s.notice("ok")}>
          <Icon.Check size={14} />
          <span>{t("modal.created", { name: created.name })}</span>
          <Link href={`/skills?skill=${created.id}`} style={s.noticeLink}>
            {t("modal.openSkill")}
          </Link>
        </div>
      )}
      {lastScan && !failure && !scanning && (
        <div style={s.notice("info")}>
          <Icon.ListChecks size={14} />
          <span>
            {lastScan.kept === 0
              ? t("page.nothingFound")
              : t("page.scanResult", { proposed: lastScan.proposed, kept: lastScan.kept, added: lastScan.added })}
          </span>
        </div>
      )}
    </>
  );
}
