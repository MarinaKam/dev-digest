"use client";

import { useTranslations } from "next-intl";
import type { OnboardingTourFile } from "@devdigest/shared";
import { allHotnessZero, githubBlobUrl } from "@/lib/onboarding";
import { s } from "./styles";

interface FileListSectionProps {
  kind: "critical_paths" | "guided_reading";
  files: readonly OnboardingTourFile[];
  /** GitHub owner, repo name and the indexed commit the links point at. */
  owner: string;
  name: string;
  sha: string;
}

/** Ranked files as GitHub links (AC-12, AC-22, AC-24); a long path is cut, its title keeps it (EC-22). */
export function FileListSection({ kind, files, owner, name, sha }: FileListSectionProps) {
  const t = useTranslations("onboardingTour");
  const critical = kind === "critical_paths";

  if (files.length === 0) {
    return <p style={s.missing}>{t(critical ? "missing.criticalPaths" : "missing.readingPath")}</p>;
  }

  return (
    <div>
      {allHotnessZero(files) && <p style={s.note}>{t("hotness.note")}</p>}
      <ul style={s.list}>
        {files.map((file) => {
          const href = githubBlobUrl(owner, name, sha, file.path);
          return (
            <li key={file.path} style={s.item}>
              <div style={s.row}>
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mono"
                  style={s.path}
                  title={file.path}
                >
                  {file.path}
                </a>
                <span style={s.percentile}>{t("percentile", { percentile: file.percentile })}</span>
                {critical && (
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={s.open}
                    aria-label={t("actions.openFile", { path: file.path })}
                  >
                    {t("actions.open")}
                  </a>
                )}
              </div>
              {file.why && <p style={s.why}>{file.why}</p>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
