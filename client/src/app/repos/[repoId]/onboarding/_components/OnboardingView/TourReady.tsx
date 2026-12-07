"use client";

import { useTranslations } from "next-intl";
import type { OnboardingTour, OnboardingTourSection } from "@devdigest/shared";
import { ArchitectureSection } from "../ArchitectureSection";
import { FileListSection } from "../FileListSection";
import { FirstTasksSection } from "../FirstTasksSection";
import { RunStepsSection } from "../RunStepsSection";
import { TourBanners } from "../TourBanners";
import { TourHeader } from "../TourHeader";
import { TourSectionCard } from "../TourSectionCard";
import { TourToc, sectionAnchorId } from "../TourToc";
import { s } from "./styles";

interface TourReadyProps {
  tour: OnboardingTour;
  stale: boolean;
  generating: boolean;
  /** `owner/name` of the repository. */
  repoFullName: string;
  onRegenerate: () => void;
}

interface SectionBodyProps {
  section: OnboardingTourSection;
  owner: string;
  name: string;
  sha: string;
  skeleton: boolean;
}

function SectionBody({ section, owner, name, sha, skeleton }: SectionBodyProps) {
  switch (section.kind) {
    case "architecture_overview":
      return <ArchitectureSection section={section} />;
    case "critical_paths":
    case "guided_reading":
      return <FileListSection kind={section.kind} files={section.files} owner={owner} name={name} sha={sha} />;
    case "how_to_run":
      return <RunStepsSection steps={section.steps} />;
    case "first_tasks":
      return <FirstTasksSection tasks={section.tasks} skeleton={skeleton} />;
  }
}

/** The ready state: header, notices, table of contents and the five sections in tour order (AC-7). */
export function TourReady({ tour, stale, generating, repoFullName, onRegenerate }: TourReadyProps) {
  const t = useTranslations("onboardingTour");
  const [owner = "", name = ""] = repoFullName.split("/");
  const skeleton = tour.outcome === "skeleton";

  return (
    <div style={s.ready}>
      <TourToc kinds={tour.sections.map((section) => section.kind)} />
      <div style={s.main}>
        <TourHeader tour={tour} repoName={name} generating={generating} onRegenerate={onRegenerate} />
        <TourBanners tour={tour} stale={stale} generating={generating} onRegenerate={onRegenerate} />
        {tour.sections.map((section) => (
          <TourSectionCard key={section.kind} id={sectionAnchorId(section.kind)} title={t(`sections.${section.kind}`)}>
            <SectionBody section={section} owner={owner} name={name} sha={tour.index_sha} skeleton={skeleton} />
          </TourSectionCard>
        ))}
      </div>
    </div>
  );
}
