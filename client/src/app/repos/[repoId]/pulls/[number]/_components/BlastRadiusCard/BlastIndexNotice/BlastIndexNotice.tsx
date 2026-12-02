"use client";

import { useTranslations } from "next-intl";
import type { BlastDegradedReason } from "@devdigest/shared";
import { Badge, Button } from "@devdigest/ui";
import { s } from "./styles";

interface BlastIndexNoticeProps {
  reason: BlastDegradedReason;
  onResync: () => void;
  resyncing: boolean;
}

export function BlastIndexNotice({ reason, onResync, resyncing }: BlastIndexNoticeProps) {
  const t = useTranslations("blast");
  return (
    <div style={s.wrap}>
      <Badge color="var(--warn)" bg="var(--warn-bg)">
        {t("index.badge")}
      </Badge>
      <span style={s.reason}>{t(`index.reason.${reason}`)}</span>
      <Button kind="secondary" size="sm" icon="RefreshCw" loading={resyncing} onClick={onResync}>
        {resyncing ? t("index.resyncing") : t("index.resync")}
      </Button>
    </div>
  );
}
