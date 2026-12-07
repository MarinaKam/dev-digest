"use client";

import { useTranslations } from "next-intl";
import type { OnboardingTourSection } from "@devdigest/shared";
import { MarkdownBody } from "@/components/markdown-body";
import { MermaidDiagram } from "@/components/mermaid-diagram";
import { s } from "./styles";

interface ArchitectureSectionProps {
  section: OnboardingTourSection;
}

/** Narrative and diagram when the model wrote them, the stack facts always (AC-17, AC-21, AC-22). */
export function ArchitectureSection({ section }: ArchitectureSectionProps) {
  const t = useTranslations("onboardingTour");
  const { body, diagram } = section;
  // A fact with no value says nothing: tours stored before the server dropped them still carry them (AC-22).
  const facts = section.facts.filter((fact) => fact.value.trim().length > 0);
  const hasBody = body.trim().length > 0;

  return (
    <div style={s.stack}>
      {hasBody && <MarkdownBody>{body}</MarkdownBody>}
      {/* MermaidDiagram renders nothing for an invalid diagram; the narrative above stays. */}
      {diagram && diagram.trim().length > 0 && <MermaidDiagram chart={diagram} />}
      {facts.length > 0 && (
        <dl style={s.facts}>
          {facts.map((fact) => (
            <div key={fact.label} style={s.factRow}>
              <dt style={s.label}>{t.has(`facts.${fact.label}`) ? t(`facts.${fact.label}`) : fact.label}</dt>
              <dd style={s.value}>{fact.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {facts.length === 0 && !hasBody && <p style={s.missing}>{t("missing.facts")}</p>}
    </div>
  );
}
