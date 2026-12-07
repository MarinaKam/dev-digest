"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Badge, SectionLabel, Skeleton } from "@devdigest/ui";
import type { ReviewFocusItem } from "@devdigest/shared";
import { s } from "./styles";

interface ReviewFocusProps {
  items: ReviewFocusItem[];
  /** A generation is running: show placeholders instead of the old list. */
  loading?: boolean;
  /** Opens a file in Files changed; false = the file is not in the PR's diff. */
  onOpenFile: (file: string, line: number | null) => boolean;
}

export function ReviewFocus({ items, loading = false, onOpenFile }: ReviewFocusProps) {
  const t = useTranslations("brief");
  const [missingIndex, setMissingIndex] = useState<number | null>(null);

  const open = (item: ReviewFocusItem, index: number) =>
    setMissingIndex(onOpenFile(item.file, item.line) ? null : index);

  return (
    <section style={s.section} aria-busy={loading}>
      <SectionLabel
        icon="Target"
        right={!loading && <Badge>{t("focus.count", { count: items.length })}</Badge>}
      >
        {t("focus.title")}
      </SectionLabel>
      {loading ? (
        <div style={s.skeletons}>
          <Skeleton height={34} />
          <Skeleton height={34} />
        </div>
      ) : items.length === 0 ? (
        <p style={s.empty}>{t("focus.empty")}</p>
      ) : (
        <ul style={s.list}>
          {items.map((item, index) => (
            <li key={`${item.file}:${item.line}:${item.reason}`}>
              <button
                type="button"
                style={s.item}
                title={t("focus.open", { file: item.file, line: item.line })}
                onClick={() => open(item, index)}
              >
                <span className="mono" style={s.where}>
                  {item.file}:{item.line}
                </span>
                {` — ${item.reason}`}
              </button>
              {missingIndex === index && <div style={s.notInDiff}>{t("fileNotInDiff")}</div>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
