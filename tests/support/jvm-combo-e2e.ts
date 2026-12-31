/**
 * Shared machinery for the **composed-entrypoint** JVM e2e cells —
 * the stacks whose tag set carries both `arch.cli` and
 * `arch.server-http`, so one hexagon ships two deployment units.
 *
 * Everything a single-entrypoint cell does, this does twice over one
 * project: scaffold, build once, then run the CLI assembly's jar and
 * boot the REST assembly's. The two drive steps are not written here
 * — they are {@link driveCliJar} and {@link driveRestJar}, lifted out
 * of the CLI and REST harnesses for this file to call. That is
 * deliberate and it is the point: a combo cell must assert the *same*
 * stdout contract and the *same* `/greet` wire contract its
 * single-entrypoint siblings do, or "both entrypoints still work"
 * degrades into "both entrypoints do something".
 *
 * **What only a combo cell can see.** The composed path exists
 * because two bootstraps used to render whole-file copies of the same
 * root files and collided on them — the defect
 * `jvm-shared-root.ts` fixed for `basic` and
 * `jvm-shared-root-modulith.ts` for `modulith`. The failure modes
 * that survive a scaffold are all downstream of that: a module
 * registered twice (Gradle fails to configure, Maven builds it
 * twice), a module registered under only one entrypoint's list (the
 * other assembly's jar is missing a dependency it compiles against),
 * or one identity answer winning over the other so every `<parent>`
 * names an artifactId the reactor root does not have. None of them
 * is visible to a test that reads emitted files and stops; every one
 * of them is loud here.
 *
 * **One project, one build, two runs.** The build is `./gradlew
 * build` / `./mvnw verify` exactly once — both assemblies are modules
 * of it, so a second invocation would prove nothing and cost a
 * second cold resolve. Suites share their dependency home across
 * cases from `beforeAll`, per `AGENTS.md` §9.
 */

import path from 'node:path';
import fs from 'fs-extra';
import { expect } from 'vitest';
import { buildProject, scaffold, skipJvmE2E, type JvmProjectSpec } from './jvm-e2e.js';
import { driveCliJar, type JvmCliContract } from './jvm-cli-e2e.js';
import { driveRestJar, type JvmRestContract } from './jvm-rest-e2e.js';

export { E2E_TIMEOUT_MS, skipJvmMavenE2E } from './jvm-e2e.js';

/** Whether the composed-entrypoint JVM e2e cells should be skipped. */
export const skipJvmComboE2E = skipJvmE2E;

/** The two module layouts a combo stack ships under. */
export type ComboLayout = 'basic' | 'modulith';

/** The two build systems a combo stack ships under. */
export type ComboBuild = 'gradle' | 'maven';

/**
 * Where each entrypoint's assembly lives, per layout.
 *
 * The CLI assembly is `application/cli` either way; the REST one
 * moves. Under `basic` the REST entrypoint is a two-module pair whose
 * runnable half is `application/rest/executable`, because its wire
 * types are published separately from the process that serves them.
 * Under `modulith` those wire types have already moved *inside* the
 * bounded context (`modules/greeting/user-side/api/contract`), so
 * what is left at the top is one assembly, `application/api`.
 */
const ASSEMBLIES: Readonly<Record<ComboLayout, { cli: string[]; rest: string[] }>> = {
  basic: { cli: ['application', 'cli'], rest: ['application', 'rest', 'executable'] },
  modulith: { cli: ['application', 'cli'], rest: ['application', 'api'] },
};

/**
 * The runnable jar the build leaves in an assembly: Quarkus packages a
 * run-jar plus a `lib/` tree under a fixed directory name.
 */
const runJar = (assembly: readonly string[], build: ComboBuild): readonly string[] => [
  ...assembly,
  build === 'maven' ? 'target' : 'build',
  'quarkus-app',
  'quarkus-run.jar',
];

/** The combo stack every cell scaffolds. */
const STACK = 'quarkus-cli-rest';

/** Bootstrap adapter ids the two entrypoints record answers under. */
const BOOTSTRAP_IDS = [
  'walking-skeleton/quarkus-cli-bootstrap',
  'walking-skeleton/quarkus-rest-bootstrap',
] as const;

/** What running the CLI assembly's jar must print. */
const CLI: JvmCliContract = { argv: ['hello', '--name', 'E2E'], expectedStdout: 'Hello, E2E!' };

