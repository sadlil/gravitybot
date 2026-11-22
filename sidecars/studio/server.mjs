#!/usr/bin/env node
// GravityBot Studio HTTP sidecar entrypoint.

import { fileURLToPath } from 'node:url';
import { createStudioServer } from '../../src/studio/server.mjs';

export { buildBootstrapSnapshot, createStudioServer } from '../../src/studio/server.mjs';

const isMainModule = (() => {
  if (!process.argv[1]) return false;
  const selfPath = fileURLToPath(import.meta.url);
  return selfPath === process.argv[1] || process.argv[1].endsWith('server.mjs');
})();

if (isMainModule) {
  createStudioServer()
    .start()
    .catch((err) => {
      console.error('[gravitybot studio] fatal startup error:', err);
      process.exit(1);
    });
}
