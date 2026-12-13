import { z } from 'zod';
import type { LLMProvider } from '@devdigest/shared';

export const DiffSummary = z.object({
  title: z.string(),
  risk: z.enum(['low', 'medium', 'high']),
  files: z.array(z.string()),
});
export type DiffSummary = z.infer<typeof DiffSummary>;

export async function summarizeDiff(
  llm: LLMProvider,
  model: string,
  diff: string,
): Promise<DiffSummary> {
  if (diff.trim() === '') {
    return { title: 'No changes', risk: 'low', files: [] };
  }
  const result = await llm.completeStructured({
    model,
    schema: DiffSummary,
    schemaName: 'DiffSummary',
    messages: [
      { role: 'system', content: 'Summarize the diff for a reviewer.' },
      { role: 'user', content: diff },
    ],
  });
  return { ...result.data, files: [...new Set(result.data.files)].sort() };
}
