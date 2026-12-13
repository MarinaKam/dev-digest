import { useTranslations } from "next-intl";
import type { DocRow } from "@/lib/project-context";
import { ContextDocRow } from "./ContextDocRow";
import { useRowDrag } from "./hooks/useRowDrag";

export interface ContextDocRowsProps {
  /** Attached rows first, as `buildDocRows` returns them (optionally filtered). */
  rows: readonly DocRow[];
  /** The skill tab's form: Preview is an eye icon. */
  compact?: boolean;
  onToggle: (path: string) => void;
  onMove: (path: string, direction: -1 | 1) => void;
  onReorder: (fromPath: string, toPath: string) => void;
  onPreview: (path: string) => void;
}

const LIST_STYLE = { display: "flex", flexDirection: "column", gap: 6, margin: 0, padding: 0 } as const;

/** The documents of a Context tab, one row each. */
export function ContextDocRows({ rows, compact, onToggle, onMove, onReorder, onPreview }: ContextDocRowsProps) {
  const t = useTranslations("context");
  const drag = useRowDrag(onReorder);
  const attached = rows.filter((row) => row.attached);
  const first = attached[0]?.path;
  const last = attached[attached.length - 1]?.path;

  return (
    <ul aria-label={t("rows.list")} style={LIST_STYLE}>
      {rows.map((row) => (
        <ContextDocRow
          key={row.path}
          row={row}
          compact={compact}
          drag={drag}
          canMoveUp={row.path !== first}
          canMoveDown={row.path !== last}
          onToggle={onToggle}
          onMove={onMove}
          onPreview={onPreview}
        />
      ))}
    </ul>
  );
}
