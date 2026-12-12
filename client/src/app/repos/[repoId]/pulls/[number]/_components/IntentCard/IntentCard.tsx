"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Badge, Card, EmptyState, ErrorState, SectionLabel, Skeleton } from "@devdigest/ui";
import { useIntent, useRecomputeIntent } from "@/lib/hooks/intent";
import { RefreshIconButton } from "../RefreshIconButton";
import { IntentScope } from "./IntentScope";
import { IntentSources } from "./IntentSources";
import { s } from "./styles";

interface IntentCardProps {
  prId: string;
  /** Extra section at the bottom of the card, under a divider. */
  footer?: ReactNode;
}

export function IntentCard({ prId, footer }: IntentCardProps) {
  const t = useTranslations("prReview");
  const { data, isLoading, isError, refetch } = useIntent(prId);
  const recompute = useRecomputeIntent(prId);

  const right = (
    <div style={s.right}>
      {data?.confidence === "low" && (
        <span title={t("intent.lowConfidenceHint")}>
          <Badge color="var(--warn)" bg="var(--warn-bg)">
            {t("intent.lowConfidence")}
          </Badge>
        </span>
      )}
      <RefreshIconButton
        label={t("intent.recompute")}
        loading={recompute.isPending}
        onClick={() => recompute.mutate()}
      />
    </div>
  );

  return (
    <Card style={s.card}>
      <SectionLabel icon="Target" right={right}>
        {t("intent.title")}
      </SectionLabel>
      <div style={s.cardBody}>
        {isLoading && (
          <div style={s.skeleton}>
            <Skeleton height={18} />
            <Skeleton height={14} width="60%" />
          </div>
        )}
        {isError && !data && <ErrorState title={t("intent.error")} onRetry={() => void refetch()} />}
        {data && !data.intent && <EmptyState icon="Target" title={t("intent.empty")} />}
        {data?.intent && (
          <>
            <blockquote style={s.quote}>{`“${data.intent}”`}</blockquote>
            <IntentScope prId={prId} inScope={data.in_scope} outOfScope={data.out_of_scope} />
            <IntentSources sources={data.sources} />
          </>
        )}
      </div>
      {footer && <div style={s.footer}>{footer}</div>}
    </Card>
  );
}
