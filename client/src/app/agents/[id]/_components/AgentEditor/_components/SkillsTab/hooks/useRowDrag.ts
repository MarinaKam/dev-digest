import { useState } from "react";

/** The drag state a row needs: where the drag started, where it hovers, and the actions. */
export interface RowDrag {
  /** Index of the dragged row, or null when nothing is dragged. */
  from: number | null;
  /** Index of the row under the pointer, or null. */
  over: number | null;
  start: (index: number) => void;
  hover: (index: number) => void;
  /** Drop on `index`: moves the dragged row there and ends the drag. */
  drop: (index: number) => void;
  end: () => void;
}

/** Drag-and-drop reordering of a list by index; `onMove(from, to)` does the move. */
export function useRowDrag(onMove: (from: number, to: number) => void): RowDrag {
  const [from, setFrom] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const end = () => {
    setFrom(null);
    setOver(null);
  };
  const drop = (index: number) => {
    if (from != null) onMove(from, index);
    end();
  };
  return { from, over, start: setFrom, hover: setOver, drop, end };
}
