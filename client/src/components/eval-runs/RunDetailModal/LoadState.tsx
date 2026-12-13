"use client";

import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { ApiError } from "@/lib/api";

export interface LoadStateProps {
  /** The query error, or null while the data is loading. */
  error: unknown;
  onRetry: () => void;
}

/** Loading, "not found" (404) and error states of a run view; the error text of the server is not shown. */
export function LoadState({ error, onRetry }: LoadStateProps) {
  const t = useTranslations("eval.loadState");
  if (!error) {
    return (
      <p role="status" aria-busy="true">
        {t("loading")}
      </p>
    );
  }
  const missing = error instanceof ApiError && error.status === 404;
  return (
    <div role="alert">
      <p>{missing ? t("notFound") : t("error")}</p>
      {!missing && (
        <Button size="sm" onClick={onRetry}>
          {t("retry")}
        </Button>
      )}
    </div>
  );
}
