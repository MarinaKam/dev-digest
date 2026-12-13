/** Builds the GitHub link of a caller line; `undefined` when the repo or sha is unknown. */
export type LinkFor = (file: string, line: number) => string | undefined;
