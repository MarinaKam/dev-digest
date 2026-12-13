import type { ReactNode } from "react";
import { SectionLabel } from "@devdigest/ui";
import { s } from "../../styles";

interface GroupProps {
  title: string;
  children: ReactNode;
}

/** One titled row of the gallery. */
export function Group({ title, children }: GroupProps) {
  return (
    <section style={s.group}>
      <SectionLabel>{title}</SectionLabel>
      <div style={s.groupRow}>{children}</div>
    </section>
  );
}
