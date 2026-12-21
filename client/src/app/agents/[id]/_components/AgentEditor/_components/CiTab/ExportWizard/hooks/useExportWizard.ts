"use client";
import { useState } from "react";
import type { CiExport, CiExportInputBody } from "@devdigest/shared";
import { useExportCi } from "@/lib/hooks/ci";
import { buildZip, downloadBlob } from "../zip";

export function useExportWizard(agentId: string) {
  const mutation = useExportCi(agentId);
  const [step, setStep] = useState(0);
  const [repo, setRepo] = useState("");
  const [reopened, setReopened] = useState(false);
  const [postAs, setPostAs] = useState<"github_review" | "pr_comment" | "none">("github_review");
  const [override, setOverride] = useState<string | undefined>();
  const [preview, setPreview] = useState<CiExport | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [prUrl, setPrUrl] = useState<string | null>(null);
  const [downloaded, setDownloaded] = useState(false);
  const input: CiExportInputBody = { repo, target: "gha", action: "files", post_as: postAs,
    triggers: reopened ? ["opened", "synchronize", "reopened"] : ["opened", "synchronize"], workflow_override: override };
  const changeConfig = (next: { reopened?: boolean; postAs?: typeof postAs }) => {
    if (next.reopened !== undefined) setReopened(next.reopened);
    if (next.postAs !== undefined) setPostAs(next.postAs);
    setOverride(undefined); setAccepted(false); setPrUrl(null);
  };
  const next = async () => {
    try {
      if (step === 0 || step === 2) {
        const result = await mutation.mutateAsync(input);
        setPreview(result); setAccepted(false); setPrUrl(null); setDownloaded(false);
      }
      setStep(step + 1);
    } catch { /* Mutation error is displayed inline. */ }
  };
  const install = async (action: "open_pr" | "files") => {
    if (!preview || !accepted) return;
    try {
      const result = await mutation.mutateAsync({ ...input, action, preview_revision: preview.preview_revision });
      if (action === "open_pr") setPrUrl(result.pr_url);
      else { downloadBlob(buildZip(result.files), "devdigest-ci.zip"); setDownloaded(true); }
    } catch { /* Keep the accepted preview and ZIP fallback available. */ }
  };
  return { step, repo, reopened, postAs, override, preview, accepted, prUrl, downloaded,
    pending: mutation.isPending, error: mutation.error,
    setRepo, setOverride, setAccepted, changeConfig, next, install,
    back: () => { setStep(Math.max(0, step - 1)); setAccepted(false); mutation.reset(); },
  };
}