/** What booting the REST assembly's jar must answer. */
const REST: JvmRestContract = {
  randomPortFlag: '-Dquarkus.http.port=0',
  announceRe: /Listening on: https?:\/\/[^:\s]+:(\d+)/,
  healthLivePath: '/q/health/live',
  healthReadyPath: '/q/health/ready',
  extraJvmFlags: ['-Dquarkus.otel.sdk.disabled=true'],
};

/** One cell of the composed-entrypoint grid. */
export interface JvmComboCell {
  /** Module layout the cell covers. */
  readonly moduleLayout: ComboLayout;
  /** Build system the cell covers. */
  readonly buildSystem: ComboBuild;
}

/**
 * Every module the root build file must register, exactly once.
 *
 * This is the assertion the composed path exists for. Each entrypoint
 * bootstrap contributes its own modules to a list the other one also
 * writes to, and the upsert that merges them is idempotent by
 * construction rather than by accident — so a regression shows up as
 * a duplicate `include(…)` or a missing one, both of which this
 * catches before a minutes-long build has to.
 */
const registeredModules = (layout: ComboLayout): readonly string[] =>
  layout === 'modulith'
    ? [
        'platform/kernel',
        'modules/greeting/domain/contract',
        'modules/greeting/domain/core',
        'modules/greeting/user-side/service',
        'modules/greeting/user-side/cli',
        'application/cli',
        'modules/greeting/user-side/api/contract',
        'modules/greeting/user-side/api/adapters',
        'application/api',
      ]
    : [
        'domain/kernel',
        'domain/contract',
        'domain/core',
        'application/cli',
        'application/rest/contract',
        'application/rest/executable',
      ];

/**
 * Asserts the root build file names each module of the composed
 * project exactly once, in whichever syntax the build system uses.
 */
async function expectOneModuleList(cell: JvmComboCell, cwd: string): Promise<void> {
  const maven = cell.buildSystem === 'maven';
  const file = maven ? 'pom.xml' : 'settings.gradle.kts';
  const root = await fs.readFile(path.join(cwd, file), 'utf8');
  for (const module of registeredModules(cell.moduleLayout)) {
    const entry = maven
      ? `<module>${module}</module>`
      : `include(":${module.split('/').join(':')}")`;
    expect(root, `${file} is missing ${entry}`).toContain(entry);
    expect(root.split(entry), `${file} registers ${entry} more than once`).toHaveLength(2);
  }
}

/**
 * Scaffolds one combo cell, builds it once with the generated
 * wrapper, then proves **both** entrypoints off the artefacts that
 * build produced: the CLI assembly's jar greets on stdout, and the
 * REST assembly's jar boots and answers the whole `/greet` wire
 * contract.
 *
 * `withPeerContext` rides along under `modulith`, as it does on the
 * single-entrypoint modulith cells: the peer context is wired into
 * each assembly by an adapter of its own, selected by that
 * entrypoint's tag, and a combo tag set is the only input where both
 * match, so both assemblies are wired, each by its own adapter.
 */
export async function runJvmComboE2E(
  cell: JvmComboCell,
  cwd: string,
  depCache: string,
): Promise<void> {
  const spec: JvmProjectSpec = {
    stack: STACK,
    bootstrapId: BOOTSTRAP_IDS,
    moduleLayout: cell.moduleLayout,
    buildSystem: cell.buildSystem,
    ...(cell.moduleLayout === 'modulith' ? { withPeerContext: true } : {}),
  };

  await scaffold(spec, cwd);
  await expectOneModuleList(cell, cwd);

  const env = { ...process.env, GRADLE_USER_HOME: depCache };
  buildProject(spec, cwd, depCache, []);

  const assemblies = ASSEMBLIES[cell.moduleLayout];
  const cliJar = path.join(cwd, ...runJar(assemblies.cli, cell.buildSystem));
  const restJar = path.join(cwd, ...runJar(assemblies.rest, cell.buildSystem));
  expect(await fs.pathExists(cliJar), `missing ${cliJar}`).toBe(true);
  expect(await fs.pathExists(restJar), `missing ${restJar}`).toBe(true);

  driveCliJar(cliJar, CLI, cwd, env);
  await driveRestJar(restJar, REST, cwd, env);
}
