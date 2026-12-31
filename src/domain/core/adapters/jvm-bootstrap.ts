/**
 * Shared factory for the JVM walking-skeleton bootstrap adapters.
 *
 * Every JVM bootstrap — Quarkus in Java, one per entrypoint — emits the
 * same shape: the binding-spec domain trisection
 * (`domain/kernel`, `domain/contract`, `domain/core`) plus a
 * Quarkus application layer. The trisection is arch-independent, so
 * under the basic module layout it lives in one shared template tree
 * (`assets/composition/walking-skeleton/jvm-domain/java`) and each
 * adapter renders it alongside its own application tree.
 *
 * Build files are not part of the source trees: they live in
 * build-system trees under
 * `assets/composition/walking-skeleton/jvm-build/<build-system>/`
 * (a shared `domain/` tree for the module build files plus one tree
 * per combination for the `application/` module(s)), selected at
 * contribute time from the manifest's `pkg.*` tag — the same sources
 * scaffold onto Gradle or Maven. The root files every entrypoint
 * shares — `settings.gradle.kts`/
 * `pom.xml`, `build.gradle.kts`, `gradle.properties`, `README.md` —
 * are generated in `jvm-shared-root.ts` instead of templated, since
 * two entrypoints (`arch.cli` + `arch.server-http` both present)
 * must compose onto them rather than each writing a whole-file copy.
 *
 * The manifest's `layout.*` tag selects the module layout: under
 * `layout.modulith` every tree above has a `*-modulith` sibling
 * emitting the same walking skeleton carved into `platform/` +
 * `modules/<context>/` + `application/<typology>`, and its root files
 * are generated the same way by `jvm-shared-root-modulith.ts`. Both
 * layouts therefore compose two entrypoints onto one hexagon; the
 * branch below picks *which* trees and *which* root-file generator,
 * never whether composition is available.
 *
 * One adapter per entrypoint — the resolver picks by predicate
 * (`framework.quarkus` + `arch.*` + `lang.java`), per the composition
 * contract's no-OR rule. Both share the
 * sticky `basePackage` / `projectName` questions so downstream
 * adapters (e.g. `sample-port-fake`) read them identically from the
 * manifest whichever bootstrap fired.
 */

import { toUpsertPatches } from './adopted-files.js';
import { jvmBuildSystem } from './jvm-build-system.js';
import { jvmModuleLayout } from './jvm-module-layout.js';
import { jvmModulithRootPatches } from './jvm-shared-root-modulith.js';
import { jvmSharedRootPatches } from './jvm-shared-root.js';
import { packageToPath, validateBasePackage, validateProjectName } from '../util.js';
import type { Adapter, ContributionFile, Question, Tag } from '../../contract/composition.js';

/** Entrypoint shapes the JVM bootstraps scaffold. */
export type JvmArch = 'cli' | 'rest';

/** Declaration of one JVM bootstrap. */
export interface JvmBootstrapSpec {
  /** Full adapter id, e.g. `walking-skeleton/quarkus-rest-bootstrap`. */
  readonly id: string;
  readonly arch: JvmArch;
  /**
   * Directory of the entrypoint's own template tree under
   * `assets/composition/walking-skeleton/`.
   */
  readonly templateDir: string;
}

/**
 * The tag each entrypoint shape is selected by — its bootstrap's, and
 * each context's wiring adapter's for that entrypoint's assembly.
 */
export const ARCH_TAG: Readonly<Record<JvmArch, Tag>> = {
  cli: 'arch.cli',
  rest: 'arch.server-http',
};

/**
 * The other entrypoint's bootstrap — the adapter this one composes with when a tag set carries
 * both `arch.cli` and `arch.server-http`.
 *
 * Both declare the same two sticky questions, and sticky memory is
 * keyed **per adapter**: the engine resolves them once per bootstrap,
 * so on a combo stack `basePackage` / `projectName` are asked twice
 * and nothing reconciles two different answers. Gradle would quietly
 * keep whichever bootstrap seeded the root first; Maven cannot read
 * the reactor at all, because every module's `<parent>` then names an
 * artifactId the root does not have. So the second bootstrap to
 * resolve defers to the first's recorded answers — one project, one
 * name — which is also what makes the two root-file seeds
 * byte-identical, the precondition the whole upsert rests on.
 *
 * Declaring it as {@link Adapter.sharesAnswersWith} rather than
 * reading it in `contribute` matters: the engine then treats the
 * sibling's answer as this adapter's sticky memory, so the question
 * is not asked a second time *and* the value is recorded under this
 * id too — which is what every downstream adapter reads.
 */
function siblingBootstrapId(spec: JvmBootstrapSpec): string {
  const other: JvmArch = spec.arch === 'cli' ? 'rest' : 'cli';
  return `walking-skeleton/quarkus-${other}-bootstrap`;
}

