import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mutatedFiles, splitIntoShards } from '../scripts/mutation-shards.mjs';

const workflow = readFileSync('.github/workflows/mutation.yml', 'utf8');
const count = Number(/MUTATION_SHARD: \$\{\{ matrix\.shard \}\}\/(\d+)/.exec(workflow)?.[1]);

describe('mutation shards', () => {
  it('leaves the whole domain to a run that names no shard', () => {
    expect(mutatedFiles(undefined)).toEqual(['src/domain/**/*.ts']);
  });

  it('runs every shard the workflow divides by', () => {
    const listed = /shard: \[([\d, ]+)\]/.exec(workflow)?.[1]?.split(',').map(Number);
    expect(listed).toEqual(Array.from({ length: count }, (_, index) => index + 1));
  });

  it('puts every domain file in exactly one shard, none of them empty', () => {
    const shards = Array.from({ length: count }, (_, index) =>
      mutatedFiles(`${index + 1}/${count}`),
    );
    const all = shards.flat();
    expect(shards.every((paths) => paths.length > 0)).toBe(true);
    expect(new Set(all).size).toBe(all.length);
    expect([...all].sort()).toEqual([...mutatedFiles('1/1')].sort());
  });

  it('keeps every file in its shard when one grows a little', () => {
    const files = ['a', 'b', 'c', 'd', 'e'].map((path, index) => ({
      path,
      bytes: 1000 * (index + 1),
    }));
    const grown = files.map((file) => ({ ...file, bytes: file.bytes + 50 }));
    expect(splitIntoShards(grown, 3)).toEqual(splitIntoShards(files, 3));
  });

  it('refuses a shard outside the count', () => {
    expect(() => mutatedFiles('4/3')).toThrow('MUTATION_SHARD');
  });
});
