#!/usr/bin/env bash
# PostToolUse hook (Edit|Write|MultiEdit): lint the one edited client/**/*.ts(x)
# file with Biome. Silent when the file is clean or out of scope. On a lint
# error it prints the diagnostics to stderr and exits 2, which Claude Code
# shows to the agent next to the tool result (the edit itself already ran).
set -u

input=$(cat)
file=$(printf '%s' "$input" | jq -r '.tool_input.file_path // empty' 2>/dev/null) || exit 0
root="${CLAUDE_PROJECT_DIR:-$PWD}"

case "$file" in
  "$root"/client/src/vendor/*) exit 0 ;;
  "$root"/client/*.ts | "$root"/client/*.tsx) ;;
  *) exit 0 ;;
esac
case "$file" in */node_modules/*) exit 0 ;; esac
[ -f "$file" ] || exit 0

biome="$root/client/node_modules/.bin/biome"
[ -x "$biome" ] || exit 0

rel="${file#"$root"/client/}"
out=$(cd "$root/client" && "$biome" lint --diagnostic-level=error --reporter=concise --max-diagnostics=20 "$rel" 2>&1)
[ $? -eq 0 ] && exit 0

printf 'Biome lint errors in client/%s (see biome.json):\n%s\n' "$rel" "$out" >&2
exit 2
