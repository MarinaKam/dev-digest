import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { API_CONTRACT_REVIEWER_PROMPT, API_CONTRACT_SKILLS } from '../src/db/seed-skills-api-contract.js';

const DOCS = fileURLToPath(new URL('../../docs/demos/skills/api-contract/', import.meta.url));

/** Front matter `name` / `description` and the body of a skill file. */
function readSkillFile(name: string) {
  const text = readFileSync(`${DOCS}${name}.md`, 'utf8');
  const match = /^---\nname: (.+)\ndescription: (.+)\n---\n([\s\S]*)$/.exec(text);
  if (!match) throw new Error(`no front matter in ${name}.md`);
  return { name: match[1], description: match[2], body: match[3]?.trimEnd() };
}

/** The seed constants are copies of the readable originals; they must not drift. */
describe('seed: API Contract Reviewer data matches docs/demos/skills/api-contract', () => {
  it.each(API_CONTRACT_SKILLS.map((s) => [s.name, s] as const))('%s', (name, skill) => {
    const file = readSkillFile(name);
    expect({ name: skill.name, description: skill.description, body: skill.body }).toEqual(file);
  });

  it('the system prompt is the one in agent-prompt.md', () => {
    const text = readFileSync(`${DOCS}agent-prompt.md`, 'utf8');
    const block = /```text\n([\s\S]*?)\n```/.exec(text)?.[1];
    expect(API_CONTRACT_REVIEWER_PROMPT).toBe(block);
  });
});