function questions(spec: JvmBootstrapSpec): readonly Question[] {
  return [
    {
      id: 'basePackage',
      prompt: 'Base Java package',
      doc: 'Used as the root Java package and Gradle group, e.g. com.example.',
      default: 'com.example',
      memory: 'sticky',
      shared: 'project',
    },
    {
      id: 'projectName',
      prompt: 'Project name',
      doc:
        spec.arch === 'cli'
          ? 'Used as the Gradle root project name and the CLI binary name. Lowercase + digits + dashes; ≤63 chars.'
          : 'Used as the Gradle root project name. Lowercase + digits + dashes; ≤63 chars.',
      default: 'walking-skeleton',
      memory: 'sticky',
      shared: 'project',
    },
  ];
}

/**
 * Builds a walking-skeleton bootstrap adapter for one JVM
 * entrypoint. The adapter renders the shared domain tree plus the
 * entrypoint's own tree under `templateDir`, with the same variables threaded to both.
 */
export function jvmBootstrapAdapter(spec: JvmBootstrapSpec): Adapter {
  const shortName = spec.id.split('/').pop() ?? spec.id;
  const combo = shortName.replace(/-bootstrap$/, '');
  const appTemplateId = (suffix: string): string =>
    `composition/walking-skeleton/${spec.templateDir}/templates${suffix}`;
  return {
    id: spec.id,
    vertical: 'walking-skeleton',
    covers: ['entrypoint'],
    predicate: {
      requires: ['framework.quarkus', ARCH_TAG[spec.arch], 'lang.java'],
    },
    questions: questions(spec),
    sharesAnswersWith: [siblingBootstrapId(spec)],
    async contribute(ctx) {
      const basePackage = validateBasePackage(ctx.answer('basePackage').trim(), shortName);
      const projectName = validateProjectName(ctx.answer('projectName').trim(), shortName);
      const vars = {
        basePackage,
        projectName,
        pkgPath: packageToPath(basePackage),
      };
      const buildSystem = jvmBuildSystem(ctx.manifest.tags);
      const modulith = jvmModuleLayout(ctx.manifest.tags) === 'modulith';
      const suffix = modulith ? '-modulith' : '';
      const buildRoot = `composition/walking-skeleton/jvm-build${suffix}/${buildSystem}`;

      // The domain tree, the entrypoint-neutral modules' build files,
      // and every shared (non `application/`) path any rendered tree
      // touches (e.g. Quarkus's CDI `beans.xml`, `.gitignore`) are
      // identical across every entrypoint, so they upsert via a seed+identity patch
      // instead of a whole-file write — the same "shared-file upsert"
      // `apply.ts` documents, letting `arch.cli` and
      // `arch.server-http` both resolve without conflict. The
      // `.gitignore` among them upserts with its adoption instead of
      // the identity, so a user's own gains keel's entries
      // (`adopted-files.ts`). Root files that genuinely differ per
      // entrypoint (module lists, README sections) upsert too, with
      // an idempotent per-arch `apply`.
      //
      // Under the modulith an entrypoint also owns modules *inside*
      // the context (`modules/<ctx>/user-side/cli`, `…/api/…`). Those
      // are single-writer like the assemblies, but upserting them
      // costs nothing and keeps one rule here: `application/` is
      // written, everything else upserts.
      const [domain, app, sharedBuild, appOwn] = await Promise.all([
        ctx.templates.render(`composition/walking-skeleton/jvm-domain${suffix}/java`, '', vars),
        ctx.templates.render(appTemplateId(suffix), '', vars),
        ctx.templates.render(`${buildRoot}/${modulith ? 'shared' : 'domain'}`, '', vars),
        ctx.templates.render(`${buildRoot}/${combo}`, '', vars),
      ]);
      const [appShared, appFiles] = partitionByApplicationPrefix(app);
      const [ownShared, ownFiles] = partitionByApplicationPrefix(appOwn);
      const rootInputs = {
        arch: spec.arch,
        buildSystem,
        basePackage,
        projectName,
        tags: ctx.manifest.tags,
      };
      return {
        files: [...appFiles, ...ownFiles],
        patches: [
          ...toUpsertPatches([...domain, ...sharedBuild, ...appShared, ...ownShared]),
          ...(modulith ? jvmModulithRootPatches(rootInputs) : jvmSharedRootPatches(rootInputs)),
        ],
      };
    },
  };
}

/**
 * Splits a rendered tree into files under `application/` (never
 * shared between entrypoints — kept as whole-file writes) and
 * everything else (shared across every entrypoint, and so must
 * upsert).
 */
function partitionByApplicationPrefix(
  files: readonly ContributionFile[],
): readonly [shared: readonly ContributionFile[], own: readonly ContributionFile[]] {
  const shared: ContributionFile[] = [];
  const own: ContributionFile[] = [];
  for (const f of files) (f.path.startsWith('application/') ? own : shared).push(f);
  return [shared, own];
}
