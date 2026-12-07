/**
 * repo-intel — pure helpers for the onboarding reads: line-based manifest
 * parsers and path aggregates. No I/O, no dependency. A malformed or empty
 * input returns empty lists; nothing here throws.
 */
import { REPO_FACTS_FOLDER_DEPTH } from './constants.js';
import type { IndexPartialReason } from './types.js';

/** What one manifest tells about the project. */
export interface ManifestFacts {
  dependencies: string[];
  /** Runnable commands (`npm run dev`, `make test`). */
  commands: string[];
}

function empty(): ManifestFacts {
  return { dependencies: [], commands: [] };
}

/** Distinct values, first occurrence wins. */
function unique(values: string[]): string[] {
  return [...new Set(values)];
}

/** Package name at the start of a requirement string (`requests>=2` → `requests`). */
function requirementName(spec: string): string | null {
  return /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)/.exec(spec)?.[1] ?? null;
}

function stripHashComment(line: string): string {
  const i = line.indexOf('#');
  return i >= 0 ? line.slice(0, i) : line;
}

// --- package.json -------------------------------------------------------------

export function parsePackageJson(text: string): ManifestFacts {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return empty();
  }
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return empty();
  const obj = json as Record<string, unknown>;
  const keys = (v: unknown): string[] =>
    typeof v === 'object' && v !== null && !Array.isArray(v) ? Object.keys(v) : [];
  return {
    dependencies: unique([...keys(obj.dependencies), ...keys(obj.devDependencies)]),
    commands: keys(obj.scripts).map((name) => `npm run ${name}`),
  };
}

// --- Python -------------------------------------------------------------------

export function parsePyproject(text: string): ManifestFacts {
  const deps: string[] = [];
  let section = '';
  let inArray = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = stripHashComment(raw).trim();
    if (!line) continue;
    const header = /^\[([^\]]+)\]$/.exec(line);
    if (header) {
      section = (header[1] ?? '').trim();
      inArray = false;
      continue;
    }
    const poetry =
      section === 'tool.poetry.dependencies' ||
      section === 'tool.poetry.dev-dependencies' ||
      /^tool\.poetry\.group\.[^.]+\.dependencies$/.test(section);
    if (poetry) {
      const m = /^([A-Za-z0-9][A-Za-z0-9._-]*)\s*=/.exec(line);
      const key = m?.[1];
      if (key && key.toLowerCase() !== 'python') deps.push(key);
      continue;
    }
    if (section !== 'project' && section !== 'project.optional-dependencies') continue;
    if (!inArray) {
      if (!/^(dependencies|[A-Za-z0-9_-]+)\s*=\s*\[/.test(line)) continue;
      if (section === 'project' && !line.startsWith('dependencies')) continue;
      inArray = true;
    }
    for (const q of line.matchAll(/"([^"]+)"|'([^']+)'/g)) {
      const name = requirementName(q[1] ?? q[2] ?? '');
      if (name) deps.push(name);
    }
    if (line.includes(']')) inArray = false;
  }
  return { dependencies: unique(deps), commands: [] };
}

export function parseRequirements(text: string): ManifestFacts {
  const deps: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = stripHashComment(raw).trim();
    if (!line || line.startsWith('-')) continue;
    const name = requirementName(line);
    if (name) deps.push(name);
  }
  return { dependencies: unique(deps), commands: [] };
}

// --- Go -----------------------------------------------------------------------

export function parseGoMod(text: string): ManifestFacts {
  const deps: string[] = [];
  let inBlock = false;
  for (const raw of text.split(/\r?\n/)) {
    const indirect = raw.includes('// indirect');
    const line = raw.replace(/\/\/.*$/, '').trim();
    if (!line) continue;
    if (inBlock) {
      if (line === ')') {
        inBlock = false;
        continue;
      }
      const name = line.split(/\s+/)[0];
      if (name && !indirect) deps.push(name);
      continue;
    }
    if (/^require\s*\($/.test(line)) {
      inBlock = true;
      continue;
    }
    const single = /^require\s+(\S+)\s+\S+/.exec(line)?.[1];
    if (single && !indirect) deps.push(single);
  }
  return { dependencies: unique(deps), commands: [] };
}

// --- Rust ---------------------------------------------------------------------

export function parseCargoToml(text: string): ManifestFacts {
  const deps: string[] = [];
  let inDeps = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = stripHashComment(raw).trim();
    if (!line) continue;
    const header = /^\[([^\]]+)\]$/.exec(line);
    if (header) {
      const name = (header[1] ?? '').trim();
      inDeps = /^(workspace\.)?(dev-|build-)?dependencies$/.test(name);
      const table = /^(?:workspace\.)?(?:dev-|build-)?dependencies\.([A-Za-z0-9_-]+)$/.exec(name);
      if (table?.[1]) deps.push(table[1]);
      continue;
    }
    if (!inDeps) continue;
    const key = /^([A-Za-z0-9][A-Za-z0-9_-]*)\s*=/.exec(line)?.[1];
    if (key) deps.push(key);
  }
  return { dependencies: unique(deps), commands: [] };
}

