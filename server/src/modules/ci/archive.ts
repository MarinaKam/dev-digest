import { Unzip, UnzipInflate } from 'fflate';
import { CI_RESULT_FILE_NAME, RESULT_MAX_BYTES } from './constants.js';

/** Stream bytes actually produced; ZIP header sizes are not a resource boundary. */
export function readResultArchive(bytes: Uint8Array): unknown {
  if (bytes.length > RESULT_MAX_BYTES) throw new Error('Result archive too large');
  let entries = 0;
  let total = 0;
  let done = false;
  let failure: Error | undefined;
  const chunks: Uint8Array[] = [];
  const unzip = new Unzip((file) => {
    entries++;
    if (entries !== 1 || file.name !== CI_RESULT_FILE_NAME) throw new Error('Ambiguous result archive');
    file.ondata = (error, chunk, final) => {
      if (failure) return;
      if (error) { failure = error; return; }
      total += chunk.length;
      if (total > RESULT_MAX_BYTES) { failure = new Error('Result too large'); file.terminate(); return; }
      chunks.push(chunk);
      if (final) done = true;
    };
    file.start();
  });
  unzip.register(UnzipInflate);
  for (let offset = 0; offset < bytes.length && !failure; offset += 16_384) {
    const end = Math.min(offset + 16_384, bytes.length);
    unzip.push(bytes.subarray(offset, end), end === bytes.length);
  }
  if (failure) throw failure;
  if (!done || entries !== 1) throw new Error('Missing result');
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(result)) as unknown;
}
