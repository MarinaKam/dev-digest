/* DocListPane — the left pane of Project Context: heading, globs, Refresh,
   path filter, the documents and the footer with totals (AC-6). */
"use client";

import { useNow, useTranslations } from "next-intl";
import { Icon, TextInput } from "@devdigest/ui";
import type { ContextDoc, ProjectContextList } from "@devdigest/shared";
import { KindBadge } from "@/components/project-context";
import { formatAgeShort, formatCompactTokens } from "@/lib/project-context";
import { DocListToolbar } from "./_components/DocListToolbar";
import { s } from "./styles";

const AGE_UPDATE_MS = 30_000;

export interface DocListPaneProps {
  repoId: string;
  list: ProjectContextList;
  /** The documents that pass the filter. */
  visibleDocs: ContextDoc[];
  selectedPath: string | null;
  onSelect: (path: string) => void;
  query: string;
  onQuery: (query: string) => void;
  /** When the client last loaded the list (ms since the epoch). */
  loadedAt: number;
  refreshing: boolean;
  onRefresh: () => void;
}

export function DocListPane({
  repoId,
  list,
  visibleDocs,
  selectedPath,
  onSelect,
  query,
  onQuery,
  loadedAt,
  refreshing,
  onRefresh,
}: DocListPaneProps) {
  const t = useTranslations("context");
  const now = useNow({ updateInterval: AGE_UPDATE_MS });
  const age = formatAgeShort(Math.max(0, now.getTime() - loadedAt));
  const count = list.docs.length;

  return (
    <section style={s.pane} aria-label={t("page.heading")}>
      <div style={s.head}>
        <div style={s.headRow}>
          <h2 style={s.heading}>{t("page.heading")}</h2>
          <DocListToolbar
            repoId={repoId}
            selectedPath={selectedPath}
            cloneMissing={list.state === "clone_missing"}
            refreshing={refreshing}
            onRefresh={onRefresh}
          />
        </div>
        <div className="mono" style={s.globs}>
          {t("page.globs", { globs: list.globs.join(", ") })}
        </div>
        {count > 0 && (
          <TextInput
            value={query}
            onChange={onQuery}
            placeholder={t("page.filterPlaceholder")}
            aria-label={t("page.filterLabel")}
          />
        )}
        {list.limited && <div style={s.limited}>{t("page.limited", { count })}</div>}
      </div>

      {count > 0 && visibleDocs.length === 0 && <div style={s.noMatch}>{t("page.noMatch")}</div>}
      <ul style={s.list} aria-label={t("page.documents", { count })}>
        {visibleDocs.map((doc) => (
          <li key={doc.path}>
            <button
              type="button"
              style={s.row(doc.path === selectedPath)}
              aria-current={doc.path === selectedPath ? "true" : undefined}
              onClick={() => onSelect(doc.path)}
            >
              <span style={s.rowTop}>
                <Icon.FileText size={14} />
                <span className="mono" style={s.rowPath}>
                  {doc.path}
                </span>
              </span>
              <span style={s.rowMeta}>
                <KindBadge kind={doc.kind} />
                <span style={s.rowTokens}>{t("page.tokens", { tokens: formatCompactTokens(doc.tokens) })}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>

      {count > 0 && (
        <div style={s.footer}>
          <span style={s.dot} aria-hidden="true">
            ●
          </span>
          <span>
            {t("page.footer", { count, tokens: formatCompactTokens(list.total_tokens), age })}
          </span>
        </div>
      )}
    </section>
  );
}
