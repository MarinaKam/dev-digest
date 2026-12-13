"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import type { BlastRadius } from "@devdigest/shared";
import { Modal } from "@devdigest/ui";
import { BlastGraph } from "../BlastGraph";

export interface BlastGraphModalProps {
  blast: BlastRadius;
  onClose: () => void;
}

export function BlastGraphModal({ blast, onClose }: BlastGraphModalProps) {
  const t = useTranslations("blast");

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <Modal width={1400} title={t("graph.title")} onClose={onClose}>
      <BlastGraph blast={blast} />
    </Modal>
  );
}
