/* DiffViewer — basic GitHub-style unified diff viewer. Renders real PrFile.patch
   (unified-diff text from the F1 API) as a list of collapsible FileCards.
   Optional inline comments (Files changed tab): hover a line → "+" → comment,
   posted live to GitHub; existing GitHub review comments render inline.
   With `groups` the files are shown as Smart Diff role groups. */
"use client";

import { useTranslations } from "next-intl";
import type { PrFile } from "@devdigest/shared";
import { type DiffCommentApi } from "../comments";
import type { DiffFindingApi } from "../findings";
import { s } from "../styles";
import { FileCard } from "../FileCard";
import { SmartDiffGroup, type DiffGroup } from "../SmartDiffGroup";

interface DiffViewerProps {
  files: PrFile[];
  commenting?: DiffCommentApi;
  findingApi?: DiffFindingApi;
  groups?: DiffGroup[];
}

export function DiffViewer({ files, commenting, findingApi, groups }: DiffViewerProps) {
  const t = useTranslations("shell");
  if (!files || files.length === 0) {
    return <div style={s.empty}>{t("diffViewer.noChangedFiles")}</div>;
  }
  if (groups) {
    return (
      <div>
        {groups.map((g) => (
          <SmartDiffGroup
            key={g.role}
            role={g.role}
            files={g.files}
            flaggedCount={g.flaggedCount}
            commenting={commenting}
            findingApi={findingApi}
          />
        ))}
      </div>
    );
  }
  return (
    <div style={s.list}>
      {files.map((file) => (
        <FileCard key={file.path} file={file} commenting={commenting} findingApi={findingApi} />
      ))}
    </div>
  );
}
