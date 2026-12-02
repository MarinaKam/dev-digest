"use client";

import { useTranslations } from "next-intl";
import { Badge, Button, Card, EmptyState, ErrorState, SectionLabel, Skeleton } from "@devdigest/ui";
import { useIntent, useRecomputeIntent } from "@/lib/hooks/intent";
import { IntentScopeList } from "./IntentScopeList";
import { IntentSources } from "./IntentSources";
import { scrollableCardBodyStyle, scrollableCardStyle } from "../scrollableCard";
import { s } from "./styles";

interface IntentCardProps {
  prId: string;
}

export function IntentCard({ prId }: IntentCardProps) {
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
      <Button
        kind="secondary"
        size="sm"
        icon="RefreshCw"
        loading={recompute.isPending}
        onClick={() => recompute.mutate()}
      >
        {t("intent.recompute")}
      </Button>
    </div>
  );

  return (
    <Card style={scrollableCardStyle}>
      <SectionLabel icon="Target" right={right}>
        {t("intent.title")}
      </SectionLabel>
      <div style={scrollableCardBodyStyle}>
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
            <div style={s.grid}>
              <IntentScopeList kind="in" items={data.in_scope} />
              <IntentScopeList kind="out" items={data.out_of_scope} />
            </div>
            <IntentSources sources={data.sources} />
          </>
        )}
      </div>
    </Card>
  );
}
