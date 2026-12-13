/* CodeLine — one rendered diff line: gutter number, +/- sign, text, plus the
   hover "+" affordance, any anchored comment threads, and an inline composer. */
"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { commentTargetFor, type CommentThread, type DiffCommentApi } from "../comments";
import { SEV } from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import { type Line } from "../helpers";
import { topSeverity, type DiffFindingApi } from "../findings";
import { cs, s, lineSignFor } from "../styles";
import { CommentThreadView } from "../CommentThreadView";
import { InlineComposer } from "../InlineComposer";
import { FindingMarker } from "./FindingMarker";
import { barFor, rowPropsFor } from "./styles";

interface CodeLineProps {
  ln: Line;
  path: string;
  threads: CommentThread[];
  commenting?: DiffCommentApi;
  /** Findings anchored to this line, most severe first (may be empty). */
  findings: FindingRecord[];
  findingApi?: DiffFindingApi;
  /** This row is the line the page asked to open at. */
  highlighted?: boolean;
  /** Colour of the target highlight (severity variable); accent when omitted. */
  targetColor?: string;
}

export function CodeLine({ ln, path, threads, commenting, findings, findingApi, highlighted, targetColor }: CodeLineProps) {
  const t = useTranslations("shell");
  const tp = useTranslations("prReview");
  const [hover, setHover] = useState(false);
  const [composing, setComposing] = useState(false);

  if (ln.kind === "hunk") {
    return (
      <div className="mono" style={s.hunk}>
        {ln.text}
      </div>
    );
  }

  const sign = ln.kind === "add" ? "+" : ln.kind === "del" ? "−" : "";
  const target = commenting?.canComment ? commentTargetFor(ln) : null;
  const showAdd = hover && !!target && !composing;
  // Bars and labels count the live findings only (a dismissed one is muted in its card).
  const markerSeverity = topSeverity(findings.filter((f) => !f.dismissed_at));

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the wrapper only tracks hover to reveal the "+" button; keyboard users reach that button directly
    <div
      style={cs.rowWrap}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <div
        {...rowPropsFor(ln, highlighted, targetColor)}
      >
        {markerSeverity && <span aria-hidden style={barFor(SEV[markerSeverity].c)} />}
        <span className="mono tnum" style={{ ...s.lineNo, ...s.lineNoAnchor }}>
          {showAdd && target && (
            <button
              type="button"
              title={t("diffViewer.addComment")}
              aria-label={t("diffViewer.addComment")}
              onClick={() => setComposing(true)}
              style={cs.addBtn}
            >
              +
            </button>
          )}
          {ln.newNo ?? ln.oldNo ?? ""}
        </span>
        <span className="mono" style={lineSignFor(ln.kind)}>
          {sign}
        </span>
        <span className="mono" style={s.lineText}>
          {ln.text || " "}
        </span>
        {markerSeverity && <FindingMarker severity={markerSeverity} />}
      </div>

      {commenting &&
        commenting.showComments &&
        threads.map((th) => (
          <CommentThreadView key={th.rootId} thread={th} commenting={commenting} path={path} />
        ))}

      {findingApi?.show && findings.length > 0 && (
        <section aria-label={tp("smartDiff.lineFindings", { line: ln.newNo ?? ln.oldNo ?? 0 })} style={cs.thread}>
          {findings.map((f) => (
            <findingApi.Card
              key={f.id}
              f={f}
              defaultExpanded
              pending={findingApi.pending}
              repoFullName={findingApi.repoFullName}
              headSha={findingApi.headSha}
              onAction={(action) => findingApi.onAction(f.id, action)}
            />
          ))}
        </section>
      )}

      {commenting && composing && target && (
        <InlineComposer
          commenting={commenting}
          path={path}
          line={target.line}
          side={target.side}
          onClose={() => setComposing(false)}
        />
      )}
    </div>
  );
}
