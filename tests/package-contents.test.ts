import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * keel reads `assets/` at run time, and npm leaves some names out of a
 * package whatever `files` says: a template called `.gitignore` renders
 * in this repository and is missing from the published package.
 */
describe('the npm package', () => {
  it('carries every asset in the repository but the contributor notes', () => {
    const [pack] = JSON.parse(
      execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
        encoding: 'utf8',
        shell: process.platform === 'win32',
      }),
    ) as readonly { readonly files: readonly { readonly path: string }[] }[];
    const packed = new Set(pack?.files.map((file) => file.path));
    const assets = readdirSync('assets', { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => path.join(entry.parentPath, entry.name).split(path.sep).join('/'));

    expect(assets.length).toBeGreaterThan(0);
    expect(assets.filter((file) => !packed.has(file)).sort()).toEqual([
      'assets/AGENTS.md',
      'assets/CLAUDE.md',
    ]);
  });
});
