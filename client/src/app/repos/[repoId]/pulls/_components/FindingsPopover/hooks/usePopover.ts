import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { type PanelPlace, placeAround } from "../helpers";

/**
 * Open state of a hover-or-pin popover. Hovering opens it, a click on the
 * trigger pins it. An open list closes when anything but the list itself is
 * scrolled (it is fixed to the viewport and would drift from its trigger); a
 * pinned list also closes on Escape and on a click outside it. `onOpenChange`
 * hears every change of the open state.
 */
export function usePopover(onOpenChange?: (open: boolean) => void) {
  const rootRef = useRef<HTMLSpanElement>(null);
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const open = hovered || pinned;

  const notifyRef = useRef(onOpenChange);
  notifyRef.current = onOpenChange;
  useEffect(() => {
    notifyRef.current?.(open);
  }, [open]);

  // Placed in viewport coordinates (position: fixed) so that a clipping
  // ancestor — the PR table card — cannot cut it off.
  const [place, setPlace] = useState<PanelPlace | null>(null);
  useLayoutEffect(() => {
    if (!open || !rootRef.current) return;
    setPlace(placeAround(rootRef.current.getBoundingClientRect(), { width: window.innerWidth, height: window.innerHeight }));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (target: EventTarget | null) =>
      !(target instanceof Node) || !rootRef.current?.contains(target);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPinned(false);
    };
    const onPointer = (e: MouseEvent) => {
      if (outside(e.target)) setPinned(false);
    };
    const onScroll = (e: Event) => {
      if (outside(e.target)) {
        setPinned(false);
        setHovered(false);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onPointer);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onPointer);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open]);

  return {
    rootRef,
    open,
    place,
    setHovered,
    togglePin: () => setPinned((p) => !p),
    close: () => {
      setPinned(false);
      setHovered(false);
    },
  };
}
