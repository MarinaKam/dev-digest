import { useState } from "react";

/** The drag state a row needs: which path is dragged, which one is under the pointer, and the actions. */
export interface RowDrag {
  from: string | null;
  over: string | null;
  start: (path: string) => void;
  hover: (path: string) => void;
  /** Drop on `path`: reorders the dragged row there and ends the drag. */
  drop: (path: string) => void;
  end: () => void;
}

/** Drag-and-drop reordering of rows keyed by path; `onReorder(from, to)` does the move. */
export function useRowDrag(onReorder: (fromPath: string, toPath: string) => void): RowDrag {
  const [from, setFrom] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const end = () => {
    setFrom(null);
    setOver(null);
  };
  const drop = (path: string) => {
    if (from != null && from !== path) onReorder(from, path);
    end();
  };
  return { from, over, start: setFrom, hover: setOver, drop, end };
}
