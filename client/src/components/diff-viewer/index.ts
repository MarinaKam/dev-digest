/* diff-viewer — unified-diff viewer with optional inline GitHub comments and findings.
   Public surface: the DiffViewer component + the DiffCommentApi / DiffFindingApi contracts. */
export { DiffViewer } from "./DiffViewer";
export type { DiffGroup } from "./SmartDiffGroup";
export type { DiffCommentApi } from "./comments";
export type { DiffFindingApi, DiffFindingCardProps } from "./findings";
