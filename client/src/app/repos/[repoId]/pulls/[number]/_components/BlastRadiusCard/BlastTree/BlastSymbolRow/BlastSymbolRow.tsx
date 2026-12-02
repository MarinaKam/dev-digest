"use client";

import { useTranslations } from "next-intl";
import type { ChangedSymbol, DownstreamImpact } from "@devdigest/shared";
import { Badge, Icon } from "@devdigest/ui";
import type { LinkFor } from "../types";
import { symbolLabel } from "./helpers";
import { s } from "./styles";

interface BlastSymbolRowProps {
  impact: DownstreamImpact;
  symbol: ChangedSymbol | undefined;
  open: boolean;
  onToggle: () => void;
  linkFor: LinkFor;
}

export function BlastSymbolRow({ impact, symbol, open, onToggle, linkFor }: BlastSymbolRowProps) {
  const t = useTranslations("blast");
  const label = symbolLabel(impact.symbol, symbol);

  return (
    <div>
      <button
        type="button"
        style={s.head(open)}
        aria-expanded={open}
        aria-label={t("toggleSymbol", { name: label })}
        onClick={onToggle}
      >
        <Icon.ChevronRight size={14} style={s.chevron(open)} />
        <Icon.Code size={14} style={s.codeIcon} />
        <span style={s.name}>{label}</span>
        <span style={s.count}>{t("callerCount", { count: impact.callers.length })}</span>
      </button>
      {open && (
        <div style={s.body}>
          <ul style={s.callers}>
            {impact.callers.map((c) => {
              const href = linkFor(c.file, c.line);
              const location = `${c.file}:${c.line}`;
              return (
                <li key={`${c.file}:${c.line}:${c.name}`} style={s.caller}>
                  <span style={s.arrow} aria-hidden="true">
                    <Icon.CornerDownRight size={12} />
                  </span>
                  {href ? (
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={t("callerLink", { file: c.file, line: c.line })}
                      style={s.location}
                    >
                      {location}
                    </a>
                  ) : (
                    <span style={s.locationPlain}>{location}</span>
                  )}
                  <span style={s.callerName}>{c.name}</span>
                </li>
              );
            })}
          </ul>
          {impact.endpoints_affected.length > 0 && (
            <ul style={s.chips} aria-label={t("endpoints")}>
              {impact.endpoints_affected.map((e) => (
                <li key={e}>
                  <Badge icon="Globe" mono color="var(--accent)" bg="var(--accent-bg)">
                    {e}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
          {impact.crons_affected.length > 0 && (
            <ul style={s.chips} aria-label={t("crons")}>
              {impact.crons_affected.map((c) => (
                <li key={c}>
                  <Badge icon="Clock" mono color="var(--warn)" bg="var(--warn-bg)">
                    {c}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
