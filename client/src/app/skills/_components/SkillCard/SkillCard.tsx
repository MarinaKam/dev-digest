"use client";

import { useTranslations } from "next-intl";
import { Icon, Toggle } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { SkillTypeBadge } from "@/components/skill-type";
import { useUpdateSkill } from "@/lib/hooks/skills";
import { typeColor } from "../helpers";
import { useConfirmDeleteSkill } from "./hooks/useConfirmDeleteSkill";
import { s } from "./styles";

interface SkillCardProps {
  skill: Skill;
  active?: boolean;
  onSelect: (id: string) => void;
  /** Called after the skill was deleted from its card. */
  onDeleted: (id: string) => void;
}

/** One skill in the list: type icon, name, enabled toggle, delete, description, type, source, version, agents. */
export function SkillCard({ skill, active, onSelect, onDeleted }: SkillCardProps) {
  const t = useTranslations("skills");
  const update = useUpdateSkill();
  const { confirmDelete, pending } = useConfirmDeleteSkill(skill, onDeleted);
  const deleteLabel = t("card.deleteLabel", { name: skill.name });

  return (
    <div style={s.card(!!active, skill.enabled)}>
      {/* The toggle sits beside this button, not inside it: a click on the
          toggle can never select the card. */}
      <button
        type="button"
        aria-label={skill.name}
        aria-current={active ? "true" : undefined}
        onClick={() => onSelect(skill.id)}
        style={s.selectButton}
      />
      <div style={s.content}>
        <div style={s.headerRow}>
          <div style={s.iconBox(typeColor(skill.type))}>
            <Icon.Sparkles size={15} />
          </div>
          <span className="mono" style={s.name}>
            {skill.name}
          </span>
          {/* The UI kit's Toggle takes no aria-label: the label names the switch. */}
          {/* biome-ignore lint/a11y/noLabelWithoutControl: Toggle renders a role="switch" button, a labelable element */}
          <label style={s.toggle}>
            <span style={s.visuallyHidden}>{t("card.enabledLabel", { name: skill.name })}</span>
            <Toggle
              on={skill.enabled}
              onChange={(enabled) => update.mutate({ id: skill.id, patch: { enabled } })}
              size={14}
            />
          </label>
          <button
            type="button"
            onClick={confirmDelete}
            disabled={pending}
            title={deleteLabel}
            aria-label={deleteLabel}
            style={s.deleteButton(pending)}
          >
            <Icon.Trash size={14} />
          </button>
        </div>
        <div style={s.description}>{skill.description}</div>
        <div style={s.metaRow}>
          <SkillTypeBadge type={skill.type} label={t(`card.type.${skill.type}`)} />
          <span style={s.metaText}>{t(`card.source.${skill.source}`)}</span>
          <span className="mono" style={s.metaText}>
            {t("card.version", { version: skill.version })}
          </span>
          <span className="tnum" style={s.metaText}>
            {t("card.agents", { count: skill.used_by.length })}
          </span>
        </div>
      </div>
    </div>
  );
}
