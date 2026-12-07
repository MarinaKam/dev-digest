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
  const { data: view } = useBrief(prId);
  const openFile = useBriefNavigation(prId);
  const brief = view?.brief ?? null;
  const generating = view?.status === "generating";
  const showBrief = generating || brief != null;
  return (
    <>
      <BriefBanner prId={prId} />
      <div style={{ ...s.row, marginTop: 18 }}>
        <div style={s.left}>
          <IntentCard prId={prId} />
          {showBrief && <RiskAreas risks={brief?.risks ?? []} loading={generating} onOpenFile={openFile} />}
        </div>
        <BlastRadiusCard prId={prId} repoId={repoId} repoFullName={repoFullName} headSha={headSha} />
      </div>
      {showBrief && <ReviewFocus items={brief?.review_focus ?? []} loading={generating} onOpenFile={openFile} />}
      {!generating && brief && <BriefMissingInputs missing={brief.missing} />}
      {prBody && (
        <section style={s.description}>
          <SectionLabel icon="MessageSquare">{t("detail.description")}</SectionLabel>
          <div style={s.descriptionBox}>{prBody}</div>
        </section>
      )}
    </>
  );
}
