"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button, Card, ErrorState, SectionLabel, Skeleton } from "@devdigest/ui";
import { useBlastRadius } from "@/lib/hooks/blast";
import { useQueryParams } from "@/lib/query-params";
import { BlastGraph } from "./BlastGraph";
import { BlastGraphModal } from "./BlastGraphModal";
import { BlastIndexNotice, ShaHint } from "./BlastIndexNotice";
import { BlastSummary } from "./BlastSummary";
import { BlastTree } from "./BlastTree";
import { PriorPrsAccordion } from "./PriorPrsAccordion";
import { ViewToggle } from "./ViewToggle";
import { VIEW_PARAM } from "./constants";
import { type BlastView, linkFactory, parseView, showNoDownstream } from "./helpers";
import { useBlastResync } from "./hooks/useBlastResync";
import { scrollableCardBodyStyle } from "../scrollableCard";
import { s } from "./styles";

interface BlastRadiusCardProps {
  prId: string;
  repoId: string;
  repoFullName: string | null | undefined;
  headSha: string | null | undefined;
}

export function BlastRadiusCard({ prId, repoId, repoFullName, headSha }: BlastRadiusCardProps) {
  const t = useTranslations("blast");
  const { data: blast, isLoading, isError, refetch } = useBlastRadius(prId);
  const params = useQueryParams();
  const { resync, resyncing } = useBlastResync(repoId, prId);
  const [expanded, setExpanded] = useState(false);

  const view = parseView(params.get(VIEW_PARAM));
  const setView = (next: BlastView) => params.set(VIEW_PARAM, next === "tree" ? null : next);

  const controls = (
    <div style={s.right}>
      {view === "graph" && (
        <Button kind="secondary" size="sm" icon="PanelRight" onClick={() => setExpanded(true)}>
          {t("expandGraph")}
        </Button>
      )}
      <ViewToggle view={view} onChange={setView} />
    </div>
  );

  return (
    <Card style={s.card}>
      <SectionLabel icon="Workflow">{t("title")}</SectionLabel>
      <div style={scrollableCardBodyStyle}>
        {isLoading && (
          <div style={s.skeleton}>
            <Skeleton height={18} />
            <Skeleton height={14} width="60%" />
          </div>
        )}
        {isError && !blast && <ErrorState title={t("loadError")} onRetry={() => void refetch()} />}
        {blast && (
          <div style={s.body}>
            <div style={s.toolbar}>
              <BlastSummary blast={blast} />
              {controls}
            </div>
            {blast.degraded && blast.reason && (
              <BlastIndexNotice reason={blast.reason} onResync={resync} resyncing={resyncing} />
            )}
            {blast.indexed_sha && headSha && blast.indexed_sha !== headSha && (
              <ShaHint indexedSha={blast.indexed_sha} headSha={headSha} />
            )}
            {view === "tree" && showNoDownstream(blast) ? (
              <p style={s.empty}>{t("noDownstream", { count: blast.changed_symbols.length })}</p>
            ) : view === "graph" ? (
              <BlastGraph blast={blast} />
            ) : (
              <BlastTree
                downstream={blast.downstream}
                changedSymbols={blast.changed_symbols}
                linkFor={linkFactory(repoFullName, blast.indexed_sha, headSha)}
              />
            )}
            <PriorPrsAccordion history={blast.history} />
            {expanded && <BlastGraphModal blast={blast} onClose={() => setExpanded(false)} />}
          </div>
        )}
      </div>
    </Card>
  );
}
