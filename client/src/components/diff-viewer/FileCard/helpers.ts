import type { Line } from "../helpers";
import { keysForLine, type CommentThread } from "../comments";

/** Threads anchored to a given parsed line (RIGHT=new, LEFT=old). */
export function threadsForLine(ln: Line, matched: Map<string, CommentThread[]>): CommentThread[] {
  if (matched.size === 0) return [];
  const out: CommentThread[] = [];
  for (const key of keysForLine(ln)) {
    const list = matched.get(key);
    if (list) out.push(...list);
  }
  return out;
}
