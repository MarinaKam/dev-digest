/* FindingsPopover — a severity tally that opens a list of findings. Hovering
   it previews the list; clicking it pins the list open so its links can be
   used. A pinned list closes on Escape, on a second click, on a click outside
   and when the page is scrolled. Each finding shows severity, title, category,
   file:line, confidence and the start of the rationale. Presentational: the
   caller supplies the findings (already ordered) and what a title click does. */
"use client";

import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { FindingRecord, Severity } from "@devdigest/shared";
import { SeverityTally } from "../SeverityTally";
import { FindingItem } from "./_components/FindingItem";
import { usePopover } from "./hooks/usePopover";
import { s } from "./styles";

export interface FindingsPopoverProps {
  /** Findings per severity — drawn as the tally. All zeros renders nothing. */
  counts: Record<Severity, number>;
  /** The findings to list, in display order. `undefined` = still loading. */
  findings: FindingRecord[] | undefined;
  /** Heading of the list, e.g. "5 findings in this run". */
  heading: string;
  /** owner/repo + head sha — when both are known, file:line links to GitHub. */
  repoFullName?: string | null;
  headSha?: string | null;
  /** What a click on a finding's title does (e.g. jump to the run's findings). */
  onSelect?: () => void;
  /** Called when the list opens or closes — lets the caller load on demand. */
  onOpenChange?: (open: boolean) => void;
}

export function FindingsPopover({
  counts,
  findings,
  heading,
  repoFullName,
  headSha,
  onSelect,
  onOpenChange,
}: FindingsPopoverProps) {
  const t = useTranslations("prReview");
  const { rootRef, open, place, setHovered, togglePin, close } = usePopover(onOpenChange);

  if (counts.CRITICAL + counts.WARNING + counts.SUGGESTION === 0) return null;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the wrapper only widens the hover area (trigger + list); keyboard and screen-reader users operate the button inside it, which pins the list
    <span
      ref={rootRef}
      style={s.anchor}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      // The tally can sit inside a clickable row. A row must not treat clicks
      // in here (the trigger, a link, a finding's title) as clicks on itself.
      data-row-action
    >
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={togglePin}
        style={s.trigger}
      >
        <SeverityTally counts={counts} />
      </button>
      {open && (
        <div style={{ ...s.bridge, ...place?.wrapper }}>
          <div role="dialog" aria-label={heading} style={{ ...s.panel, maxHeight: place?.maxHeight }}>
            <div style={s.heading}>
              <Icon.FileText size={12} aria-hidden />
              {heading}
            </div>
            {findings === undefined ? (
              <div style={s.loading}>{t("popover.loading")}</div>
            ) : findings.length === 0 ? (
              // The counts and the findings come from different requests; if
              // they disagree, say so instead of showing a bare heading.
              <div style={s.loading}>{t("popover.empty")}</div>
            ) : (
              <ul style={s.list}>
                {findings.map((f) => (
                  <FindingItem
                    key={f.id}
                    finding={f}
                    repoFullName={repoFullName}
                    headSha={headSha}
                    onSelect={() => {
                      close();
                      onSelect?.();
                    }}
                  />
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </span>
  );
}
