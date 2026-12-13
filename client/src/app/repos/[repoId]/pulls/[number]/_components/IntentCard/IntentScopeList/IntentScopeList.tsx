"use client";

import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import { s } from "../styles";

interface IntentScopeListProps {
  kind: "in" | "out";
  items: string[];
}

export function IntentScopeList({ kind, items }: IntentScopeListProps) {
  const t = useTranslations("prReview");
  const isIn = kind === "in";
  const HeadIcon = isIn ? Icon.Check : Icon.X;
  return (
    <div>
      <div style={s.colHead}>
        <HeadIcon size={13} style={{ color: isIn ? "var(--ok)" : "var(--text-muted)" }} />
        {t(isIn ? "intent.inScope" : "intent.outOfScope")}
      </div>
      {items.length === 0 ? (
        <div style={{ ...s.item, color: "var(--text-muted)" }}>{t("intent.none")}</div>
      ) : (
        <ul style={s.list}>
          {items.map((item) => (
            <li key={item} style={s.item}>
              <span style={{ color: isIn ? "var(--ok)" : "var(--text-muted)" }}>·</span>
              <span style={{ color: isIn ? "var(--text-secondary)" : "var(--text-muted)" }}>
                {item}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
