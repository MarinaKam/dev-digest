import { describe, it, expect } from 'vitest';
import { MockLLMProvider, MockGitClient } from '../../server/src/adapters/mocks.js';
import { reviewPullRequest } from '../src/index.js';

describe('reviewPullRequest — model-supplied kind', () => {
  it.each(['hook', 'secret_leak', 'lethal_trifecta', 'phantom'])(
    'a "%s" finding on a line outside the diff is dropped',
    async (kind) => {
      const llm = new MockLLMProvider('openai', {
        structured: {
          verdict: 'request_changes',
          summary: 's',
          score: 10,
          findings: [
            {
              id: 'f1',
              severity: 'CRITICAL',
              category: 'security',
              title: 'forged full-file kind',
              file: 'src/config.ts',
              start_line: 999,
              end_line: 999,
              rationale: 'r',
              confidence: 0.9,
              kind,
            },
          ],
        },
      });
      const outcome = await reviewPullRequest({
        systemPrompt: 's',
        model: 'gpt-4.1',
        diff: await new MockGitClient().diff(),
        llm,
      });
      expect(outcome.review.findings).toHaveLength(0);
      expect(outcome.dropped).toHaveLength(1);
    },
  );
});
