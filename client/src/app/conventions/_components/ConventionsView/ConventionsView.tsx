/* ConventionsView — /conventions (spec 004, design `ScreenConventions`).
   Works on the active repo of the sidebar (no repo id in the URL, as in the
   design): runs the extractor, lists the candidates with their evidence, and
   turns the accepted ones into a skill. */
"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { evidenceUrl } from "../../helpers";
import { ConventionCard } from "../ConventionCard";
import { CreateConventionsSkillModal } from "../CreateConventionsSkillModal";
import { ConventionsToolbar } from "./_components/ConventionsToolbar";
import { ScanHeader } from "./_components/ScanHeader";
import { ScanNotices } from "./_components/ScanNotices";
import { useConventionsPage } from "./hooks/useConventionsPage";
import { s } from "./styles";

/** Placeholder cards: one while the repos load, two while the list loads. */
function Loading({ rows }: { rows: 1 | 2 }) {
  return (
    <div style={s.loading} data-testid="conventions-loading">
      <Skeleton height={120} />
      {rows === 2 && <Skeleton height={120} />}
    </div>
  );
}

export function ConventionsView() {
  const t = useTranslations("conventions");
  const page = useConventionsPage();
  const { activeRepo, candidates, lastScan, scanning, accepted } = page;
  const crumb = [{ label: t("page.crumbLab") }, { label: t("page.crumbConventions") }];

  // No repository yet (or the list is still loading): nothing to scan.
  if (!activeRepo) {
    return (
      <AppShell crumb={crumb}>
        <div style={s.page}>
          {page.reposLoaded ? (
            <EmptyState icon="GitBranch" title={t("page.noRepo.title")} body={t("page.noRepo.body")} />
          ) : (
            <Loading rows={1} />
          )}
        </div>
      </AppShell>
    );
  }

  let content: ReactNode;
  if (page.isLoading) {
    content = <Loading rows={2} />;
  } else if (page.loadError) {
    content = <ErrorState body={t("page.loadError")} onRetry={page.reload} />;
  } else if (!lastScan && candidates.length === 0) {
    content = (
      <EmptyState
        icon="ListChecks"
        title={t("page.empty.title")}
        body={t("page.empty.body")}
        cta={scanning ? t("page.scanning") : t("page.empty.cta")}
        onCta={page.run}
        ctaLoading={scanning}
      />
    );
  } else {
    content = (
      <>
        {candidates.length > 0 && (
          <ConventionsToolbar
            pending={page.pendingCount}
            accepted={accepted.length}
            total={page.decidableCount}
            onSetAll={page.setAll}
            onCreate={() => page.setCreating(true)}
          />
        )}
        {candidates.map((c) => (
          <ConventionCard
            key={c.id}
            convention={c}
            githubUrl={evidenceUrl(activeRepo.full_name, activeRepo.default_branch, c)}
            busy={page.busyId === c.id}
            onStatus={(status) => page.setStatus(c.id, status)}
            onRule={(rule) => page.setRule(c.id, rule)}
          />
        ))}
      </>
    );
  }

  return (
    <AppShell crumb={crumb}>
      {page.creating && accepted.length > 0 && (
        <CreateConventionsSkillModal
          repoId={activeRepo.id}
          repoName={activeRepo.name}
          conventions={accepted}
          onClose={() => page.setCreating(false)}
          onCreated={page.setCreated}
        />
      )}
      <div style={s.page}>
        <ScanHeader repoName={activeRepo.name} lastScan={lastScan} scanning={scanning} onRescan={page.run} />
        <ScanNotices
          scanning={scanning}
          running={page.running}
          failure={page.failure}
          created={page.created}
          lastScan={lastScan}
        />
        {content}
      </div>
    </AppShell>
  );
}
