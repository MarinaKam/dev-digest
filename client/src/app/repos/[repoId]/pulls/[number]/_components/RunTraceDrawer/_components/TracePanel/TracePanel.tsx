import { useTranslations } from "next-intl";
import type { FindingRecord, RunTrace } from "@devdigest/shared";
import { s } from "../../styles";
import { TraceBody } from "../TraceBody";

interface TracePanelProps {
  trace: RunTrace | undefined;
  loading: boolean;
  /** The run is still streaming: its trace is not written yet. */
  running: boolean;
  findings: FindingRecord[];
}

/** The Trace tab: the persisted trace, or a note while it loads or when there is none. */
export function TracePanel({ trace, loading, running, findings }: TracePanelProps) {
  const t = useTranslations("runs");
  if (trace) return <TraceBody trace={trace} findings={findings} />;
  if (loading) {
    return <div style={s.emptyNote}>{running ? t("drawer.tracePending") : t("drawer.loadingTrace")}</div>;
  }
  return <div style={s.emptyNote}>{t("drawer.noTrace")}</div>;
}
