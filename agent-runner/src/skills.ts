import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { PromptSkill } from '@devdigest/reviewer-core';
import { RunnerError } from './errors.js';

/**
 * Loads the checked-in `.devdigest/skills/<slug>.md` bodies referenced by the
 * manifest's `skills` slugs, in order, as resolved `PromptSkill` values.
 * CI exports contain no version or description metadata, so use version 1
 * and an empty description with the slug as the name and the loaded body.
 */
export function loadSkillBodies(
  devdigestDir: string,
  slugs: readonly string[],
  readFile: typeof readFileSync = readFileSync,
): PromptSkill[] {
  return slugs.map((slug) => {
    const skillPath = path.join(devdigestDir, 'skills', `${slug}.md`);
    try {
      return {
        name: slug,
        version: 1,
        description: '',
        body: readFile(skillPath, 'utf8') as unknown as string,
      };
    } catch (err) {
      throw new RunnerError(
        `Skill file for slug '${slug}' not found at ${skillPath}: ${(err as Error).message}`,
      );
    }
  });
}
