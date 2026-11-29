import { CategoryTag, Icon, MonoLink, SEV } from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import { githubBlobUrl } from "@/lib/github-urls";
import { PERCENT } from "../../constants";
import { findingLocation } from "../../helpers";
import { s } from "../../styles";

interface FindingItemProps {
  finding: FindingRecord;
  /** owner/repo + head sha — when both are known, file:line links to GitHub. */
  repoFullName?: string | null;
  headSha?: string | null;
  onSelect: () => void;
}

/** One finding in the list: severity, title, category, file:line, confidence and the rationale. */
export function FindingItem({ finding: f, repoFullName, headSha, onSelect }: FindingItemProps) {
  const sev = SEV[f.severity];
  const LevelIcon = Icon[sev.icon];
  const href =
    repoFullName && headSha ? githubBlobUrl(repoFullName, headSha, f.file, f.start_line, f.end_line) : undefined;
  const where = findingLocation(f);

  return (
    <li style={s.item}>
      <div style={s.titleRow}>
        <LevelIcon size={13} style={{ color: sev.c, flexShrink: 0 }} aria-label={sev.label} />
        <button type="button" title={f.title} style={s.title} onClick={onSelect}>
          {f.title}
        </button>
        <CategoryTag category={f.category} />
      </div>
      <div className="mono" style={s.meta}>
        <span style={s.file}>{href ? <MonoLink href={href}>{where}</MonoLink> : where}</span>
        <span className="tnum" style={s.conf}>
          {Math.round(f.confidence * PERCENT)}% conf
        </span>
      </div>
      <div style={s.rationale}>{f.rationale}</div>
    </li>
  );
}
