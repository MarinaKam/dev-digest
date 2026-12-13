import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function findServer(dir) {
  const candidate = path.join(dir, 'server');
  if (existsSync(path.join(candidate, 'node_modules/vitest'))) return candidate;
  const parent = path.dirname(dir);
  if (parent === dir) throw new Error('server/node_modules not found: run inside the repo after installing server/');
  return findServer(parent);
}

const server = findServer(path.dirname(fileURLToPath(import.meta.url)));

export default {
  resolve: {
    alias: {
      '@devdigest/shared': path.join(server, 'src/vendor/shared'),
      vitest: path.join(server, 'node_modules/vitest'),
      zod: path.join(server, 'node_modules/zod'),
    },
  },
  test: { environment: 'node', include: ['**/*.test.ts'] },
};
