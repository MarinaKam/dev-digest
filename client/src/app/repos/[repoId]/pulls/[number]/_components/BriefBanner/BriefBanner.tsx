"use client";

import { useTranslations } from "next-intl";
import { Button, Skeleton } from "@devdigest/ui";
import type { BriefView, ReviewRecord } from "@devdigest/shared";
import { useBrief, useGenerateBrief } from "@/lib/hooks/brief";
import { usePrReviews } from "@/lib/hooks/reviews";
import { RunCostBadge } from "../../../_components/RunCostBadge";
import { VerdictBanner } from "../VerdictBanner";
import { BriefActions } from "./BriefActions";
import { errorKey, pickLatestReview, requestErrorKey } from "./helpers";
import { s } from "./styles";

interface BriefBannerProps {
  prId: string;
}

const NO_REVIEWS: ReviewRecord[] = [];

function BriefError({ view, requestError }: { view: BriefView; requestError: unknown }) {
  const t = useTranslations("brief");
  const local = requestErrorKey(requestError, view.last_error != null);
  const key = local ?? (view.last_error ? errorKey(view.last_error.code) : null);
  if (!key) return null;
  return (
    <div role="alert" style={s.error}>
      {t(`error.${key}`)}
      {view.brief && <span style={s.note}>{t("error.notRefreshed")}</span>}
    </div>
  );
}

/** Top block of the Overview tab: the verdict banner when a review exists, else the brief on its own. */
export function BriefBanner({ prId }: BriefBannerProps) {
  const t = useTranslations("brief");
  const { data: view, isError } = useBrief(prId);
  const { data: reviews = NO_REVIEWS } = usePrReviews(prId);
  const generate = useGenerateBrief(prId);
  const onGenerate = () => generate.mutate();

  if (view?.status === "generating" || (!view && !isError)) {
    return (
      <div role="status" aria-busy="true" aria-label={t("generating")} style={s.wrap}>
        <span style={s.label}>{t("generating")}</span>
        <div style={s.skeletons}>
          <Skeleton height={14} />
          <Skeleton height={14} width="80%" />
        </div>
      </div>
    );
  }

  const brief = view?.brief ?? null;
  if (!view || !brief) {
    return (
      <div style={s.stack}>
        {view && <BriefError view={view} requestError={generate.error} />}
        <div style={{ ...s.wrap, ...s.titleRow }}>
          <span style={s.label}>{t("block.label")}</span>
          <Button kind="primary" size="sm" icon="Sparkles" onClick={onGenerate}>
            {t("generate")}
          </Button>
        </div>
      </div>
    );
  }

  const latest = pickLatestReview(reviews);
  const actions = <BriefActions sha={brief.head_sha} stale={view.stale} onRefresh={onGenerate} />;
  return (
    <div style={s.stack}>
      <BriefError view={view} requestError={generate.error} />
      {latest ? (
        <>
          <span style={s.label}>{t("block.label")}</span>
          <VerdictBanner
            {...latest}
            summary={brief.summary}
            costUsd={brief.cost_usd}
            tokensIn={brief.tokens_in}
            tokensOut={brief.tokens_out}
            actions={actions}
          />
        </>
      ) : (
        <div style={s.wrap}>
          <div style={s.titleRow}>
            <span style={s.label}>{t("block.label")}</span>
            {actions}
          </div>
          <p style={s.summary}>{brief.summary}</p>
          <div style={s.costLine}>
            <RunCostBadge variant="full" costUsd={brief.cost_usd} tokensIn={brief.tokens_in} tokensOut={brief.tokens_out} />
          </div>
        </div>
      )}
    </div>
  );
}
