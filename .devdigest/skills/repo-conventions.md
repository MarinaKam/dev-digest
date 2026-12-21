# repo-conventions

House conventions for `dev-digest`. Flag changes that violate any rule below and cite the offending `file:line`.

## Use `satisfies CSSProperties` on every style object and export as `const s` from a co-located `styles.ts` file. in every module

Detected in `client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/styles.ts:1-12`:

```
import type { CSSProperties } from "react";

/** Co-located styles for RunTraceDrawer (extracted from inline styles). */
export const s = {
  // ---- TraceSection ----
  section: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    overflow: "hidden",
    marginBottom: 14,
    background: "var(--bg-elevated)",
  } satisfies CSSProperties,
```

## Prefix React Query custom hooks with `use` and define a `keys` object with `as const` for query key factories.

Detected in `client/src/lib/hooks/agents.ts:8-14`:

```
export const agentKeys = {
  all: ["agents"],
  detail: (id: string | null | undefined) => ["agent", id],
  /** Prefix of every provider's model list. */
  providerModelsAll: ["provider-models"],
  providerModels: (provider: Provider | null | undefined) => ["provider-models", provider],
} as const;
```