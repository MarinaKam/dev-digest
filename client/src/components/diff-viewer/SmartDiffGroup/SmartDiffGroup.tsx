/* SmartDiffGroup — one role group of the Smart Diff: a sticky header (chevron,
   role square, label, description, files-with-findings dot, file count) and,
   when open, its FileCards. */
"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { PrFile, SmartDiffRole } from "@devdigest/shared";
import type { DiffCommentApi } from "../comments";
import type { DiffFindingApi } from "../findings";
import { chevronFor } from "../styles";
import { FileCard } from "../FileCard";
import { ROLE_META } from "./constants";
import { sg } from "./styles";

export interface DiffGroup {
  role: SmartDiffRole;
  files: PrFile[];
  /** Files of the group that have findings (server `finding_lines`). */
  flaggedCount: number;
}

interface SmartDiffGroupProps extends DiffGroup {
  commenting?: DiffCommentApi;
  findingApi?: DiffFindingApi;
}

export function SmartDiffGroup({ role, files, flaggedCount, commenting, findingApi }: SmartDiffGroupProps) {
  const t = useTranslations("prReview");
  const meta = ROLE_META[role];
  const empty = files.length === 0;
  const [open, setOpen] = useState(meta.defaultOpen);
  const expanded = open && !empty;
  const labelId = useId();

  return (
    <section aria-labelledby={labelId} style={{ ...sg.block, opacity: empty ? 0.5 : 1 }}>
      <button
        type="button"
        aria-expanded={expanded}
        disabled={empty}
        onClick={() => setOpen((o) => !o)}
        style={empty ? { ...sg.header, ...sg.headerEmpty } : sg.header}
      >
        <Icon.ChevronRight size={13} style={chevronFor(expanded)} />
        <span aria-hidden="true" style={{ ...sg.square, background: meta.color }} />
        <span id={labelId} style={sg.label}>{t(`smartDiff.${meta.labelKey}`)}</span>
        <span style={sg.desc}>{t(`smartDiff.${meta.descKey}`)}</span>
        <span style={sg.right}>
          {flaggedCount > 0 && (
            <span role="img" style={sg.flagged} aria-label={t("smartDiff.groupFindingFiles", { count: flaggedCount })}>
              <span aria-hidden="true" style={sg.flaggedDot} />
              <span aria-hidden="true" className="tnum" style={sg.flaggedCount}>
                {flaggedCount}
              </span>
            </span>
          )}
          <span className="tnum" style={sg.count}>
            {t("smartDiff.filesCount", { count: files.length })}
          </span>
        </span>
      </button>
      {expanded && (
        <div style={sg.files}>
          {files.map((file) => (
            <FileCard key={file.path} file={file} commenting={commenting} findingApi={findingApi} />
          ))}
        </div>
      )}
    </section>
  );
}
