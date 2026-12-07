import { useTranslations } from "next-intl";
import { Button, Drawer, ErrorState, Skeleton } from "@devdigest/ui";
import { MarkdownBody } from "@/components/markdown-body";
import { useContextFile } from "@/lib/hooks/context";
import { formatCompactTokens } from "@/lib/project-context";
import { KindBadge } from "../KindBadge";
import { s } from "./styles";

export interface ContextPreviewDrawerProps {
  repoId: string;
  /** Repo-relative path of the document; also the title. */
  path: string;
  /** Whether the agent or skill being edited has the document attached. */
  attached: boolean;
  onToggle: () => void;
  onClose: () => void;
}

/** Read-only preview of one document with an Attach / Attached toggle (AC-39). */
export function ContextPreviewDrawer({ repoId, path, attached, onToggle, onClose }: ContextPreviewDrawerProps) {
  const t = useTranslations("context");
  const file = useContextFile(repoId, path);
  const doc = file.data;

  return (
    <Drawer title={<span className="mono">{path}</span>} onClose={onClose}>
      {file.isLoading && (
        <div style={s.skeleton}>
          <Skeleton height={18} width="40%" />
          <Skeleton height={14} />
          <Skeleton height={14} width="85%" />
        </div>
      )}
      {file.isError && <ErrorState title={t("drawer.loadError")} onRetry={() => file.refetch()} />}
      {doc && (
        <>
          <div style={s.meta}>
            <KindBadge kind={doc.kind} />
            <span style={s.metaText}>{t("drawer.usedBy", { count: doc.used_by_agents })}</span>
            <span style={s.metaText}>{t("drawer.tokens", { tokens: formatCompactTokens(doc.tokens) })}</span>
            <span style={s.spacer} />
            <Button
              size="sm"
              kind={attached ? "secondary" : "primary"}
              icon={attached ? "Check" : undefined}
              aria-pressed={attached}
              onClick={onToggle}
            >
              {attached ? t("drawer.attached") : t("drawer.attach")}
            </Button>
          </div>
          {doc.content.trim() ? (
            <MarkdownBody>{doc.content}</MarkdownBody>
          ) : (
            <p style={s.empty}>{t("drawer.empty")}</p>
          )}
        </>
      )}
    </Drawer>
  );
}
