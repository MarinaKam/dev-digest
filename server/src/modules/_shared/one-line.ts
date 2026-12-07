/** Default cap for one line of text that reaches a run-log message. */
export const ONE_LINE_MAX_TEXT = 200;

/** One line: control characters and line breaks become a space, capped at `max`. */
export function oneLine(text: string, max: number = ONE_LINE_MAX_TEXT): string {
  // \p{Cc} covers C0/C1 controls, CR and LF; \p{Zl} and \p{Zp} the Unicode line and paragraph separators.
  const flat = text.replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, ' ').replace(/ {2,}/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}
