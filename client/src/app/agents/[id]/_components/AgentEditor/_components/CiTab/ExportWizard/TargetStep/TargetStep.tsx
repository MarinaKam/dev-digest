import { useTranslations } from "next-intl";
import { Badge, Card, Icon, TextInput } from "@devdigest/ui";
import { styles as s } from "../../styles";

interface TargetStepProps { repo: string; onChange: (repo: string) => void }
const ALTERNATIVES = ["circle", "jenkins", "cli"] as const;
export function TargetStep({ repo, onChange }: TargetStepProps) {
  const t = useTranslations("ci.wizard");
  return <div style={s.stack}>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
      <Card style={{ ...s.card, borderColor: "var(--accent)", background: "var(--bg-hover)" }}>
        <div style={s.row}><Icon.Workflow size={16} /><strong>{t("github")}</strong><Badge color="var(--ok)">{t("recommended")}</Badge></div>
        <p style={s.muted}>{t("githubDescription")}</p>
      </Card>
      {ALTERNATIVES.map((target) => <Card key={target} style={{ ...s.card, opacity: 0.55 }}>
        <strong>{t(`targets.${target}`)}</strong><p style={s.muted}>{t("comingSoon")}</p>
      </Card>)}
    </div>
    <label htmlFor="ci-target-repo" style={{ fontSize: 13, fontWeight: 600 }}>{t("repo")} <span style={{ color: "var(--crit)" }}>*</span></label>
    <TextInput id="ci-target-repo" value={repo} placeholder={t("repoPlaceholder")} onChange={onChange} mono required aria-describedby="ci-repo-hint" />
    <p id="ci-repo-hint" style={s.muted}>{t("repoHint")}</p>
    <p style={s.muted}>{t("savedConfig")}</p>
  </div>;
}
