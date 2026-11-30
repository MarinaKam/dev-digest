/** One changed file of a pull request, as the read model returns it. */
export interface SmartDiffSourceFile {
  path: string;
  additions: number;
  deletions: number;
}

/** A line that carries a current, non-dismissed finding. */
export interface FindingLine {
  file: string;
  startLine: number;
}

/** The pull request a smart diff is built for. */
export interface SmartDiffPullRef {
  id: string;
}
