/* download.ts — save text the browser already holds as a file, with no request. */

const MARKDOWN_TYPE = "text/markdown;charset=utf-8";

/** The last segment of a repo-relative path: `docs/api.md` -> `api.md`. */
export function baseName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

/** Hands `text` to the browser as a markdown file called `fileName`. */
export function saveTextFile(fileName: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: MARKDOWN_TYPE }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    URL.revokeObjectURL(url);
  }
}
