"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { Risk } from "@devdigest/shared";
import { kindIcon, parseRef, SEVERITY_COLOR } from "./helpers";
import { s } from "./styles";

interface RiskItemProps {
  risk: Risk;
  /** Opens a file in Files changed; false = the file is not in the PR's diff. */
  onOpenFile: (file: string, line: number | null) => boolean;
}

/** One compact risk row: severity-coloured icon, title, file refs, chevron that expands the explanation. */
export function RiskItem({ risk, onOpenFile }: RiskItemProps) {
  const t = useTranslations("brief");
  const [open, setOpen] = useState(false);
  const [missingRef, setMissingRef] = useState<string | null>(null);
  const [hover, setHover] = useState(false);
  const panelId = useId();
  const KindIcon = Icon[kindIcon(risk.kind)];
  const Chevron = open ? Icon.ChevronDown : Icon.ChevronRight;

  const openRef = (ref: string) => {
    const { path, start } = parseRef(ref);
    setMissingRef(onOpenFile(path, start) ? null : ref);
  };

  // Mouse convenience only: the chevron button stays the keyboard/AT control, so the row gets no role.
  const toggleRow = () => {
    if (window.getSelection()?.toString()) return;
    setOpen(!open);
  };

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the chevron button is the keyboard and AT control
    <li style={s.item(hover)} onClick={toggleRow} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <div style={s.head}>
        <span style={s.icon(SEVERITY_COLOR[risk.severity])} data-severity={risk.severity}>
          <KindIcon size={16} aria-hidden />
        </span>
        <div style={s.body}>
          <span style={s.title}>{risk.title}</span>
          {risk.file_refs.length > 0 && (
            <div style={s.refs}>
              {risk.file_refs.map((ref) => (
                <button key={ref} type="button" className="mono" style={s.ref} onClick={(e) => {
                    e.stopPropagation();
                    openRef(ref);
                  }}
                >
                  {ref}
                </button>
              ))}
            </div>
          )}
        </div>
        <button
          type="button"
          style={s.chevron}
          aria-label={risk.title}
          aria-expanded={open}
          aria-controls={panelId}
          onClick={(e) => {
            e.stopPropagation();
            setOpen(!open);
          }}
        >
          <Chevron size={16} aria-hidden />
        </button>
      </div>
      {open && (
        <p id={panelId} style={s.explanation}>
          {risk.explanation}
        </p>
      )}
      {missingRef && <div style={s.notInDiff}>{t("fileNotInDiff")}</div>}
    </li>
  );
}
