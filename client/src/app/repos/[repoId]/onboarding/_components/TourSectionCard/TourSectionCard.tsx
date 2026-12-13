"use client";

import { useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { useTranslations } from "next-intl";
import { s } from "./styles";

interface TourSectionCardProps {
  /** Anchor id for the table of contents. */
  id: string;
  title: string;
  children: ReactNode;
}

/** A collapsible tour section, open by default (AC-7, AC-10). */
export function TourSectionCard({ id, title, children }: TourSectionCardProps) {
  const t = useTranslations("onboardingTour");
  const [open, setOpen] = useState(true);
  const bodyId = `${id}-body`;

  // Enter and Space toggle on keydown; the default click is suppressed so one press toggles once.
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    setOpen((v) => !v);
  };
  const onKeyUp = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === " ") e.preventDefault();
  };

  return (
    <section id={id} style={s.card} aria-labelledby={`${id}-title`}>
      <h2 style={s.heading}>
        <button
          type="button"
          style={s.header}
          aria-expanded={open}
          aria-controls={bodyId}
          title={open ? t("actions.collapse") : t("actions.expand")}
          onClick={() => setOpen((v) => !v)}
          onKeyDown={onKeyDown}
          onKeyUp={onKeyUp}
        >
          <span id={`${id}-title`}>{title}</span>
          <span aria-hidden="true" style={s.chevron(open)}>
            ›
          </span>
        </button>
      </h2>
      {open && (
        <div id={bodyId} style={s.body}>
          {children}
        </div>
      )}
    </section>
  );
}
