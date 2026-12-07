"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@devdigest/ui";
import { DiffViewer, type DiffCommentApi, type DiffFindingApi } from "@/components/diff-viewer";
import {
  useCreatePrComment,
  useFindingAction,
  usePrComments,
  usePrReviews,
  useSmartDiff,
} from "@/lib/hooks/reviews";
import { useQueryParams } from "@/lib/query-params";
import { notify } from "@/lib/toast";
import type { PrFile } from "@devdigest/shared";
import { currentFindings } from "../../../helpers";
import { FindingCard } from "../FindingCard";
import { DiffTabHeader } from "./DiffTabHeader";
import { FILE_PARAM, LINE_PARAM, ORDER_PARAM, ORIGINAL_ORDER, SEV_PARAM, END_PARAM } from "./constants";
import { diffTotals, findingsByPath, flaggedPaths, hasReview, parseDiffTarget, toViewerGroups } from "./helpers";

interface DiffTabProps {
  prId: string;
  files: PrFile[];
  /** Inline commenting is offered only on open PRs (GitHub rejects otherwise). */
  canComment?: boolean;
  repoFullName?: string | null;
  headSha?: string | null;
}

export function DiffTab({ prId, files, canComment, repoFullName, headSha }: DiffTabProps) {
  const t = useTranslations("prReview");
  const tb = useTranslations("brief");
  const query = useQueryParams();
  const { data: comments } = usePrComments(prId);
  const { data: reviews } = usePrReviews(prId);
  const smartDiff = useSmartDiff(prId);
  const create = useCreatePrComment(prId);
  const action = useFindingAction();
  // `null` = no choice yet: the cards show when there is something to show.
  const [showChoice, setShowChoice] = useState<boolean | null>(null);

  const smart = query.get(ORDER_PARAM) !== ORIGINAL_ORDER;
  const current = useMemo(() => currentFindings(reviews ?? []), [reviews]);
  const byPath = useMemo(() => findingsByPath(current), [current]);
  const markerCount = (comments?.length ?? 0) + current.length;
  const show = showChoice ?? current.length > 0;
  const totals = diffTotals(files);
  const target = parseDiffTarget(query.get(FILE_PARAM), query.get(LINE_PARAM), files, query.get(SEV_PARAM), query.get(END_PARAM));

  const commenting: DiffCommentApi = {
    comments: comments ?? [],
    canComment: !!canComment,
    showComments: show,
    posting: create.isPending,
    onSubmit: async (input) => {
      try {
        const res = await create.mutateAsync(input);
        setShowChoice(true); // a just-posted comment shouldn't stay hidden
        return res;
      } catch (err) {
        notify.error(err instanceof Error ? err.message : t("detail.commentError"));
        throw err;
      }
    },
  };

  const findingApi: DiffFindingApi = {
    byPath,
    flaggedPaths: flaggedPaths(smartDiff.data),
    show,
    pending: action.isPending,
    repoFullName,
    headSha,
    onAction: (findingId, act) => action.mutate({ findingId, action: act, prId }),
    Card: FindingCard,
  };

  const groups = smart && smartDiff.data ? toViewerGroups(smartDiff.data, files) : undefined;
  const loading = smart && smartDiff.isPending;
  const failed = smart && smartDiff.isError && !smartDiff.data;

  return (
    <section>
      <DiffTabHeader
        totals={totals}
        smart={smart}
        onChangeOrder={(next) => query.set(ORDER_PARAM, next ? null : ORIGINAL_ORDER)}
        markerCount={markerCount}
        show={show}
        onToggleShow={() => setShowChoice(!show)}
        reviewed={hasReview(reviews)}
      />
      {loading && <Skeleton height={120} />}
      {failed && <ErrorState title={t("smartDiff.loadError")} onRetry={() => void smartDiff.refetch()} />}
      {!loading && !failed && (
        <DiffViewer
          files={files}
          groups={groups}
          commenting={commenting}
          findingApi={findingApi}
          target={target}
          outsideNote={target?.line ? tb("lineOutsideNote", { line: target.line }) : undefined}
        />
      )}
    </section>
  );
}
