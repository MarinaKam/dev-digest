import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { wordDiff } from "@/utils/word-diff";

export interface TextDiffProps {
  title: string;
  oldText: string;
  newText: string;
}

const BOX_STYLE = { whiteSpace: "pre-wrap", fontSize: 12, padding: 8, border: "1px solid var(--border)", borderRadius: 6 } as const;
const ADDED_STYLE = { textDecoration: "underline", background: "var(--bg-elevated)" } as const;
const REMOVED_STYLE = { textDecoration: "line-through", background: "var(--bg-elevated)" } as const;

/** Word diff of two texts as text: `<ins>` with a plus and `<del>` with a minus; equal texts read "no change". */
export function TextDiff({ title, oldText, newText }: TextDiffProps) {
  const t = useTranslations("eval.compare");
  const parts = useMemo(() => wordDiff(oldText, newText), [oldText, newText]);
  const equal = oldText === newText;
  return (
    <section>
      <h4 style={{ margin: "8px 0 4px" }}>{title}</h4>
      {equal ? (
        <p>{t("noChange")}</p>
      ) : (
        <>
          <p style={{ fontSize: 12, margin: "0 0 4px" }}>{t("diffHint")}</p>
          <div style={BOX_STYLE}>
            {parts.map((part, index) => {
              const key = `${index}-${part.kind}`;
              if (part.kind === "added") {
                return (
                  <ins key={key} style={ADDED_STYLE}>
                    <span aria-hidden="true">{t("addedSign")}</span>
                    {part.text}
                  </ins>
                );
              }
              if (part.kind === "removed") {
                return (
                  <del key={key} style={REMOVED_STYLE}>
                    <span aria-hidden="true">{t("removedSign")}</span>
                    {part.text}
                  </del>
                );
              }
              return <span key={key}>{part.text}</span>;
            })}
          </div>
        </>
      )}
    </section>
  );
}
