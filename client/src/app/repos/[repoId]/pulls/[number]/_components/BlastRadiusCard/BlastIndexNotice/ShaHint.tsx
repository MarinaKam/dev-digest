"use client";

import { useTranslations } from "next-intl";
import { s } from "./styles";

interface ShaHintProps {
  indexedSha: string;
  headSha: string;
}

const SHORT = 7;

/** Tells that caller lines come from the indexed commit, not the PR head (D11). */
export function ShaHint({ indexedSha, headSha }: ShaHintProps) {
  const t = useTranslations("blast");
  return <p style={s.hint}>{t("shaHint", { indexed: indexedSha.slice(0, SHORT), head: headSha.slice(0, SHORT) })}</p>;
}
