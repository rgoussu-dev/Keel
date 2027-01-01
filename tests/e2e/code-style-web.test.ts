/**
 * End-to-end test for the `code-style` vertical on the web family: the
 * two gates the emitted CI runs, on a scaffold nobody has edited.
 *
 * Both tools run as the project installs them. keel's own ESLint and
 * Prettier are other versions, read no `.ejs` template, and know
 * nothing of the emitted config — which is how a fresh `ts-http` came
 * to fail its first CI run on two rules its own config sets.
 *
 * Formatting is claimed for the scope and the project name used here:
 * where Prettier wraps an import depends on how long they are.
 */

import fs from 'fs-extra';
import { afterEach, beforeEach, describe, it } from 'vitest';
import {
  E2E_TIMEOUT_MS,
  mkTempDir,
  runStep,
  scaffold,
  skipWebE2E,
  type WebProjectSpec,
} from '../support/web-e2e.js';

let cwd: string;

beforeEach(async () => {
  cwd = await mkTempDir('keel-e2e-style-web-');
});

afterEach(async () => {
  await fs.remove(cwd);
});

const CELLS: readonly Pick<WebProjectSpec, 'stack' | 'moduleLayout'>[] = [
  { stack: 'ts-cli-http', moduleLayout: 'basic' },
  { stack: 'ts-cli-http', moduleLayout: 'modulith' },
  { stack: 'web-components', moduleLayout: 'basic' },
  { stack: 'web-components', moduleLayout: 'modulith' },
];

describe.skipIf(skipWebE2E('npm'))('code-style e2e (web)', () => {
  it.each(CELLS)(
    'scaffolds $stack ($moduleLayout) already clean for ESLint and Prettier',
    async ({ stack, moduleLayout }) => {
      await scaffold(
        {
          stack,
          projectName: 'style-e2e',
          buildSystem: 'npm',
          ...(moduleLayout !== undefined ? { moduleLayout } : {}),
          withPeerContext: moduleLayout === 'modulith',
          extraVerticals: ['ci', ...(stack === 'ts-cli-http' ? ['persistence'] : [])],
        },
        cwd,
      );
      runStep(cwd, 'eslint', 'npm', ['exec', 'eslint', '.']);
      runStep(cwd, 'prettier', 'npm', ['run', 'format:check']);
    },
    E2E_TIMEOUT_MS,
  );
});
