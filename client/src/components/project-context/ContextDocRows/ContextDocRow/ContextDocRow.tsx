import type { DragEvent } from "react";
import { useTranslations } from "next-intl";
import { Button, Icon, IconBtn } from "@devdigest/ui";
import { formatCompactTokens, type DocRow } from "@/lib/project-context";
import { KindBadge } from "../../KindBadge";
import type { RowDrag } from "../hooks/useRowDrag";
import { s } from "./styles";

export interface ContextDocRowProps {
  row: DocRow;
  compact?: boolean;
  drag: RowDrag;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onToggle: (path: string) => void;
  onMove: (path: string, direction: -1 | 1) => void;
  onPreview: (path: string) => void;
}

/** One document: drag handle, checkbox named by its path, name, folder, kind, tokens and actions. */
export function ContextDocRow({
  row,
  compact,
  drag,
  canMoveUp,
  canMoveDown,
  onToggle,
  onMove,
  onPreview,
}: ContextDocRowProps) {
  const t = useTranslations("context");
  const { path, attached, missing } = row;
  const dropTarget = attached && drag.from != null && drag.over === path && drag.from !== path;

  const onDragStart = (e: DragEvent) => {
    // Firefox starts a drag only when it carries data.
    e.dataTransfer.setData("text/plain", path);
    e.dataTransfer.effectAllowed = "move";
    drag.start(path);
  };
  const dragging = attached && drag.from != null;

  return (
    <li
      data-testid={`context-row-${path}`}
      draggable={attached}
      onDragStart={attached ? onDragStart : undefined}
      onDragOver={
        dragging
          ? (e) => {
              e.preventDefault();
              drag.hover(path);
            }
          : undefined
      }
      onDrop={
        dragging
          ? (e) => {
              e.preventDefault();
              drag.drop(path);
            }
          : undefined
      }
      onDragEnd={drag.end}
      style={s.row(attached, dropTarget)}
    >
      <span style={s.handle(attached)} aria-hidden="true" title={t("rows.dragHandle")}>
        <Icon.Menu size={14} />
      </span>
      <input
        type="checkbox"
        aria-label={path}
        checked={attached}
        onChange={() => onToggle(path)}
        style={s.checkbox}
      />
      <span style={s.text}>
        <span className="mono" style={s.name}>
          {row.name}
        </span>
        {row.folder && (
          <span className="mono" style={s.folder}>
            {row.folder}
          </span>
        )}
      </span>
      {missing ? (
        <span style={s.missing}>{t("rows.notFound")}</span>
      ) : (
        <>
          {row.kind && <KindBadge kind={row.kind} />}
          <span style={s.tokens}>{t("rows.tokens", { tokens: formatCompactTokens(row.tokens) })}</span>
        </>
      )}
      <span style={s.actions}>
        {attached && canMoveUp && (
          <IconBtn icon="ArrowUp" label={t("rows.moveUp", { path })} size={26} onClick={() => onMove(path, -1)} />
        )}
        {attached && canMoveDown && (
          <IconBtn icon="ArrowDown" label={t("rows.moveDown", { path })} size={26} onClick={() => onMove(path, 1)} />
        )}
        {!missing &&
          (compact ? (
            <IconBtn icon="Eye" label={t("rows.previewLabel", { path })} size={26} onClick={() => onPreview(path)} />
          ) : (
            <Button size="sm" kind="ghost" aria-label={t("rows.previewLabel", { path })} onClick={() => onPreview(path)}>
              {t("rows.preview")}
            </Button>
          ))}
      </span>
    </li>
  );
}
