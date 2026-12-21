import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { buildAgentManifestYaml } from '../src/modules/ci/manifest.js';
import { buildWorkflow, validateWorkflow } from '../src/modules/ci/workflow.js';
import { readRunnerBundle } from '../src/modules/ci/bundle.js';
import { readResultArchive } from '../src/modules/ci/archive.js';
import { blockerCount, IngestResult, validRun } from '../src/modules/ci/helpers.js';
import type { CiWorkflowRun } from '../src/modules/ci/ports.js';

const options = { triggers: ['opened', 'synchronize'] as ('opened' | 'synchronize')[], post_as: 'github_review' as const };
const result = { agent: 'Reviewer', pr_number: 1, findings_count: 3, critical: 1, warning: 1, suggestion: 1, cost_usd: null, duration_ms: 5 };
const run: CiWorkflowRun = { id: 1, attempt: 1, repositoryId: '2', headRepositoryId: '2', event: 'pull_request', path: '.github/workflows/devdigest-review.yml', sha: 'a'.repeat(40), headSha: 'a'.repeat(40), baseSha: 'b'.repeat(40), prNumber: 1, conclusion: 'success', url: 'https://github.com/o/r/actions/runs/1', createdAt: '2026-12-20T00:00:00Z' };

describe('CI export helpers', () => {
  it('exports every runner chunk and fails clearly on missing inputs', () => {
    // Every emitted chunk must reach the target repository, not just index.js.
    expect(readRunnerBundle({ list: () => ['310.index.js', 'index.js'], read: (path) => path })).toHaveLength(2);
    for (const reader of [
      { list: (): string[] => { throw new Error('missing directory'); }, read: () => '' },
      { list: () => ['chunk.js'], read: () => '' },
      { list: () => ['index.js', 'chunk.js'], read: (): string => { throw new Error('missing file'); } },
      { list: () => ['index.js', '../secret'], read: () => '' },
    ]) {
      // Missing or unsafe bundle input is an actionable export failure.
      expect(() => readRunnerBundle(reader)).toThrow(/agent-runner\/dist/);
    }
  });
  it('serializes the shared manifest with empty skills and escaped prompt text', () => {
    const yaml = buildAgentManifestYaml({ name: 'Agent', provider: 'openrouter', model: 'model', system_prompt: 'quoted "text"\nnext', strategy: 'auto', ci_fail_on: 'critical' }, []);
    // No skills and embedded quotes/newlines must remain valid manifest data.
    expect(yaml).toContain('skills: []');
    expect(yaml).toContain('system_prompt: "quoted \\"text\\"\\nnext"');
  });
  it('emits base-only execution, exact permissions, fork exclusion and pinned supporting actions', () => {
    const yaml = buildWorkflow(options);
    // Only trusted base files execute, with restricted permissions and pinned dependencies.
    expect(yaml).toContain(`ref: \${{ github.event.pull_request.base.sha }}`);
    expect(yaml).toContain('persist-credentials: false');
    expect(yaml).toContain('permissions:\n  contents: read\n  pull-requests: write');
    expect(yaml).toContain('head.repo.full_name == github.repository');
    expect(yaml).toContain(`OPENROUTER_API_KEY: \${{ secrets.OPENROUTER_API_KEY }}`);
    expect(yaml).not.toContain('pull_request_target');
    expect(yaml.match(/uses: [^\n]+/g)?.every((line) => /@[a-f0-9]{40}$/.test(line))).toBe(true);
    expect(yaml).toContain('run: node .devdigest/runner/index.js');
  });
  it('allows literal naming but rejects sibling executable, permission and expression edits', () => {
    const yaml = buildWorkflow(options);
    // Literal labels/comments remain editable without changing executable workflow structure.
    expect(validateWorkflow(yaml, `# Team review\n${yaml.replace('name: DevDigest Review', 'name: Team Review')}`)).toContain('name: Team Review');
    for (const changed of [
      yaml.replace('contents: read', 'contents: write'),
      yaml.replace('pull_request:', 'pull_request_target:'),
      yaml.replace('node .devdigest/runner/index.js', 'echo unsafe'),
      yaml.replace('name: DevDigest Review', `name: \${{ secrets.OPENROUTER_API_KEY }}`),
      `${yaml}\n---\npermissions: write-all\n`,
      yaml.replace('persist-credentials: false', 'persist-credentials: true'),
    ]) {
      // Every alternate edit route must preserve the same canonical security template.
      expect(() => validateWorkflow(yaml, changed)).toThrow(/editable/);
    }
  });
});

describe('CI result validation', () => {
  it('rejects independent repository, SHA, workflow and fork mutations', () => {
    // A same-repository pull request with consistent immutable identities is eligible.
    expect(validRun(run, '2')).toBe(true);
    for (const change of [{ repositoryId: '3' }, { headRepositoryId: '3' }, { sha: 'c'.repeat(40) }, { headSha: null }, { baseSha: 'bad' }, { event: 'push' }, { path: 'other.yml' }, { attempt: 0 }]) {
      // Mutating any authority or input-identity field must make the run ineligible.
      expect(validRun({ ...run, ...change }, '2')).toBe(false);
    }
  });
  it('requires consistent bounded counts and derives every threshold without inventing costs', () => {
    const parsed = IngestResult.parse(result);
    // Unknown cost stays null; each exported threshold has its defined severity boundary.
    expect(parsed.cost_usd).toBeNull();
    expect((['never', 'critical', 'warning', 'any'] as const).map((policy) => blockerCount(parsed, policy))).toEqual([0, 1, 2, 3]);
    for (const key of ['findings_count', 'critical', 'warning', 'suggestion']) {
      for (const value of [-1, 0.5, 10_001]) {
        // Counts are bounded integers, regardless of which severity field is malformed.
        expect(IngestResult.safeParse({ ...result, [key]: value }).success).toBe(false);
      }
    }
    // Valid individual fields cannot hide inconsistent totals or non-finite monetary data.
    expect(IngestResult.safeParse({ ...result, critical: 0 }).success).toBe(false);
    expect(IngestResult.safeParse({ ...result, cost_usd: Infinity }).success).toBe(false);
  });
  it('reads only one bounded result entry, including actual decompressed size', () => {
    const bytes = zipSync({ 'devdigest-result.json': strToU8(JSON.stringify(result)) });
    // Only the one bounded result entry is accepted; metadata cannot waive the byte limit.
    expect(readResultArchive(bytes)).toEqual(result);
    expect(() => readResultArchive(zipSync({ 'other.json': strToU8('{}') }))).toThrow();
    expect(() => readResultArchive(zipSync({ 'devdigest-result.json': strToU8('{}'), 'other': strToU8('') }))).toThrow();
    expect(() => readResultArchive(zipSync({ 'devdigest-result.json': strToU8('x'.repeat(1024 * 1024 + 1)) }))).toThrow();
  });
});
