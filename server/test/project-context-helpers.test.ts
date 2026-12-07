import { describe, it, expect } from 'vitest';
import {
  checkSaveContent,
  cloneStateOf,
  saveLogRecord,
  toContextDoc,
  totalTokens,
} from '../src/modules/project-context/helpers.js';
import { MAX_SAVE_BYTES } from '../src/modules/project-context/constants.js';

describe('project-context helpers', () => {
  it('toContextDoc maps a listed document to the snake_case contract with its kind', () => {
    expect(toContextDoc({ path: 'specs/a.md', sizeBytes: 12 }, 5, 2)).toEqual({
      path: 'specs/a.md',
      kind: 'specs',
      size_bytes: 12,
      tokens: 5,
      used_by_agents: 2,
    });
    expect(toContextDoc({ path: 'x/insights/y/z.md', sizeBytes: 1 }, 0, 0).kind).toBe('insights');
    // a custom glob with none of the three folders is `docs`
    expect(toContextDoc({ path: 'notes/a.md', sizeBytes: 1 }, 0, 0).kind).toBe('docs');
  });

  it('totalTokens sums the tokens and is 0 for no documents', () => {
    expect(totalTokens([{ tokens: 3 }, { tokens: 4 }])).toBe(7);
    expect(totalTokens([])).toBe(0);
  });

  describe('cloneStateOf', () => {
    it('is clone_missing without a clone path, whatever the job says', () => {
      expect(cloneStateOf(undefined, null)).toBe('clone_missing');
      expect(cloneStateOf({ status: 'done' }, null)).toBe('clone_missing');
    });
    it('is clone_missing while the latest clone job is not done', () => {
      for (const status of ['queued', 'running', 'failed'] as const) {
        expect(cloneStateOf({ status }, '/clones/x')).toBe('clone_missing');
      }
    });
    it('is ok when the latest job is done, or there is a path and no job', () => {
      expect(cloneStateOf({ status: 'done' }, '/clones/x')).toBe('ok');
      expect(cloneStateOf(undefined, '/clones/x')).toBe('ok');
    });
  });

  it('saveLogRecord carries the repo id, path and size, and no text', () => {
    const record = saveLogRecord('r1', 'docs/a.md', 42);
    expect(record).toEqual({ repo_id: 'r1', path: 'docs/a.md', size_bytes: 42 });
    expect(Object.keys(record).sort()).toEqual(['path', 'repo_id', 'size_bytes']);
  });

  describe('checkSaveContent', () => {
    it('accepts text up to the cap, counted in UTF-8 bytes', () => {
      expect(checkSaveContent('')).toBeNull();
      expect(checkSaveContent('a'.repeat(MAX_SAVE_BYTES))).toBeNull();
    });
    it('refuses one byte more with 413', () => {
      expect(checkSaveContent('a'.repeat(MAX_SAVE_BYTES + 1))?.status).toBe(413);
    });
    it('counts bytes, not characters', () => {
      // 2 bytes per character: 102,401 characters are 204,802 bytes
      expect(checkSaveContent('é'.repeat(MAX_SAVE_BYTES / 2 + 1))?.status).toBe(413);
      expect(checkSaveContent('é'.repeat(MAX_SAVE_BYTES / 2))).toBeNull();
    });
    it('refuses a NUL with 400, also in an oversized text', () => {
      expect(checkSaveContent('a\0b')?.status).toBe(400);
      expect(checkSaveContent(`\0${'a'.repeat(MAX_SAVE_BYTES + 1)}`)?.status).toBe(400);
    });
  });
});
