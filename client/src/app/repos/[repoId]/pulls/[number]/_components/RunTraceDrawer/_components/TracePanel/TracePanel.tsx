import { useTranslations } from "next-intl";
import type { FindingRecord, RunTrace } from "@devdigest/shared";
import { s } from "../../styles";
import { TraceBody } from "../TraceBody";

interface TracePanelProps {
  trace: RunTrace | null | undefined;
  loading: boolean;
  /** The run's row says `running`: its trace is not written yet. */
  live: boolean;
  /** The run's error text (failed or cancelled run), shown when there is no trace. */
  error: string | null;
  findings: FindingRecord[];
}

/** The Trace tab: the persisted trace, or a note while the run streams, while it loads, or when there is none. */
export function TracePanel({ trace, loading, live, error, findings }: TracePanelProps) {
  const t = useTranslations("runs");
  if (live) return <div style={s.emptyNote}>{t("drawer.tracePending")}</div>;
  if (loading && !trace) return <div style={s.emptyNote}>{t("drawer.loadingTrace")}</div>;
  if (trace) return <TraceBody trace={trace} findings={findings} />;
  return <div style={s.emptyNote}>{error ?? t("drawer.noTrace")}</div>;
}
