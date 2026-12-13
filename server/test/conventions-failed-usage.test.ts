/**
 * A paid extraction call that failed the response schema is logged with its
 * usage (log only: no scan row, no API field) before the error is thrown.
 */
import { describe, expect, it } from 'vitest';
import type { Container } from '../src/platform/container.js';
import { ConventionsService } from '../src/modules/conventions/service.js';

const repo = { id: 'r1', owner: 'acme', name: 'api', fullName: 'acme/api', clonePath: '/clone' };

async function run(thrown: Error) {
  const container = {
    db: undefined,
    featureModelOverride: async () => ({ provider: 'openai', model: 'gpt-4.1-mini' }),
    secrets: { get: async () => 'key' },
    llm: async () => ({
      completeStructured: async () => {
        throw thrown;
      },
    }),
  } as unknown as Container;
  const service = new ConventionsService(container);
  (service as unknown as { sampleFiles: unknown }).sampleFiles = async () => ({
    files: [{ path: 'a.ts', text: 'x' }],
    sha: null,
  });
  const records: { obj: Record<string, unknown>; msg?: string }[] = [];
  const sink = (obj: unknown, msg?: string) => void records.push({ obj: obj as Record<string, unknown>, msg });
  const log = { info: sink, warn: sink, error: sink, debug: sink };
  const outcome = await (
    service as unknown as {
      runExtraction(ws: string, r: typeof repo, s: 'top', l: typeof log): Promise<void>;
    }
  )
    .runExtraction('ws', repo, 'top', log)
    .then(() => null, (e: Error) => e);
  return { outcome, records };
}

describe('conventions extraction failure log', () => {
  it('logs the usage of a paid schema failure and still throws the external-service error', async () => {
    const { outcome, records } = await run(
      Object.assign(new Error('never validated'), {
        code: 'structured_output_invalid',
        tokensIn: 3000,
        tokensOut: 400,
        costUsd: 0.02,
      }),
    );
    expect(outcome?.message).toContain('The model call failed (openai/gpt-4.1-mini)');
    const failed = records.find((r) => r.msg === 'conventions: extraction failed');
    expect(failed?.obj).toMatchObject({ repoId: 'r1', tokensIn: 3000, tokensOut: 400, costUsd: 0.02 });
  });

  it('logs nothing for an error without usage', async () => {
    const { outcome, records } = await run(new Error('network down'));
    expect(outcome?.message).toContain('network down');
    expect(records).toHaveLength(0);
  });
});
