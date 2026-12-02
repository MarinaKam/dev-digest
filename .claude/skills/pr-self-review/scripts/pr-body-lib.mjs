// Pure edits of a pull request description: fill a placeholder line, or replace one
// "## " section. The CLIs (pr-body.mjs, pr-cost.mjs --fill) read the current body with
// `gh pr view` first, so text the user added by hand (a dragged-in video) is kept.

const lines = (text) => String(text ?? '').replace(/\r\n/g, '\n').split('\n');

/**
 * Replaces the line that holds only `placeholder` with `value`. Exactly one such line must
 * exist: none means it was filled already or the template changed, two means the target
 * is ambiguous. Both are errors, so nothing is overwritten by guess.
 */
export function fillPlaceholder(body, placeholder, value) {
  if (!placeholder || /\s/.test(placeholder)) throw new Error('the placeholder must be one word');
  const all = lines(body);
  const at = all.flatMap((line, i) => (line.trim() === placeholder ? [i] : []));
  if (at.length === 0) throw new Error(`no line "${placeholder}" in the description (filled already?)`);
  if (at.length > 1) throw new Error(`"${placeholder}" appears on ${at.length} lines; fill it by hand`);
  return all.with(at[0], String(value).replace(/\n+$/, '')).join('\n');
}

/**
 * Replaces the section that starts with the line `## <title>` up to the next "## " heading
 * (or the end) with `section`, which carries its own heading. A missing section is appended.
 */
export function replaceSection(body, title, section) {
  const all = lines(body);
  const heading = `## ${title}`;
  const start = all.findIndex((line) => line.trim() === heading);
  const text = String(section).replace(/\n+$/, '');
  if (start < 0) return `${all.join('\n').replace(/\n+$/, '')}\n\n${text}\n`;
  const next = all.findIndex((line, i) => i > start && line.startsWith('## '));
  const rest = next < 0 ? [] : ['', ...all.slice(next)];
  return [...all.slice(0, start), ...lines(text), ...rest].join('\n');
}
