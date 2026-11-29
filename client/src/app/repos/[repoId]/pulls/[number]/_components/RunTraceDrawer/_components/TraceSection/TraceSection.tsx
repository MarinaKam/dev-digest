/* TraceSection — collapsible titled section used throughout the trace tab. */
"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import { Icon } from "@devdigest/ui";
import { s } from "../../styles";

interface TraceSectionProps {
  icon: "Settings" | "Gauge" | "FileText" | "Wrench" | "Code" | "AlertOctagon";
  title: string;
  right?: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
}

export function TraceSection({ icon, title, right, children, defaultOpen = true }: TraceSectionProps) {
  const [open, setOpen] = useState(defaultOpen);
  const I = Icon[icon];
  return (
    <div style={s.section}>
      <div onClick={() => setOpen((o) => !o)} style={s.sectionHead}>
        <I size={15} style={s.sectionIcon} />
        <span style={s.sectionTitle}>{title}</span>
        {right}
        <Icon.ChevronDown size={15} style={s.chevron(open)} />
      </div>
      {open && <div style={s.sectionBody}>{children}</div>}
    </div>
  );
}
