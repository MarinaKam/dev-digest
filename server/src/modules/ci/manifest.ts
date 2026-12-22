import { stringify } from 'yaml';
import { AgentManifest } from '@devdigest/shared';
import type { AgentManifestInput } from '@devdigest/shared';

/**
 * Pure manifest generator: builds an `AgentManifest` from an agent's config
 * fields + its linked skills (already resolved to slugs by the caller — T5
 * owns skill-slug resolution/collision handling), and serializes it to YAML.
 *
 * The `yaml` library serializes it, so long prompts become block scalars and
 * the text round-trips through the runner's parser (`agent-runner/src/manifest.ts`
 * uses `parse` from the same library).
 */

/** The subset of the `Agent` DTO needed to build a manifest. */
export interface AgentManifestSource {
  name: string;
  provider: AgentManifestInput['provider'];
  model: string;
  system_prompt: string;
  strategy: AgentManifestInput['strategy'];
  ci_fail_on: AgentManifestInput['ci_fail_on'];
}

/**
 * Build (and validate) an `AgentManifest` from the agent's config + its
 * linked skills, already resolved to slugs. Throws if `agent` is somehow
 * malformed — callers own validating the agent DTO before export.
 */
export function buildAgentManifest(agent: AgentManifestSource, skillSlugs: string[]): AgentManifest {
  const input: AgentManifestInput = {
    name: agent.name,
    provider: agent.provider,
    model: agent.model,
    system_prompt: agent.system_prompt,
    skills: skillSlugs,
    strategy: agent.strategy,
    ci_fail_on: agent.ci_fail_on,
  };
  return AgentManifest.parse(input);
}

/**
 * Serialize a validated `AgentManifest` to deterministic YAML text: the key
 * order is fixed here, multi-line strings become block literals, and
 * `lineWidth: 0` turns off folding so one prompt line stays one file line.
 */
export function serializeAgentManifestYaml(manifest: AgentManifest): string {
  return stringify(
    {
      name: manifest.name,
      provider: manifest.provider,
      model: manifest.model,
      system_prompt: manifest.system_prompt,
      skills: manifest.skills,
      strategy: manifest.strategy,
      ci_fail_on: manifest.ci_fail_on,
    },
    { lineWidth: 0 },
  );
}

/** Build the manifest and serialize it to YAML text in one call. */
export function buildAgentManifestYaml(agent: AgentManifestSource, skillSlugs: string[]): string {
  return serializeAgentManifestYaml(buildAgentManifest(agent, skillSlugs));
}
