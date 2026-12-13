import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { wordDiff } from "@/utils/word-diff";

export interface TextDiffProps {
  title: string;
  oldText: string;
  newText: string;
}

const BOX_STYLE = {
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
  fontSize: 12,
  lineHeight: 1.55,
  padding: 12,
  maxHeight: 260,
  overflow: "auto",
  border: "1px solid var(--border)",
  borderRadius: 8,
  background: "var(--bg-surface)",
} as const;
const ADDED_STYLE = { textDecoration: "underline", background: "var(--bg-elevated)" } as const;
const REMOVED_STYLE = { textDecoration: "line-through", background: "var(--bg-elevated)" } as const;

/** Word diff of two texts as text: `<ins>` with a plus and `<del>` with a minus; equal texts read "no change". */
export function TextDiff({ title, oldText, newText }: TextDiffProps) {
  const t = useTranslations("eval.compare");
  const parts = useMemo(() => wordDiff(oldText, newText), [oldText, newText]);
  const equal = oldText === newText;
  return (
    <section>
      <h4 style={{ margin: "0 0 6px", fontSize: 14, fontWeight: 700 }}>{title}</h4>
      {equal ? (
        <p style={{ margin: 0, fontSize: 13 }}>{t("noChange")}</p>
      ) : (
        <>
          <p style={{ fontSize: 12, margin: "0 0 6px", color: "var(--text-muted)" }}>{t("diffHint")}</p>
          <div className="mono" style={BOX_STYLE}>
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
