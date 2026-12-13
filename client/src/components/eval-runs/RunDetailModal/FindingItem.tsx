import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { Finding } from "@devdigest/shared";
import { MarkdownBody } from "@/components/markdown-body";

export interface FindingItemProps {
  finding: Finding;
  /** A label word (match, in zone, unlabelled). */
  badge?: string;
  note?: ReactNode;
}

const ITEM_STYLE = { padding: "6px 0", borderTop: "1px solid var(--border)", listStyle: "none" } as const;
const BADGE_STYLE = { marginLeft: 8, padding: "1px 6px", border: "1px solid var(--border)", borderRadius: 4, fontSize: 12 } as const;

/** One finding as text: title, label, place and rationale (the rationale is markdown). */
export function FindingItem({ finding, badge, note }: FindingItemProps) {
  const t = useTranslations("eval.detail");
  return (
    <li style={ITEM_STYLE}>
      <strong>{finding.title}</strong>
      {badge && <span style={BADGE_STYLE}>{badge}</span>}
      <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
        {t("location", { file: finding.file, start: finding.start_line, end: finding.end_line })}
      </div>
      {note && <div style={{ fontSize: 12 }}>{note}</div>}
      <MarkdownBody>{finding.rationale}</MarkdownBody>
    </li>
  );
}
