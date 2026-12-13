import type { ChatMessage } from '@devdigest/shared';
import { wrapUntrusted } from '../../platform/prompt.js';
import { renderPrompt } from '../../platform/prompts.js';
import { factLists } from './helpers.js';
import type { OnboardingFacts } from './types.js';

/** The system rules, loaded from `src/prompts/onboarding.system.md`. */
export function loadOnboardingSystem(): Promise<string> {
  return renderPrompt('onboarding.system.md', {});
}

/** The one request of a generation: system rules plus every fact list in an untrusted block. */
export async function buildOnboardingMessages(
  repoFullName: string,
  facts: OnboardingFacts,
): Promise<ChatMessage[]> {
  const blocks = factLists(facts)
    .filter((l) => l.text.length > 0)
    .map((l) => wrapUntrusted(`facts:${l.label}`, l.text));
  const user = [
    `Repository: ${repoFullName}`,
    `Index: ${facts.index.status}, ${facts.index.filesIndexed} files indexed`,
    '',
    ...blocks,
    '',
    'Return the onboarding tour as JSON in the requested schema.',
  ].join('\n');
  return [
    { role: 'system', content: await loadOnboardingSystem() },
    { role: 'user', content: user },
  ];
}
