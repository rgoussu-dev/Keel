// @ts-check

import { readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/**
 * Splits files into `count` groups of similar weight, heaviest first
 * into the lightest group so far.
 *
 * A weight is rounded to a power of two, so an ordinary edit leaves
 * every file in its shard and the shard's incremental state stays good.
 *
 * @param {ReadonlyArray<{ path: string, bytes: number }>} files
 * @param {number} count
 * @returns {string[][]}
 */
export function splitIntoShards(files, count) {
  const shards = Array.from({ length: count }, () => ({
    weight: 0,
    paths: /** @type {string[]} */ ([]),
  }));
  const weighed = files
    .map(({ path, bytes }) => ({ path, weight: 2 ** Math.round(Math.log2(Math.max(bytes, 1))) }))
    .sort((a, b) => b.weight - a.weight || (a.path < b.path ? -1 : 1));
  for (const { path, weight } of weighed) {
    const lightest = shards.reduce((best, shard) => (shard.weight < best.weight ? shard : best));
    lightest.weight += weight;
    lightest.paths.push(path);
  }
  return shards.map((shard) => shard.paths);
}

/**
 * The files Stryker mutates: everything under `src/domain`, or the part
 * that `shard` (`3/16`) names.
 *
 * @param {string | undefined} shard
 * @param {string} [root]
 * @returns {string[]}
 */
export function mutatedFiles(shard, root = process.cwd()) {
  if (!shard) return ['src/domain/**/*.ts'];
  const [index = 0, count = 0] = shard.split('/').map(Number);
  if (!Number.isInteger(index) || !Number.isInteger(count) || index < 1 || index > count) {
    throw new Error(`MUTATION_SHARD must read <index>/<count>, got "${shard}"`);
  }
  const files = readdirSync(join(root, 'src/domain'), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
    .map((entry) => join(entry.parentPath, entry.name))
    .map((file) => ({
      path: relative(root, file).split(sep).join('/'),
      bytes: statSync(file).size,
    }));
  return splitIntoShards(files, count)[index - 1] ?? [];
}
