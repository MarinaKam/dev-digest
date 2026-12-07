/**
 * Pure manifest parsers + path aggregates behind `getRepoFacts`. Line-based,
 * no I/O: a malformed input gives empty lists, never a throw.
 */
import { describe, it, expect } from 'vitest';
import {
  dockerfileFacts,
  foldersWithCounts,
  languagesByExtension,
  parseCargoToml,
  parseCompose,
  parseGoMod,
  parseMakefile,
  parsePackageJson,
  parsePomXml,
  parsePyproject,
  parseRequirements,
  partialReasonFromStats,
} from '../src/modules/repo-intel/helpers.js';

const NONE = { dependencies: [], commands: [] };

describe('parsePackageJson', () => {
  it('reads dependency names and turns scripts into npm run commands', () => {
    const text = JSON.stringify({
      dependencies: { fastify: '^5', zod: '^3' },
      devDependencies: { vitest: '^2', zod: '^3' },
      scripts: { dev: 'tsx watch', test: 'vitest' },
    });
    expect(parsePackageJson(text)).toEqual({
      dependencies: ['fastify', 'zod', 'vitest'],
      commands: ['npm run dev', 'npm run test'],
    });
  });
  it('returns empty lists for malformed or non-object input', () => {
    expect(parsePackageJson('{ not json')).toEqual(NONE);
    expect(parsePackageJson('[1,2]')).toEqual(NONE);
    expect(parsePackageJson('')).toEqual(NONE);
  });
});

describe('parsePyproject', () => {
  it('reads PEP 621 dependencies, single and multi line', () => {
    const text = [
      '[project]',
      'name = "x"',
      'dependencies = [',
      '  "requests>=2.0",',
      "  'pydantic[email]~=2',",
      ']',
      '[tool.other]',
      'dependencies = ["ignored"]',
    ].join('\n');
    expect(parsePyproject(text).dependencies).toEqual(['requests', 'pydantic']);
    expect(parsePyproject('[project]\ndependencies = ["a", "b>1"]').dependencies).toEqual(['a', 'b']);
  });
  it('reads poetry dependencies without python', () => {
    const text = '[tool.poetry.dependencies]\npython = "^3.11"\nflask = "^3"\n';
    expect(parsePyproject(text).dependencies).toEqual(['flask']);
  });
  it('returns empty for garbage', () => {
    expect(parsePyproject('\u0000\u0001 = = [')).toEqual(NONE);
  });
});

describe('parseRequirements', () => {
  it('reads names, skipping comments, options and blanks', () => {
    const text = '# deps\nflask==2.0\n\n-r other.txt\nrequests>=2  # http\n';
    expect(parseRequirements(text).dependencies).toEqual(['flask', 'requests']);
  });
  it('empty input → empty', () => {
    expect(parseRequirements('')).toEqual(NONE);
  });
});

describe('parseGoMod', () => {
  it('reads block and single requires, skipping indirect ones', () => {
    const text = [
      'module x',
      'require github.com/a/one v1.0.0',
      'require (',
      '  github.com/b/two v1.2.3',
      '  github.com/c/three v0.1.0 // indirect',
      ')',
    ].join('\n');
    expect(parseGoMod(text).dependencies).toEqual(['github.com/a/one', 'github.com/b/two']);
  });
  it('malformed → empty', () => {
    expect(parseGoMod('require (')).toEqual(NONE);
  });
});

describe('parseCargoToml', () => {
  it('reads dependency tables and inline table headers', () => {
    const text = [
      '[package]',
      'name = "x"',
      '[dependencies]',
      'serde = "1"',
      'tokio = { version = "1" }',
      '[dev-dependencies]',
      'insta = "1"',
      '[dependencies.clap]',
      'version = "4"',
    ].join('\n');
    expect(parseCargoToml(text).dependencies).toEqual(['serde', 'tokio', 'insta', 'clap']);
  });
  it('malformed → empty', () => {
    expect(parseCargoToml('[[[')).toEqual(NONE);
  });
});

