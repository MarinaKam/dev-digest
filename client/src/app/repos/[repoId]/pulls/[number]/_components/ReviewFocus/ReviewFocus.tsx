"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon, Skeleton } from "@devdigest/ui";
import type { ReviewFocusItem } from "@devdigest/shared";
import { s } from "./styles";

interface ReviewFocusProps {
  items: ReviewFocusItem[];
  /** A generation is running: show placeholders instead of the old list. */
  loading?: boolean;
  /** Opens a file in Files changed; false = the file is not in the PR's diff. */
  onOpenFile: (file: string, line: number | null, severity?: undefined, end?: undefined) => boolean;
}

export function ReviewFocus({ items, loading = false, onOpenFile }: ReviewFocusProps) {
  const t = useTranslations("brief");
  const [missingIndex, setMissingIndex] = useState<number | null>(null);

  const open = (item: ReviewFocusItem, index: number) =>
    setMissingIndex(onOpenFile(item.file, item.line) ? null : index);

  return (
    <section style={s.section} aria-busy={loading}>
      <div style={s.header}>
        <Icon.ListChecks size={14} style={s.headerIcon} aria-hidden />
        <span style={s.title}>{t("focus.title")}</span>
        {!loading && (
          <span role="img" aria-label={t("focus.count", { count: items.length })}>
            <Badge color="var(--accent-text)" bg="var(--accent-bg)">
              {items.length}
            </Badge>
          </span>
        )}
      </div>
      {loading ? (
        <div style={s.skeletons}>
          <Skeleton height={20} />
          <Skeleton height={20} />
        </div>
      ) : items.length === 0 ? (
        <p style={s.empty}>{t("focus.empty")}</p>
      ) : (
        <ul style={s.list}>
          {items.map((item, index) => (
            <li key={`${item.file}:${item.line}:${item.reason}`} style={s.item}>
              <button
                type="button"
                className="mono"
                style={s.where}
                title={t("focus.open", { file: item.file, line: item.line })}
                onClick={() => open(item, index)}
              >
                {item.file}:{item.line}
              </button>
              {` — ${item.reason}`}
              {missingIndex === index && <div style={s.notInDiff}>{t("fileNotInDiff")}</div>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
