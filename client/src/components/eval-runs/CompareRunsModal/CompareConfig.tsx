import { useMemo } from "react";
import { useTranslations } from "next-intl";
import type { EvalRunDetail } from "@devdigest/shared";
import { skillChanges } from "@/lib/eval-metrics";
import { TextDiff } from "./TextDiff";

export interface CompareConfigProps {
  older: EvalRunDetail;
  newer: EvalRunDetail;
}

const CELL_STYLE = { padding: "6px 10px", textAlign: "left", borderBottom: "1px solid var(--border)" } as const;
const TITLE_STYLE = { margin: "0 0 8px", fontSize: 16, fontWeight: 700 } as const;
const TEXT_STYLE = { margin: "0 0 6px", fontSize: 13 } as const;

/** Model, strategy, trials, versions, skills added, removed and changed, and the prompt and skill text diffs (AC-43). */
export function CompareConfig({ older, newer }: CompareConfigProps) {
  const t = useTranslations("eval.compare");
  const rows = [
    ["model", older.model, newer.model],
    ["strategy", older.config.strategy, newer.config.strategy],
    ["trials", String(older.trials), String(newer.trials)],
    ["datasetVersion", t("version", { version: older.dataset_version }), t("version", { version: newer.dataset_version })],
    ["promptVersion", t("version", { version: older.agent_version }), t("version", { version: newer.agent_version })],
  ] as const;
  const skills = useMemo(() => skillChanges(older.config.skills, newer.config.skills), [older, newer]);
  const none = skills.added.length + skills.removed.length + skills.changed.length === 0;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <section>
      <h3 style={TITLE_STYLE}>{t("configTitle")}</h3>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <tbody>
          {rows.map(([key, from, to]) => (
            <tr key={key}>
              <th scope="row" style={CELL_STYLE}>{t(`config.${key}`)}</th>
              <td style={CELL_STYLE}>{from}</td>
              <td style={CELL_STYLE}>{to}</td>
              <td style={CELL_STYLE}>{from === to ? t("same") : t("changed")}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </section>
      <section>
      <h3 style={TITLE_STYLE}>{t("skillsTitle")}</h3>
      {none && <p style={TEXT_STYLE}>{t("skillsNone")}</p>}
      {skills.added.length > 0 && (
        <p style={TEXT_STYLE}>{t("added")}: {skills.added.map((s) => s.name).join(", ")}</p>
      )}
      {skills.removed.length > 0 && (
        <p style={TEXT_STYLE}>{t("removed")}: {skills.removed.map((s) => s.name).join(", ")}</p>
      )}
      {skills.changed.length > 0 && (
        <div>
          <p style={TEXT_STYLE}>{t("changedSkills")}:</p>
          <ul style={{ margin: 0, fontSize: 13 }}>
            {skills.changed.map(({ name, from, to }) => (
              <li key={name}>
                {from.version === to.version
                  ? t("skillTextOnly", { name, version: to.version })
                  : t("skillChange", { name, from: from.version, to: to.version })}
              </li>
            ))}
          </ul>
        </div>
      )}
      </section>
      <TextDiff title={t("promptTitle")} oldText={older.config.system_prompt} newText={newer.config.system_prompt} />
      {skills.changed.map(({ name, from, to }) => (
        <TextDiff key={name} title={t("skillTextTitle", { name })} oldText={from.body} newText={to.body} />
      ))}
    </div>
  );
}
