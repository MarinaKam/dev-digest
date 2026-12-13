"use client";

import { Button } from "@devdigest/ui";

interface RefreshIconButtonProps {
  /** Accessible name and hover tooltip, e.g. "Refresh brief". */
  label: string;
  onClick: () => void;
  /** A task is running: the icon spins and the button is disabled. */
  loading?: boolean;
}

/** The icon-only ↻ button shared by the Overview tab cards (brief, intent, blast radius). */
export function RefreshIconButton({ label, onClick, loading = false }: RefreshIconButtonProps) {
  return <Button kind="ghost" size="sm" icon="RefreshCw" aria-label={label} title={label} loading={loading} onClick={onClick} />;
}
