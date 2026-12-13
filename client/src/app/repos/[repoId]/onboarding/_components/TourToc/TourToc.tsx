"use client";

import { useTranslations } from "next-intl";
import type { OnboardingSectionKind } from "@devdigest/shared";
import { sectionAnchorId } from "./helpers";
import { s } from "./styles";

interface TourTocProps {
  /** The sections of the tour, in page order. */
  kinds: readonly OnboardingSectionKind[];
}

/** "On this page": one entry per section; a click scrolls to its card (AC-10). */
export function TourToc({ kinds }: TourTocProps) {
  const t = useTranslations("onboardingTour");

  const scrollTo = (kind: OnboardingSectionKind) => {
    document.getElementById(sectionAnchorId(kind))?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <nav aria-label={t("toc.label")} style={s.toc}>
      <p style={s.label}>{t("toc.label")}</p>
      <ul style={s.list}>
        {kinds.map((kind) => (
          <li key={kind}>
            <button type="button" style={s.item} onClick={() => scrollTo(kind)}>
              {t(`sections.${kind}`)}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
