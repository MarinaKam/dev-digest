"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import { IntentScopeList } from "../IntentScopeList";
import { useScopeOpen } from "../hooks/useScopeOpen";
import { s } from "../styles";

interface IntentScopeProps {
  prId: string;
  inScope: string[];
  outOfScope: string[];
}

/** In/out of scope lists behind one toggle; no toggle when both are empty. */
export function IntentScope({ prId, inScope, outOfScope }: IntentScopeProps) {
  const t = useTranslations("prReview");
  const [open, toggle] = useScopeOpen(prId);
  const panelId = useId();
  if (inScope.length === 0 && outOfScope.length === 0) return null;
  const Chevron = open ? Icon.ChevronDown : Icon.ChevronRight;
  return (
    <div>
      <button type="button" style={s.scopeToggle} aria-expanded={open} aria-controls={panelId} onClick={toggle}>
        <Chevron size={14} aria-hidden />
        {t("intent.scope", { inCount: inScope.length, outCount: outOfScope.length })}
      </button>
      {open && (
        <div id={panelId} style={s.grid}>
          <IntentScopeList kind="in" items={inScope} />
          <IntentScopeList kind="out" items={outOfScope} />
        </div>
      )}
    </div>
  );
}
