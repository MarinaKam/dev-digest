import type { ChangedSymbol } from "@devdigest/shared";

/** `name()` for a function or a method, the bare name otherwise. */
export function symbolLabel(name: string, symbol: ChangedSymbol | undefined): string {
  return symbol?.kind === "function" || symbol?.kind === "method" ? `${name}()` : name;
}
