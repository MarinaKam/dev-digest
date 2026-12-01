/**
 * RunLogger redacts every message before it reaches the Live Log (RunBus) or
 * the stdout mirror, so no caller has to remember to do it. Covers info, error
 * and the failure line of step(), which writes the thrown error's message.
 */
import { describe, expect, it } from 'vitest';
import { RunBus } from '../src/platform/sse.js';
import { RunLogger, type PinoLike } from '../src/platform/run-logger.js';

const KEY = 'sk-or-v1-0123456789abcdef0123456789abcdef';
const TOKEN = 'ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

function setup() {
  const bus = new RunBus();
  const stdout: string[] = [];
  const record = (_obj: unknown, msg?: string) => {
    stdout.push(msg ?? '');
  };
  const pino: PinoLike = { info: record, warn: record, error: record, debug: record };
  return { bus, stdout, log: new RunLogger(bus, ['run-1', 'run-2'], pino) };
}

function expectClean(texts: string[]) {
  for (const text of texts) {
    expect(text).not.toContain(KEY);
    expect(text).not.toContain(TOKEN);
  }
}

describe('RunLogger redaction', () => {
  it('redacts info and error messages on every target run and on stdout', () => {
    const { bus, stdout, log } = setup();
    log.info(`provider said: invalid key ${KEY}`);
    log.error(`clone failed: https://x-access-token:${TOKEN}@github.com/acme/api.git`);

    for (const runId of ['run-1', 'run-2']) {
      const msgs = bus.buffer(runId).map((e) => e.msg);
      expect(msgs).toHaveLength(2);
      expectClean(msgs);
      expect(msgs.join('\n')).toContain('[REDACTED]');
    }
    expectClean(stdout);
  });

  it('redacts the failure line that step() writes from a thrown error', async () => {
    const { bus, stdout, log } = setup();
    await expect(
      log.step('Calling the model', async () => {
        throw new Error(`401 Unauthorized for key ${KEY}`);
      }),
    ).rejects.toThrow();

    const msgs = bus.buffer('run-1').map((e) => e.msg);
    expect(msgs.some((m) => m.startsWith('Calling the model failed'))).toBe(true);
    expectClean(msgs);
    expectClean(stdout);
  });

  it('leaves ordinary text alone', () => {
    const { bus, log } = setup();
    log.info('Diff ready — 3 changed file(s); task-force review starts');
    expect(bus.buffer('run-1')[0]?.msg).toBe('Diff ready — 3 changed file(s); task-force review starts');
  });
});