// --- Maven --------------------------------------------------------------------

/** `artifactId` of every `<dependency>` block (not plugins, not the parent). */
export function parsePomXml(text: string): ManifestFacts {
  const deps: string[] = [];
  let inDependency = false;
  for (const line of text.split(/\r?\n/)) {
    if (line.includes('<dependency>')) inDependency = true;
    if (inDependency) {
      const id = /<artifactId>\s*([^<\s]+)\s*<\/artifactId>/.exec(line)?.[1];
      if (id) deps.push(id);
    }
    if (line.includes('</dependency>')) inDependency = false;
  }
  return { dependencies: unique(deps), commands: [] };
}

// --- Docker / Make ------------------------------------------------------------

/** Service names of a compose file → `docker compose up <service>`. */
export function parseCompose(text: string): ManifestFacts {
  const commands: string[] = [];
  let inServices = false;
  let childIndent = -1;
  for (const raw of text.split(/\r?\n/)) {
    const line = stripHashComment(raw).replace(/\s+$/, '');
    if (!line.trim()) continue;
    const indent = line.length - line.trimStart().length;
    if (indent === 0) {
      inServices = /^services\s*:\s*$/.test(line);
      childIndent = -1;
      continue;
    }
    if (!inServices) continue;
    if (childIndent < 0) childIndent = indent;
    if (indent !== childIndent) continue;
    const service = /^\s+["']?([A-Za-z0-9][A-Za-z0-9._-]*)["']?\s*:\s*$/.exec(line)?.[1];
    if (service) commands.push(`docker compose up ${service}`);
  }
  return { dependencies: [], commands: unique(commands) };
}

/** Targets of a Makefile → `make <target>`. Pattern rules, variables and dot targets are skipped. */
export function parseMakefile(text: string): ManifestFacts {
  const commands: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const target = /^([A-Za-z0-9][A-Za-z0-9._-]*)\s*:(?![=:])/.exec(line)?.[1];
    if (target) commands.push(`make ${target}`);
  }
  return { dependencies: [], commands: unique(commands) };
}

/** A Dockerfile is a fact by its presence only; its content is not read for details. */
export function dockerfileFacts(text: string): { present: boolean } {
  return { present: /^\s*FROM\s+\S+/im.test(text) };
}

// --- Path aggregates ----------------------------------------------------------

const LANGUAGE_BY_EXT: Record<string, string> = {
  '.ts': 'TypeScript',
  '.tsx': 'TypeScript',
  '.js': 'JavaScript',
  '.jsx': 'JavaScript',
  '.mjs': 'JavaScript',
  '.cjs': 'JavaScript',
  '.py': 'Python',
  '.go': 'Go',
  '.rs': 'Rust',
  '.java': 'Java',
  '.kt': 'Kotlin',
  '.rb': 'Ruby',
  '.php': 'PHP',
  '.cs': 'C#',
};

/** File counts per language by extension, most files first, ties by name. */
export function languagesByExtension(paths: string[]): Array<{ name: string; files: number }> {
  const counts = new Map<string, number>();
  for (const p of paths) {
    const dot = p.lastIndexOf('.');
    if (dot < 0 || p.lastIndexOf('/') > dot) continue;
    const name = LANGUAGE_BY_EXT[p.slice(dot).toLowerCase()];
    if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts]
    .map(([name, files]) => ({ name, files }))
    .sort((a, b) => b.files - a.files || a.name.localeCompare(b.name));
}

/** File counts per folder, cut at `depth` segments (`src/modules/x/a.ts` → `src/modules`). Root files are skipped. */
export function foldersWithCounts(
  paths: string[],
  depth: number = REPO_FACTS_FOLDER_DEPTH,
): Array<{ path: string; files: number }> {
  const counts = new Map<string, number>();
  for (const p of paths) {
    const dirs = p.split('/').slice(0, -1);
    if (dirs.length === 0) continue;
    const folder = dirs.slice(0, depth).join('/');
    counts.set(folder, (counts.get(folder) ?? 0) + 1);
  }
  return [...counts]
    .map(([path, files]) => ({ path, files }))
    .sort((a, b) => b.files - a.files || a.path.localeCompare(b.path));
}

/** Why an index is partial, from the stats the pipeline stored. `undefined` when nothing says so. */
export function partialReasonFromStats(
  stats: Record<string, unknown>,
): IndexPartialReason | undefined {
  if (stats.softBudgetReached === true) return 'soft_budget';
  if (typeof stats.graphFailed === 'string' && stats.graphFailed) return 'graph_failed';
  if (Array.isArray(stats.parseDegraded) && stats.parseDegraded.length > 0) return 'parse_errors';
  if (stats.reason === 'no_files') return 'no_files';
  return undefined;
}
