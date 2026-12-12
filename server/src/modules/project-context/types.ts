/** A document found in a clone, as the listing walk returns it. */
export interface ListedDoc {
  path: string;
  sizeBytes: number;
  mtimeMs: number;
}

/** The latest clone job of a repository, as far as this module needs it. */
export interface CloneJobRef {
  status: 'queued' | 'running' | 'done' | 'failed';
}

/** `ok`: the clone can be read. `clone_missing`: there is no finished clone yet (AC-8). */
export type CloneState = 'ok' | 'clone_missing';

/** A repository as this module needs it. */
export interface RepoRef {
  id: string;
  owner: string;
  name: string;
  defaultBranch: string;
  clonePath: string | null;
}

/** Why `checkSaveContent` refuses a text; the service maps the status to an error. */
export interface SaveContentProblem {
  status: 400 | 413;
  message: string;
}
