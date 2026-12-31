// @ts-check

/**
 * Prints the score of a sharded mutation run as Markdown, from the
 * directory its shards' `mutation.json` reports were downloaded to:
 *
 *   node scripts/mutation-summary.mjs <directory>
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const directory = process.argv[2];
if (!directory) throw new Error('usage: mutation-summary.mjs <directory>');

/** @type {Map<string, Record<string, number>>} */
const files = new Map();
const reports = readdirSync(directory, { recursive: true, encoding: 'utf8' }).filter((name) =>
  name.endsWith('mutation.json'),
);
for (const name of reports) {
  const report = JSON.parse(readFileSync(join(directory, name), 'utf8'));
  for (const [path, { mutants }] of Object.entries(report.files)) {
    const counts = files.get(path) ?? {};
    for (const { status } of mutants) counts[status] = (counts[status] ?? 0) + 1;
    files.set(path, counts);
  }
}

/** @param {Record<string, number>} counts */
function row(counts) {
  const { Killed = 0, Timeout = 0, Survived = 0, NoCoverage = 0 } = counts;
  const total = Killed + Timeout + Survived + NoCoverage;
  const score = total === 0 ? 'n/a' : `${((100 * (Killed + Timeout)) / total).toFixed(2)}%`;
  return `${score} | ${Killed} | ${Timeout} | ${Survived} | ${NoCoverage}`;
}

/** @type {Record<string, number>} */
const all = {};
for (const counts of files.values()) {
  for (const [status, count] of Object.entries(counts)) all[status] = (all[status] ?? 0) + count;
}

console.log(`## Mutation score, from ${reports.length} shard report(s)\n`);
console.log('| File | Score | Killed | Timeout | Survived | No coverage |');
console.log('| --- | ---: | ---: | ---: | ---: | ---: |');
console.log(`| **All** | ${row(all)} |`);
for (const [path, counts] of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) {
  console.log(`| ${path} | ${row(counts)} |`);
}
