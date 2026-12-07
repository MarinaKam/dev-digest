/* FileCard — one collapsible file in the diff: header (path, +/- stat, comment
   count) and, when open, its parsed lines plus any outdated comments. */
"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { PrFile } from "@devdigest/shared";
import { parsePatch } from "../helpers";
import { buildThreads, keysForLine, partitionThreads, type CommentThread, type DiffCommentApi } from "../comments";
import { partitionFindings, type DiffFindingApi } from "../findings";
import { s, chevronFor } from "../styles";
import { CodeLine } from "../CodeLine";
import { OutdatedComments } from "../OutdatedComments";
import { UnanchoredFindings } from "../UnanchoredFindings";
import { findingsForLine, isTargetLine, threadsForLine, toneColor, type DiffTarget } from "./helpers";
import { useTargetCard } from "./hooks/useTargetCard";
import { fc } from "./styles";

interface FileCardProps {
  file: PrFile;
  commenting?: DiffCommentApi;
  findingApi?: DiffFindingApi;
  /** The card opens, highlights the line and scrolls there when it holds this file. */
  target?: DiffTarget;
  /** Shown when the target line is not among the shown lines (already translated). */
  outsideNote?: string;
}

export function FileCard({ file, commenting, findingApi, target, outsideNote }: FileCardProps) {
  const t = useTranslations("shell");
  const tp = useTranslations("prReview");
  const lines = useMemo(() => parsePatch(file.patch), [file.patch]);
  const { isTarget, range, targetLine, lineShown, open, setOpen, cardRef } = useTargetCard(file, lines, target);

  // Group this file's comments into threads, then split into ones we can anchor
  // to a rendered line vs. "outdated" (GitHub dropped the line / it's not here).
  const comments = commenting?.comments;
  const { matched, outdated } = useMemo(() => {
    if (!comments) return { matched: new Map<string, CommentThread[]>(), outdated: [] };
    const fileThreads = buildThreads(comments.filter((c) => c.path === file.path));
    const renderedKeys = new Set<string>();
    for (const ln of lines) for (const k of keysForLine(ln)) renderedKeys.add(k);
    return partitionThreads(fileThreads, renderedKeys);
  }, [comments, file.path, lines]);

  // Same split for findings: anchored to a rendered line vs. outside the patch.
  const fileFindings = findingApi?.byPath.get(file.path);
  const { byKey, unanchored } = useMemo(() => {
    const renderedKeys = new Set<string>();
    for (const ln of lines) for (const k of keysForLine(ln)) renderedKeys.add(k);
    return partitionFindings(fileFindings ?? [], renderedKeys);
  }, [fileFindings, lines]);
  const color = toneColor(target?.tone);
  const flagged = !!findingApi?.flaggedPaths.has(file.path);

  const commentCount = commenting
    ? commenting.comments.filter((c) => c.path === file.path).length
    : 0;

  return (
    <div ref={cardRef} data-target={isTarget || undefined} style={isTarget ? { ...s.fileCard, ...fc.scrollTarget(color) } : s.fileCard}>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} style={s.fileHeader}>
        <Icon.ChevronRight size={13} style={chevronFor(open)} />
        <Icon.FileText size={14} style={s.fileIcon} />
        <span style={fc.pathWrap}>
          <span className="mono" style={fc.pathText}>
            {file.path}
          </span>
          {flagged && (
            <span
              role="img"
              style={fc.dot}
              title={tp("smartDiff.fileHasFindings")}
              aria-label={tp("smartDiff.fileHasFindings")}
            />
          )}
        </span>
        <span className="mono tnum" style={s.fileStat}>
          <span style={s.addText}>+{file.additions}</span>{" "}
          <span style={s.delText}>−{file.deletions}</span>
        </span>
        {commentCount > 0 && (
          <span style={s.commentCount}>
            <Icon.MessageSquare size={12} />
            {commentCount}
          </span>
        )}
      </button>
      {open && (
        <div style={s.fileBody}>
          {targetLine !== null && !lineShown && outsideNote && (
            <div role="note" style={fc.note}>
              {outsideNote}
            </div>
          )}
          {lines.length === 0 ? (
            <div style={s.noDiff}>{t("diffViewer.noDiffText")}</div>
          ) : (
            lines.map((ln, i) => (
              <CodeLine
                // biome-ignore lint/suspicious/noArrayIndexKey: a patch line has no id; the list comes from immutable patch text and is never reordered
                key={i}
                ln={ln}
                path={file.path}
                threads={threadsForLine(ln, matched)}
                commenting={commenting}
                findings={findingsForLine(ln, byKey)}
                findingApi={findingApi}
                highlighted={isTargetLine(ln, range)}
                targetColor={color}
              />
            ))
          )}
          {commenting && commenting.showComments && <OutdatedComments threads={outdated} />}
          {findingApi?.show && <UnanchoredFindings findings={unanchored} api={findingApi} />}
        </div>
      )}
    </div>
  );
}
