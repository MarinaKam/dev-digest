"use client";

import { useTranslations } from "next-intl";
import type { OnboardingFirstTask } from "@devdigest/shared";
import { s } from "./styles";

interface FirstTasksSectionProps {
  tasks: readonly OnboardingFirstTask[];
  /** True when the tour is a skeleton: tasks need the model (AC-21). */
  skeleton: boolean;
}

/** Up to three suggested first tasks (AC-21, AC-22, EC-12). */
export function FirstTasksSection({ tasks, skeleton }: FirstTasksSectionProps) {
  const t = useTranslations("onboardingTour");
  if (skeleton) return <p style={s.muted}>{t("skeleton.tasksUnavailable")}</p>;
  if (tasks.length === 0) return <p style={s.muted}>{t("missing.tasks")}</p>;

  return (
    <ul style={s.list}>
      {tasks.map((task) => (
        <li key={`${task.title}|${task.scope}`} style={s.item}>
          <span style={s.title}>{task.title}</span>
          <span style={s.meta}>
            {task.scope} · {t(`complexity.${task.complexity}`)}
          </span>
        </li>
      ))}
    </ul>
  );
}
