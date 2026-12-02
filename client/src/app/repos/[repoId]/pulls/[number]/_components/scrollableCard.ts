import type { CSSProperties } from "react";

/** Max height of a card in the PR Overview row; the card body scrolls past it. */
export const OVERVIEW_CARD_MAX_HEIGHT = 640;

/** Card shell: the header stays put, only the body scrolls. */
export const scrollableCardStyle = {
  display: "flex",
  flexDirection: "column",
  maxHeight: OVERVIEW_CARD_MAX_HEIGHT,
  boxSizing: "border-box",
  overflow: "hidden",
} satisfies CSSProperties;

/** Scrolling card body below the section label. */
export const scrollableCardBodyStyle = {
  flex: "1 1 auto",
  minHeight: 0,
  overflowY: "auto",
  overflowX: "hidden",
  scrollbarWidth: "thin",
} satisfies CSSProperties;