describe('parsePomXml', () => {
  it('reads artifactIds of dependencies only', () => {
    const text = [
      '<project>',
      '  <artifactId>my-app</artifactId>',
      '  <parent><artifactId>parent</artifactId></parent>',
      '  <dependencies>',
      '    <dependency>',
      '      <groupId>g</groupId>',
      '      <artifactId>spring-core</artifactId>',
      '    </dependency>',
      '    <dependency><artifactId>junit</artifactId></dependency>',
      '  </dependencies>',
      '</project>',
    ].join('\n');
    expect(parsePomXml(text).dependencies).toEqual(['spring-core', 'junit']);
  });
  it('unclosed or garbage input → empty / no throw', () => {
    expect(parsePomXml('<dependency>')).toEqual(NONE);
    expect(parsePomXml('<<<>>>')).toEqual(NONE);
  });
});

describe('parseCompose', () => {
  it('turns service names into docker compose up commands', () => {
    const text = [
      'name: demo',
      'services:',
      '  db:',
      '    image: postgres',
      '    ports:',
      '      - "5432:5432"',
      '  api:',
      '    build: .',
      'volumes:',
      '  data:',
    ].join('\n');
    expect(parseCompose(text).commands).toEqual(['docker compose up db', 'docker compose up api']);
  });
  it('no services → empty', () => {
    expect(parseCompose('version: "3"\n')).toEqual(NONE);
    expect(parseCompose('services: [')).toEqual(NONE);
  });
});

describe('parseMakefile', () => {
  it('turns targets into make commands, skipping variables and dot targets', () => {
    const text = ['CC := gcc', '.PHONY: build test', 'build: deps', '\tgo build', 'test:', '%.o: %.c', 'X = y'].join('\n');
    expect(parseMakefile(text).commands).toEqual(['make build', 'make test']);
  });
  it('empty → empty', () => {
    expect(parseMakefile('')).toEqual(NONE);
  });
});

describe('dockerfileFacts', () => {
  it('reports presence only', () => {
    expect(dockerfileFacts('FROM node:22\nRUN x')).toEqual({ present: true });
    expect(dockerfileFacts('not a dockerfile')).toEqual({ present: false });
  });
});

describe('languagesByExtension / foldersWithCounts', () => {
  it('counts languages by extension, most files first', () => {
    const paths = ['a.ts', 'b.tsx', 'c.js', 'src/d.ts', 'README.md', 'Makefile', 'dir.ts/readme'];
    expect(languagesByExtension(paths)).toEqual([
      { name: 'TypeScript', files: 3 },
      { name: 'JavaScript', files: 1 },
    ]);
    expect(languagesByExtension([])).toEqual([]);
  });
  it('counts folders to depth 2, skipping root files', () => {
    const paths = ['index.ts', 'src/a.ts', 'src/modules/x/b.ts', 'src/modules/y/c.ts', 'lib/d.ts'];
    expect(foldersWithCounts(paths, 2)).toEqual([
      { path: 'src/modules', files: 2 },
      { path: 'lib', files: 1 },
      { path: 'src', files: 1 },
    ]);
  });
});

describe('partialReasonFromStats', () => {
  it('maps stats to a reason', () => {
    expect(partialReasonFromStats({ softBudgetReached: true })).toBe('soft_budget');
    expect(partialReasonFromStats({ graphFailed: 'boom' })).toBe('graph_failed');
    expect(partialReasonFromStats({ parseDegraded: [{ file: 'a', reason: 'x' }] })).toBe('parse_errors');
    expect(partialReasonFromStats({ reason: 'no_files' })).toBe('no_files');
  });
  it('is undefined for a clean index', () => {
    expect(partialReasonFromStats({ softBudgetReached: false, parseDegraded: [] })).toBeUndefined();
    expect(partialReasonFromStats({})).toBeUndefined();
  });
});
