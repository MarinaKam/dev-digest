import { describe, it, expect } from 'vitest';
import { supersededRunEnd } from '../src/modules/reviews/helpers.js';
import { RESTARTED_RUN_ERROR } from '../src/modules/reviews/constants.js';

/**
 * A run whose `done` could not be written (the row was no longer `running`)
 * ended somewhere else. Only a row the user cancelled may be reported as a
 * cancel; a reaped or deleted row keeps what is there and says why.
 */
describe('supersededRunEnd', () => {
  it('reports a cancelled row as the user cancel it is', () => {
    expect(supersededRunEnd({ status: 'cancelled', error: null })).toEqual({ kind: 'cancelled' });
  });

  it('keeps a reaped row failed and names the reaper reason', () => {
    const end = supersededRunEnd({ status: 'failed', error: RESTARTED_RUN_ERROR });
    expect(end).toEqual({
      kind: 'discarded',
      rowExists: true,
      message: `Result discarded: this run was already marked failed (${RESTARTED_RUN_ERROR})`,
    });
    expect(end.kind === 'discarded' && end.message).not.toMatch(/cancel/i);
  });

  it('says so when a failed row has no recorded reason', () => {
    expect(supersededRunEnd({ status: 'failed', error: null })).toEqual({
      kind: 'discarded',
      rowExists: true,
      message: 'Result discarded: this run was already marked failed',
    });
  });

  it('reports a deleted row as deleted, not as a cancel', () => {
    expect(supersededRunEnd(undefined)).toEqual({
      kind: 'discarded',
      rowExists: false,
      message: 'Result discarded: the run was deleted while the model was answering',
    });
  });

  it('keeps the cancel outcome for a row it cannot explain', () => {
    expect(supersededRunEnd({ status: 'running', error: null })).toEqual({ kind: 'cancelled' });
    expect(supersededRunEnd(null)).toEqual({ kind: 'cancelled' });
  });
});
