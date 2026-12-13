/**
 * The extraction call turns reasoning off: the answer quotes sampled files, so
 * hidden reasoning tokens only add cost.
 */
import { describe, expect, it } from 'vitest';
import { MockLLMProvider } from '../src/adapters/mocks.js';
import type { Container } from '../src/platform/container.js';
import { ConventionsService } from '../src/modules/conventions/service.js';

const repo = { id: 'r1', owner: 'acme', name: 'api', fullName: 'acme/api', clonePath: '/clone' };

describe('conventions extraction request', () => {
  it('sends reasoning effort none', async () => {
    const llm = new MockLLMProvider('openai', { structured: { conventions: [] } });
    const container = {
      db: undefined,
      featureModelOverride: async () => ({ provider: 'openai', model: 'gpt-4.1-mini' }),
      secrets: { get: async () => 'key' },
      llm: async () => llm,
    } as unknown as Container;
    const service = new ConventionsService(container);
    const internals = service as unknown as {
      sampleFiles: unknown;
      repo: unknown;
      runExtraction(ws: string, r: typeof repo, s: 'top'): Promise<void>;
    };
    internals.sampleFiles = async () => ({ files: [{ path: 'a.ts', text: 'x' }], sha: null });
    internals.repo = { saveRun: async () => undefined };
    await internals.runExtraction('ws', repo, 'top');
    const req = llm.calls.find((c) => c.method === 'completeStructured')?.req as { reasoning?: unknown };
    expect(req.reasoning).toEqual({ effort: 'none' });
  });
});
