/**
 * Table test of the Smart Diff classifier: path → role. The rule order
 * (boilerplate → tests → wiring → docs → core) is the decision; the three
 * contested cases below are named after it.
 */
import { describe, expect, it } from 'vitest';
import { classifyFile } from '../src/modules/smart-diff/helpers.js';

describe('classifyFile', () => {
  it.each([
    // boilerplate
    ['pnpm-lock.yaml', 'boilerplate'],
    ['server/pnpm-lock.yaml', 'boilerplate'],
    ['package-lock.json', 'boilerplate'],
    ['e2e/package-lock.json', 'boilerplate'],
    ['yarn.lock', 'boilerplate'],
    ['Cargo.lock', 'boilerplate'],
    ['dist/index.js', 'boilerplate'],
    ['build/app.js', 'boilerplate'],
    ['src/__snapshots__/view.ts', 'boilerplate'],
    ['src/view.snap', 'boilerplate'],
    ['src/api.generated.ts', 'boilerplate'],
    ['public/vendor.min.js', 'boilerplate'],
    // tests
    ['src/a.test.ts', 'tests'],
    ['src/Button.test.tsx', 'tests'],
    ['server/test/reviews.it.test.ts', 'tests'],
    ['src/a.spec.ts', 'tests'],
    ['server/test/helpers/pg.ts', 'tests'],
    ['tests/fixtures.ts', 'tests'],
    ['src/__tests__/util.ts', 'tests'],
    ['e2e/flows/01-login.flow.json', 'tests'],
    // wiring
    ['server/src/modules/intent/index.ts', 'wiring'],
    ['lib/index.js', 'wiring'],
    ['client/vitest.config.ts', 'wiring'],
    ['next.config.mjs', 'wiring'],
    ['tsconfig.json', 'wiring'],
    ['server/tsconfig.build.json', 'wiring'],
    ['.eslintrc.cjs', 'wiring'],
    ['.env.example', 'wiring'],
    ['docker-compose.yml', 'wiring'],
    ['docker-compose.dev.yml', 'wiring'],
    ['.github/workflows/ci.yml', 'wiring'],
    ['.claude/settings.json', 'wiring'],
    // docs
    ['server/README.md', 'docs'],
    ['docs/plans/x.md', 'docs'],
    ['docs/diagram.png', 'docs'],
    ['README', 'docs'],
    ['CHANGELOG.txt', 'docs'],
    ['LICENSE', 'docs'],
    // core
    ['src/foo.ts', 'core'],
    ['server/src/modules/pulls/routes.ts', 'core'],
    ['client/src/index.tsx', 'core'],
    ['client/messages/en/prReview.json', 'core'],
  ])('%s → %s', (path, role) => {
    expect(classifyFile(path)).toBe(role);
  });

  it('normalises the path before matching', () => {
    expect(classifyFile('./src/a.ts')).toBe('core');
    expect(classifyFile('src\\x.test.ts')).toBe('tests');
  });

  it('root-anchored folders match only at the start of the path', () => {
    expect(classifyFile('dist/x.js')).toBe('boilerplate');
    expect(classifyFile('server/dist/x.js')).toBe('core');
    expect(classifyFile('client/docs/notes.txt')).toBe('core');
  });

  describe('contested cases: the rule order decides', () => {
    it('__tests__/__snapshots__/x.snap is boilerplate: boilerplate rules run before tests', () => {
      expect(classifyFile('__tests__/__snapshots__/x.snap')).toBe('boilerplate');
    });

    it('.claude/skills/security/SKILL.md is wiring: wiring runs before docs, markdown there drives the agent', () => {
      expect(classifyFile('.claude/skills/security/SKILL.md')).toBe('wiring');
    });

    it('e2e/README.md is tests: tests run before docs, course order kept', () => {
      expect(classifyFile('e2e/README.md')).toBe('tests');
    });
  });
});
