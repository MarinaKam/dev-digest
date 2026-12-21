import type { CiFile } from '@devdigest/shared';
import { AppError } from '../../platform/errors.js';
import type { RunnerBundleReader } from './ports.js';
import { EXPORT_MAX_BYTES, RUNNER_DIR } from './constants.js';

/** All ncc chunks are required. Never build, install or substitute a runner here. */
export function readRunnerBundle(reader: RunnerBundleReader): CiFile[] {
  try {
    const paths = reader.list().sort();
    if (!paths.includes('index.js') || paths.length > 1000) throw new Error('Missing entry point');
    let bytes = 0;
    return paths.map((path) => {
      if (!/^[A-Za-z0-9_./-]+$/.test(path) || path.split('/').some((p) => !p || p === '.' || p === '..')) {
        throw new Error('Unsafe bundle path');
      }
      const contents = reader.read(path);
      bytes += Buffer.byteLength(contents);
      if (bytes > EXPORT_MAX_BYTES) throw new Error('Bundle too large');
      return { path: `${RUNNER_DIR}/${path}`, contents, editable: false };
    });
  } catch {
    throw new AppError('runner_unavailable', 'Cannot export CI files: agent-runner/dist/ bundle is missing, incomplete or unreadable. Build agent-runner with npm run build in the runner checkout first.', 503);
  }
}
