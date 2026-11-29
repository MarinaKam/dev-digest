"use client";

import { useRef } from "react";
import type { UIEvent } from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon } from "@devdigest/ui";
import { countLines, estimateTokens } from "./helpers";
import { s } from "./styles";

interface BodyEditorProps {
  /** Skill name, shown as the file name in the header. */
  name: string;
  value: string;
  onChange: (value: string) => void;
  /** The body differs from the saved one. */
  unsaved?: boolean;
  /** The body breaks a rule: the frame turns red. */
  invalid?: boolean;
}

/**
 * Monospace Markdown editor for a skill body, with a line-number gutter and a
 * token estimate. Used by the Skills page and the Conventions page.
 */
export function BodyEditor({ name, value, onChange, unsaved, invalid }: BodyEditorProps) {
  const t = useTranslations("skills");
  const gutterRef = useRef<HTMLDivElement>(null);
  const lines = Array.from({ length: countLines(value) }, (_, i) => i + 1).join("\n");

  const syncScroll = (e: UIEvent<HTMLTextAreaElement>) => {
    if (gutterRef.current) gutterRef.current.scrollTop = e.currentTarget.scrollTop;
  };

  return (
    <div style={s.frame(!!invalid)}>
      <div style={s.header}>
        <Icon.FileText size={14} style={s.fileIcon} />
        <span className="mono" style={s.filename}>
          {name || "skill"}.md
        </span>
        {unsaved && <Badge color="var(--text-muted)">{t("fields.unsaved")}</Badge>}
        <span className="mono tnum" style={s.tokens}>
          {t("fields.tokens", { count: estimateTokens(value) })}
        </span>
      </div>
      <div style={s.area}>
        <div ref={gutterRef} className="mono tnum" aria-hidden="true" style={s.gutter}>
          {lines}
        </div>
        <textarea
          className="mono"
          aria-label={t("fields.bodyLabel")}
          value={value}
          placeholder={t("fields.bodyPlaceholder")}
          spellCheck={false}
          wrap="off"
          onChange={(e) => onChange(e.target.value)}
          onScroll={syncScroll}
          style={s.textarea}
        />
      </div>
    </div>
  );
}
