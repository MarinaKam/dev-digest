"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { PrHistoryItem } from "@devdigest/shared";
import { Avatar, Badge, Icon } from "@devdigest/ui";
import { s } from "./styles";
import { useTimeAgo } from "./useTimeAgo";

interface PriorPrsAccordionProps {
  history: PrHistoryItem[];
}

export function PriorPrsAccordion({ history }: PriorPrsAccordionProps) {
  const t = useTranslations("blast");
  const timeAgo = useTimeAgo();
  const [open, setOpen] = useState(false);

  return (
    <div style={s.wrap}>
      <div style={s.box}>
        <button type="button" style={s.head(open)} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <Icon.History size={14} style={s.muted} />
          <span style={s.title}>{t("history.title")}</span>
          <Badge>{history.length}</Badge>
          <Icon.ChevronDown size={14} style={s.chevron(open)} />
        </button>
        {open && (
          <div style={s.body}>
            {history.length === 0 && <p style={s.empty}>{t("history.empty")}</p>}
            {history.length > 0 && (
              <ul style={s.list}>
                {history.map((pr, i) => {
                  const when = timeAgo(pr.merged_at);
                  return (
                    <li key={pr.pr_number} style={s.row}>
                      <div style={s.rail} aria-hidden="true">
                        <span style={s.dot} />
                        {i < history.length - 1 && <span style={s.line} />}
                      </div>
                      <div style={s.content}>
                        <div style={s.first}>
                          <span style={s.number}>#{pr.pr_number}</span>
                          <span style={s.prTitle}>{pr.title}</span>
                        </div>
                        <div style={s.meta}>
                          <Avatar name={pr.author} size={15} />
                          <span>{pr.author}</span>
                          {when && <span aria-hidden="true">·</span>}
                          {when && <span>{when}</span>}
                        </div>
                        {pr.files_overlap.length > 0 && (
                          <p style={s.overlap}>{t("history.overlapFiles", { files: pr.files_overlap.join(", ") })}</p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
