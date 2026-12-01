import { useEffect, type RefObject } from "react";

const VAR_NAME = "--pr-header-h";

/**
 * Publish the sticky PR header's height as `--pr-header-h` on its parent, so a
 * sticky group header below can sit directly under it. The header's height
 * changes (wrapping title, stale banner), hence the observer.
 */
export function useHeaderHeightVar(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = ref.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    const write = () => parent.style.setProperty(VAR_NAME, `${el.offsetHeight}px`);
    write();
    const observer = new ResizeObserver(write);
    observer.observe(el);
    return () => {
      observer.disconnect();
      parent.style.removeProperty(VAR_NAME);
    };
  }, [ref]);
}
