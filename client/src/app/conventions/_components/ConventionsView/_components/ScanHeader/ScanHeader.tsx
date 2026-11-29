import { useTranslations } from "next-intl";
import type { ConventionScan } from "@devdigest/shared";
import { Button } from "@devdigest/ui";
import { useTimeAgo } from "../../hooks/useTimeAgo";
import { s } from "./styles";

export interface ScanHeaderProps {
  repoName: string;
  lastScan: ConventionScan | null;
  scanning: boolean;
  onRescan: () => void;
}

/** Page title with the repo name, the last-scan line and the Rescan button. */
export function ScanHeader({ repoName, lastScan, scanning, onRescan }: ScanHeaderProps) {
  const t = useTranslations("conventions");
  const ago = useTimeAgo();
  const subtitle = lastScan
    ? t("page.lastScan", { files: lastScan.files_sampled, when: ago(lastScan.at), model: lastScan.model })
    : t("page.subtitle");

  return (
    <div style={s.header}>
      <div style={s.headerText}>
        <h1 style={s.title}>
          {t("page.headingPrefix")}
          <span className="mono" style={s.repo}>
            {repoName}
          </span>
        </h1>
        <p style={s.subtitle}>{subtitle}</p>
      </div>
      {lastScan && (
        <div style={s.headerActions}>
          {/* A disabled button gets no hover events: the wrapper carries the tooltip. */}
          <span title={scanning ? t("page.runningHint") : undefined}>
            <Button kind="secondary" size="sm" icon="RefreshCw" loading={scanning} disabled={scanning} onClick={onRescan}>
              {scanning ? t("page.scanning") : t("page.rescan")}
            </Button>
          </span>
        </div>
      )}
    </div>
  );
}
