"use client";

import { useState } from "react";
import type { ChangedSymbol, DownstreamImpact } from "@devdigest/shared";
import { BlastSymbolRow } from "./BlastSymbolRow";
import { s } from "./styles";
import type { LinkFor } from "./types";

interface BlastTreeProps {
  downstream: DownstreamImpact[];
  changedSymbols: ChangedSymbol[];
  linkFor: LinkFor;
}

export function BlastTree({ downstream, changedSymbols, linkFor }: BlastTreeProps) {
  // The first symbol starts open (D7); the rest are collapsed.
  const [openSymbols, setOpenSymbols] = useState<ReadonlySet<string>>(
    () => new Set(downstream.slice(0, 1).map((d) => d.symbol)),
  );

  const toggle = (name: string) =>
    setOpenSymbols((prev) => {
      const next = new Set(prev);
      if (!next.delete(name)) next.add(name);
      return next;
    });

  return (
    <ul style={s.list}>
      {downstream.map((impact) => (
        <li key={impact.symbol}>
          <BlastSymbolRow
            impact={impact}
            symbol={changedSymbols.find((c) => c.name === impact.symbol)}
            open={openSymbols.has(impact.symbol)}
            onToggle={() => toggle(impact.symbol)}
            linkFor={linkFor}
          />
        </li>
      ))}
    </ul>
  );
}
