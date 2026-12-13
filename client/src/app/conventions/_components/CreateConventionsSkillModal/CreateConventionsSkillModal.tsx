"use client";

import { useTranslations } from "next-intl";
import type { ConventionCandidate, Skill } from "@devdigest/shared";
import { Button, Checkbox, FormField, Icon, Modal, TextInput, Toggle } from "@devdigest/ui";
import { BodyEditor } from "@/components/skill-body-editor";
import { SkillTypeBadge } from "@/components/skill-type";
import { useCreateConventionsSkill } from "@/lib/hooks/conventions";
import { useConventionsSkillForm } from "./hooks/useConventionsSkillForm";
import { s } from "./styles";

interface CreateConventionsSkillModalProps {
  repoId: string;
  /** Short repo name used in the draft (`payments-api`). */
  repoName: string;
  /** The accepted conventions; all are checked at first. */
  conventions: ConventionCandidate[];
  onClose: () => void;
  onCreated: (skill: Skill) => void;
}

/**
 * "Create skill from conventions" (design: `CreateSkillModal`); the form state
 * is `useConventionsSkillForm`. Saves a `convention` skill with source `extracted`.
 */
export function CreateConventionsSkillModal({
  repoId,
  repoName,
  conventions,
  onClose,
  onCreated,
}: CreateConventionsSkillModalProps) {
  const t = useTranslations("conventions");
  const tSkills = useTranslations("skills");
  const create = useCreateConventionsSkill();
  const form = useConventionsSkillForm(conventions, repoName);
  const { name, description, body, nameOk, bodyOk } = form;

  const submit = () =>
    create.mutate(
      { repoId, input: form.input },
      {
        onSuccess: (skill) => {
          onCreated(skill);
          onClose();
        },
      },
    );

  return (
    <Modal
      width={760}
      title={t("modal.title")}
      subtitle={name}
      onClose={onClose}
      footer={
        <div style={s.footer}>
          <span style={s.savedAs}>
            <Icon.GitCommit size={13} />
            {t("modal.savedAs", { version: "v1" })}
          </span>
          <Button kind="ghost" onClick={onClose}>
            {t("modal.cancel")}
          </Button>
          <Button kind="primary" icon="Sparkles" onClick={submit} disabled={!form.valid || create.isPending}>
            {create.isPending ? t("modal.creating") : t("modal.submit")}
          </Button>
        </div>
      }
    >
      <div style={s.body}>
        <div style={s.merged}>
          <Icon.Wrench size={15} style={s.mergedIcon} />
          <span>{t("modal.merged", { count: form.selected.length, repo: repoName })}</span>
        </div>

        <FormField label={t("modal.include")} hint={t("modal.includeHint")}>
          <div style={s.include}>
            {conventions.map((c) => (
              <Checkbox
                key={c.id}
                checked={form.checked.has(c.id)}
                onChange={(on) => form.toggle(c.id, on)}
                label={<span style={s.includeRule}>{c.rule}</span>}
              />
            ))}
          </div>
        </FormField>

        <FormField
          label={t("modal.name")}
          required
          hint={nameOk ? undefined : <span style={s.error}>{t("modal.nameRule")}</span>}
        >
          <TextInput
            mono
            aria-label={t("modal.name")}
            value={name}
            onChange={form.setName}
            aria-invalid={!nameOk}
          />
        </FormField>
        <FormField label={t("modal.description")} required hint={t("modal.descriptionHint")}>
          <TextInput
            aria-label={t("modal.description")}
            value={description}
            onChange={form.setDescription}
          />
        </FormField>
        <div style={s.pair}>
          <div style={s.half}>
            <FormField label={t("modal.type")}>
              <div style={s.typeRow}>
                <SkillTypeBadge type="convention" label={tSkills("card.type.convention")} />
              </div>
            </FormField>
          </div>
          <div style={s.half}>
            <FormField label={t("modal.enabled")} hint={t("modal.enabledHint")}>
              <div style={s.toggleRow}>
                <Toggle on={form.enabled} onChange={form.setEnabled} size={17} />
              </div>
            </FormField>
          </div>
        </div>
        <FormField label={t("modal.body")} required hint={t("modal.bodyHint")}>
          <BodyEditor
            name={name}
            value={body}
            onChange={form.setBody}
            invalid={!bodyOk}
          />
        </FormField>
        {/* A failed save (409 name taken, 422) is reported by the global mutation error toast. */}
      </div>
    </Modal>
  );
}
