import type { DragEvent, KeyboardEvent } from "react";
import { useTranslations } from "next-intl";
import { Icon, Toggle } from "@devdigest/ui";
import { SkillTypeBadge } from "@/components/skill-type";
import type { SkillRow } from "../../helpers";
import type { RowDrag } from "../../hooks/useRowDrag";
import { s } from "./styles";

export interface SkillLinkRowProps {
  row: SkillRow;
  /** Position among the linked rows; -1 for an unlinked skill. */
  index: number;
  busy: boolean;
  drag: RowDrag;
  onToggle: (on: boolean) => void;
  onMove: (from: number, to: number) => void;
}

/** One skill: a switch to link it and, when linked, a drag handle and Alt+Arrow reordering. */
export function SkillLinkRow({ row, index, busy, drag, onToggle, onMove }: SkillLinkRowProps) {
  const t = useTranslations("agents");
  const tSkills = useTranslations("skills");
  const { skill, linked } = row;
  const off = linked && !skill.enabled;
  const dropTarget = linked && drag.from != null;

  const onDragStart = (e: DragEvent) => {
    // Firefox starts a drag only when it carries data.
    e.dataTransfer.setData("text/plain", skill.id);
    e.dataTransfer.effectAllowed = "move";
    drag.start(index);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (!e.altKey || e.target !== e.currentTarget) return;
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      onMove(index, index + (e.key === "ArrowUp" ? -1 : 1));
    }
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a linked row is a drag source and drop target, and handles Alt+Arrow itself.
    <div
      data-testid={`skill-row-${skill.name}`}
      tabIndex={linked ? 0 : undefined}
      draggable={linked}
      onDragStart={linked ? onDragStart : undefined}
      onDragOver={
        dropTarget
          ? (e) => {
              e.preventDefault();
              drag.hover(index);
            }
          : undefined
      }
      onDrop={
        dropTarget
          ? (e) => {
              e.preventDefault();
              drag.drop(index);
            }
          : undefined
      }
      onDragEnd={drag.end}
      onKeyDown={linked ? onKeyDown : undefined}
      style={s.row(linked, off, drag.over === index && drag.from !== index)}
    >
      <span style={s.handle(linked)} aria-hidden={!linked}>
        <Icon.Menu size={14} />
      </span>
      {/* A switch per skill, as in the design and the homework screenshot. */}
      <Toggle
        on={linked}
        onChange={onToggle}
        disabled={busy}
        aria-label={t("skills.toggleSkill", { name: skill.name })}
        size={14}
      />
      <span className="mono" style={s.name}>
        {skill.name}
      </span>
      {off && <span style={s.off}>{t("skills.offGlobally")}</span>}
      <SkillTypeBadge type={skill.type} label={tSkills(`card.type.${skill.type}`)} />
    </div>
  );
}
