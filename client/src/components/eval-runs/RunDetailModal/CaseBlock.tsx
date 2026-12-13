import { useTranslations } from "next-intl";
import type { EvalSnapshotCase, EvalTrialResult } from "@devdigest/shared";
import { TrialBlock } from "./TrialBlock";

export interface CaseBlockProps {
  snapshot: EvalSnapshotCase;
  results: readonly EvalTrialResult[];
}

/** One case of the run: what was expected, then every trial. */
export function CaseBlock({ snapshot, results }: CaseBlockProps) {
  const t = useTranslations("eval.detail");
  const { expectation } = snapshot;
  const { start_line: start, end_line: end, file } = expectation;
  const where =
    start == null
      ? t("whereFile", { file })
      : end == null || end === start
        ? t("whereLine", { file, line: start })
        : t("where", { file, start, end });
  const expected = expectation.type === "must_find" ? t("mustFind", { where }) : t("mustNotFlag", { where });
  return (
    <section style={{ marginBottom: 16 }}>
      <h4 style={{ margin: 0 }}>{snapshot.name}</h4>
      <p style={{ margin: "2px 0" }}>{expected}</p>
      {results.length === 0 && <p>{t("noResults")}</p>}
      {results.map((result) => (
        <TrialBlock key={result.trial} result={result} />
      ))}
    </section>
  );
}
