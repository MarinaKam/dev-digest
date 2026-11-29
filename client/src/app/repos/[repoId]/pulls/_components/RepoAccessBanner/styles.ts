import type { CSSProperties } from "react";
import { PAGE_INSET_X, SECTION_GAP } from "../../constants";

/** Co-located styles for the repo access banner (spec 005). */
export const s = {
  banner: {
    display: "flex",
    gap: 14,
    padding: "18px 20px",
    // Same inset and gap as the table card below it; the vertical margins
    // collapse with the card's, so header -> banner -> card is SECTION_GAP apart.
    margin: `${SECTION_GAP}px ${PAGE_INSET_X}px`,
    borderRadius: 8,
    border: "1px solid var(--warn)",
    background: "var(--warn-bg)",
  } satisfies CSSProperties,
  icon: { color: "var(--warn)", flexShrink: 0, marginTop: 2 } satisfies CSSProperties,
  body: { display: "flex", flexDirection: "column", gap: 8, minWidth: 0 } satisfies CSSProperties,
  title: { fontSize: 15, fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
  text: { fontSize: 14, lineHeight: 1.5, color: "var(--text-secondary)" } satisfies CSSProperties,
  label: { fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
  actions: { display: "flex", alignItems: "center", gap: 12, marginTop: 4 } satisfies CSSProperties,
  link: { fontSize: 14, fontWeight: 500, color: "var(--accent-text)" } satisfies CSSProperties,
};
