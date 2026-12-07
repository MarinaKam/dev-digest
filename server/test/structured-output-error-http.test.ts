import { describe, expect, it } from 'vitest';
import { StructuredOutputError } from '@devdigest/shared';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';

/** No DB: the boot reap failure is non-fatal (see routes-smoke.test.ts). */
const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

describe('error handler: StructuredOutputError', () => {
  it('answers 502 external_service_error without details, usage or model text', async () => {
    const app = await buildApp({ config });
    app.get('/__structured-output-error', async () => {
      throw new StructuredOutputError('OpenAI structured output failed schema validation', {
        tokensIn: 11,
        tokensOut: 22,
        costUsd: 0.5,
        attempts: 2,
      });
    });
    const res = await app.inject({ method: 'GET', url: '/__structured-output-error' });
    expect(res.statusCode).toBe(502);
    expect(res.json()).toEqual({
      error: {
        code: 'external_service_error',
        message: 'OpenAI structured output failed schema validation',
      },
    });
    await app.close();
  });
});
