import { useTranslations } from "next-intl";
import { Badge, Card, SectionLabel } from "@devdigest/ui";
import { styles as s } from "../../styles";

interface ConfigureStepProps {
  reopened: boolean;
  postAs: "github_review" | "pr_comment" | "none";
  onChange: (next: { reopened?: boolean; postAs?: ConfigureStepProps["postAs"] }) => void;
}
const MODES = ["github_review", "pr_comment", "none"] as const;
export function ConfigureStep({ reopened, postAs, onChange }: ConfigureStepProps) {
  const t = useTranslations("ci.wizard");
  return <div style={s.stack}>
    <fieldset style={s.fieldset}>
      <legend style={s.legend}>{t("triggers")}</legend>
      <Card style={s.stack}>
        {["opened", "synchronize"].map((trigger) => <label key={trigger} style={s.row}>
          <input type="checkbox" checked disabled /> {t(`triggerLabels.${trigger}`)}
        </label>)}
        <label style={s.row}><input type="checkbox" checked={reopened} onChange={(event) => onChange({ reopened: event.target.checked })} /> {t("reopened")}</label>
        <p style={s.muted}>{t("requiredTriggers")}</p>
      </Card>
    </fieldset>
    <fieldset style={s.fieldset}>
      <legend style={s.legend}>{t("postAs")}</legend>
      {MODES.map((mode) => <label key={mode} style={s.row}>
        <input type="radio" name="ci-post-as" value={mode} checked={postAs === mode} onChange={() => onChange({ postAs: mode })} />
        {t(`modes.${mode}`)}
        {mode === "github_review" && <Badge color="var(--ok)">{t("recommended")}</Badge>}
      </label>)}
    </fieldset>
    <p style={s.muted}>{t("reviewHint")}</p>
    <div style={s.notice}>{t("blockingHint")}</div>
    <div>
      <SectionLabel>{t("secrets")}</SectionLabel>
      <Card style={s.stack}>
        <div style={{ ...s.row, justifyContent: "space-between" }}><code>{t("openrouterKey")}</code><Badge color="var(--warn)">{t("verifySecret")}</Badge></div>
        <div style={{ ...s.row, justifyContent: "space-between" }}><code>{t("githubToken")}</code><Badge color="var(--ok)">{t("autoProvided")}</Badge></div>
        <p style={s.muted}>{t("secretHint")}</p>
      </Card>
    </div>
    <p style={s.muted}>{t("resetHint")}</p>
  </div>;
}
