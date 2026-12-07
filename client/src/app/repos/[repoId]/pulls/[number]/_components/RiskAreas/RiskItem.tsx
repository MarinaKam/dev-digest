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

/** One risk: severity-coloured icon, title that expands the explanation, file refs. */
export function RiskItem({ risk, onOpenFile }: RiskItemProps) {
  const t = useTranslations("brief");
  const [open, setOpen] = useState(false);
  const [missingRef, setMissingRef] = useState<string | null>(null);
  const panelId = useId();
  const KindIcon = Icon[kindIcon(risk.kind)];
  const Chevron = open ? Icon.ChevronDown : Icon.ChevronRight;

  const openRef = (ref: string) => {
    const { path, start } = parseRef(ref);
    setMissingRef(onOpenFile(path, start) ? null : ref);
  };

  return (
    <li style={s.item}>
      <div style={s.head}>
        <span style={s.icon(SEVERITY_COLOR[risk.severity])} data-severity={risk.severity}>
          <KindIcon size={16} aria-hidden />
        </span>
        <button type="button" style={s.toggle} aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}>
          <Chevron size={14} aria-hidden />
          {risk.title}
        </button>
      </div>
      {open && (
        <p id={panelId} style={s.explanation}>
          {risk.explanation}
        </p>
      )}
      {risk.file_refs.length > 0 && (
        <div style={s.refs}>
          {risk.file_refs.map((ref) => (
            <button key={ref} type="button" className="mono" style={s.ref} onClick={() => openRef(ref)}>
              {ref}
            </button>
          ))}
        </div>
      )}
      {missingRef && <div style={s.notInDiff}>{t("fileNotInDiff")}</div>}
    </li>
  );
}
