"use client";

import { useTranslations } from "next-intl";
import { SectionLabel } from "@devdigest/ui";
import { useBrief } from "@/lib/hooks/brief";
import { BlastRadiusCard } from "../BlastRadiusCard";
import { BriefBanner } from "../BriefBanner";
import { BriefMissingInputs } from "../BriefMissingInputs";
import { IntentCard } from "../IntentCard";
import { ReviewFocus } from "../ReviewFocus";
import { RiskAreas } from "../RiskAreas";
import { useBriefNavigation } from "./hooks/useBriefNavigation";
import { s } from "./styles";

interface OverviewTabProps {
  prId: string;
  repoId: string;
  repoFullName: string | null | undefined;
  headSha: string | null | undefined;
  prBody: string | null | undefined;
}

export function OverviewTab({ prId, repoId, repoFullName, headSha, prBody }: OverviewTabProps) {
  const t = useTranslations("prReview");
  const tb = useTranslations("brief");
  const { data: view } = useBrief(prId);
  const openFile = useBriefNavigation(prId);
  const brief = view?.brief ?? null;
  const generating = view?.status === "generating";
  const showBrief = generating || brief != null;
  return (
    <div style={s.root}>
      <SectionLabel icon="FileText">{tb("block.label")}</SectionLabel>
      <BriefBanner prId={prId} />
      <div style={s.row}>
        <div style={s.column}>
          <IntentCard
            prId={prId}
            footer={showBrief ? <RiskAreas risks={brief?.risks ?? []} loading={generating} onOpenFile={openFile} /> : undefined}
          />
        </div>
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users must be able to scroll the card */}
        <section style={s.scrollCell} tabIndex={0} aria-label={tb("block.blast")}>
          <BlastRadiusCard prId={prId} repoId={repoId} repoFullName={repoFullName} headSha={headSha} />
        </section>
      </div>
      {showBrief && <ReviewFocus items={brief?.review_focus ?? []} loading={generating} onOpenFile={openFile} />}
      {!generating && brief && <BriefMissingInputs missing={brief.missing} />}
      {prBody && (
        <section style={s.description}>
          <SectionLabel icon="MessageSquare">{t("detail.description")}</SectionLabel>
          <div style={s.descriptionBox}>{prBody}</div>
        </section>
      )}
    </div>
  );
}
