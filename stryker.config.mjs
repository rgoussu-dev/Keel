// @ts-check

import { mutatedFiles } from './scripts/mutation-shards.mjs';

/**
 * Mutation testing over the domain layer (roadmap #74).
 *
 * Scope is `src/domain` deliberately: the engine (predicate, resolver,
 * answers, apply, install) is where a surviving mutant means a real
 * hole in the composition logic's coverage. Widening to
 * `src/application` / `src/infrastructure` is follow-up work.
 *
 * The gate is report-only: `thresholds.break` stays `null` until the
 * baseline is known and has settled — a hard gate on an unknown
 * baseline blocks unrelated PRs. `high`/`low` only color the report.
 *
 * Incremental mode is on so local re-runs and the CI job (which caches
 * `reports/stryker-incremental.json`) only re-test mutants whose code
 * or covering tests changed; `pnpm mutation` on a warm cache is
 * minutes, cold it is the full run.
 *
 * @type {import('@stryker-mutator/api/core').PartialStrykerOptions}
 */
const config = {
  // Named explicitly because the default `@stryker-mutator/*` glob
  // resolves from the core package's own directory, which pnpm's
  // isolated store defeats — the runner is a sibling, not a child.
  plugins: ['@stryker-mutator/vitest-runner'],
  // CI sets `MUTATION_SHARD` (`3/16`): one runner needs about 22 hours
  // for the whole domain, past the 6 a hosted job may take.
  mutate: mutatedFiles(process.env.MUTATION_SHARD),
  testRunner: 'vitest',
  vitest: { configFile: 'vitest.stryker.config.ts' },
  coverageAnalysis: 'perTest',
  // Static mutants — code run at module load, so coverage cannot be
  // attributed per test — are 2274 of the 9085 mutants here (the
  // module-level adapter/vertical definition tables) and were
  // estimated at 71% of the run, each one re-running the whole
  // suite. Ignored: their guard is the unit assertions over emitted
  // trees plus the e2e grid, and keeping them triples the bill to
  // re-prove it. This is the one deliberate hole in the score.
  ignoreStatic: true,
  // Left on, this prepends `// @ts-nocheck` to every script in the
  // sandbox, the emitted template trees among them, and the byte
  // goldens then fail the dry run. Vitest checks no types anyway.
  disableTypeChecks: false,
  // The dry run took 4 min 22 s on CI at 34 presets; the default is 5.
  dryRunTimeoutMinutes: 15,
  reporters: ['html', 'json', 'clear-text', 'progress'],
  thresholds: { high: 80, low: 60, break: null },
  incremental: true,
};

export default config;
