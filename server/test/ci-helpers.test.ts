import { describe, expect, it, vi } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { parse as parseYaml } from 'yaml';
import { AgentManifest } from '@devdigest/shared';
import { buildAgentManifestYaml } from '../src/modules/ci/manifest.js';
import { buildWorkflow, validateWorkflow } from '../src/modules/ci/workflow.js';
import { readRunnerBundle } from '../src/modules/ci/bundle.js';
import { readResultArchive } from '../src/modules/ci/archive.js';
import { blockerCount, IngestResult, validRun } from '../src/modules/ci/helpers.js';
import type { CiWorkflowRun } from '../src/modules/ci/ports.js';
import { CiService } from '../src/modules/ci/service.js';
import type { Container } from '../src/platform/container.js';
import { BadRequestError } from '../src/platform/errors.js';

const options = { triggers: ['opened', 'synchronize'] as ('opened' | 'synchronize')[], post_as: 'github_review' as const };
const result = { agent: 'Reviewer', pr_number: 1, findings_count: 3, critical: 1, warning: 1, suggestion: 1, cost_usd: null, duration_ms: 5 };
const run: CiWorkflowRun = { id: 1, attempt: 1, repositoryId: '2', headRepositoryId: '2', event: 'pull_request', path: '.github/workflows/devdigest-review.yml', sha: 'a'.repeat(40), headSha: 'a'.repeat(40), baseSha: 'b'.repeat(40), prNumber: 1, conclusion: 'success', url: 'https://github.com/o/r/actions/runs/1', createdAt: '2026-12-20T00:00:00Z' };

describe('CI export helpers', () => {
  it('rejects hidden separators and every non-printable ASCII byte in overrides', () => {
    const yaml = buildWorkflow(options);
    const forbidden = [
      ...Array.from({ length: 32 }, (_, code) => String.fromCharCode(code)).filter((char) => char !== '\n'),
      ...Array.from({ length: 33 }, (_, index) => String.fromCharCode(127 + index)),
      '\u2028', '\u2029', '\ufeff', 'é', '😀',
    ];
    for (const char of forbidden) {
      for (const override of [`# comment${char}permissions: write-all\n${yaml}`, `${yaml}${char}`, yaml.replaceAll('\n', `${char}\n`)]) {
        // Hidden lines, trailing bytes and alternate line endings all fail the same boundary.
        expect(() => validateWorkflow(yaml, override)).toThrow(BadRequestError);
      }
    }
    // Printable punctuation in comments and LF newlines remain supported verbatim.
    const printable = Array.from({ length: 95 }, (_, index) => String.fromCharCode(32 + index)).join('');
    const allowed = `# ${printable}\n${yaml}`;
    // The whitelist must not normalize or discard accepted edits.
    expect(validateWorkflow(yaml, allowed)).toBe(allowed);
  });

  it.each(['files', 'open_pr'] as const)('rejects separator smuggling before the %s export consumer', async (action) => {
    const ciGithub = vi.fn();
    const runnerBundle = { list: () => ['index.js'], read: () => '// runner fixture' };
    const service = new CiService({
      agentsRepo: {
        getById: async () => ({ name: 'Reviewer', provider: 'openrouter', model: 'test/model', systemPrompt: 'Review', strategy: 'auto', ciFailOn: 'critical' }),
        promptSkills: async () => [],
      },
      runnerBundle, ciGithub,
    } as unknown as Container);
    const input = { ...options, repo: 'acme/api', target: 'gha' as const, action: 'files' as const };
    const canonical = buildWorkflow(options);
    const workflow = `# Team review\n${canonical}`;
    const preview = await service.exportCi('workspace', 'agent', { ...input, workflow_override: workflow });
    // The downloadable artifact retains the exact validated workflow bytes.
    expect(preview.files.find((file) => file.path === '.github/workflows/devdigest-review.yml')?.contents).toBe(workflow);
    for (const separator of ['\r', '\u0085', '\u2028', '\u2029', '\u000b']) {
      // Even an accepted preview cannot authorize changed text containing a hidden line.
      await expect(service.exportCi('workspace', 'agent', {
        ...input, action, preview_revision: preview.preview_revision,
        workflow_override: `# comment${separator}permissions: write-all\n${canonical}`,
      })).rejects.toMatchObject({ code: 'bad_request', statusCode: 400 });
    }
    // Invalid text never reaches GitHub or installation persistence on either entry path.
    expect(ciGithub).not.toHaveBeenCalled();
  });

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
  it('serializes a multi-line prompt as a readable block scalar, in a fixed key order', () => {
    const yaml = buildAgentManifestYaml({ name: 'Agent', provider: 'openrouter', model: 'model', system_prompt: 'quoted "text"\nnext', strategy: 'auto', ci_fail_on: 'critical' }, []);
    // The prompt stays readable in the exported file: real lines, no escaped quotes or \n.
    expect(yaml).toBe('name: Agent\nprovider: openrouter\nmodel: model\nsystem_prompt: |-\n  quoted "text"\n  next\nskills: []\nstrategy: auto\nci_fail_on: critical\n');
  });
  it('round-trips every awkward prompt and name through a YAML parser unchanged', () => {
    const longLine = `${'x'.repeat(300)} ${'y'.repeat(300)}`;
    const prompts = [
      'You are a reviewer.\n\n## Rules\n- one: two\n- "quoted" # not a comment\n\n```ts\nconst a = 1;\n```\n',
      '  leading spaces\nnext', 'trailing spaces   \nnext  ', 'crlf\r\nline', longLine, '\n\nstarts blank\n\n\n',
      'tab\tinside\n\tindented', '---\ndoc marker\n...', 'true', '123', ' ', 'emoji 🚀\nукраїнська', 'line\n# hash\n: colon',
    ];
    for (const system_prompt of prompts) {
      const source = { name: 'Agent: #1', provider: 'openrouter' as const, model: '123', system_prompt, strategy: 'auto' as const, ci_fail_on: 'critical' as const };
      const yaml = buildAgentManifestYaml(source, ['sql-injection', 'null']);
      // What the runner parses in CI is exactly what the studio exported, whatever the text holds.
      expect(AgentManifest.parse(parseYaml(yaml))).toEqual({ ...source, skills: ['sql-injection', 'null'] });
    }
    // A long line is never folded: one prompt line stays one line of the file.
    expect(buildAgentManifestYaml({ name: 'A', provider: 'openrouter', model: 'm', system_prompt: longLine, strategy: 'auto', ci_fail_on: 'critical' }, [])).toContain(`system_prompt: ${longLine}\n`);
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
