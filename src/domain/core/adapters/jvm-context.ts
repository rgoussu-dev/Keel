/**
 * Shared machinery for the JVM **added context** adapters — the
 * `bounded-context/quarkus-context` family that `keel add module
 * <name>` fires under a JVM modulith, and the gateway
 * `--consumes <other>` adds to it.
 *
 * [`jvm-peer-context.ts`](./jvm-peer-context.ts) is the model and the
 * shape is the same: a shell writing the context's modules and
 * registering them with the root build, and a wiring adapter per
 * entrypoint (`…-cli`, `…-rest`) writing that assembly's wiring class
 * and its dependencies, so that `keel add entrypoint` wires every
 * context into the new assembly by installing the one that newly
 * matches (roadmap R.3d). What differs is everything the peer context
 * could take for granted because it is emitted exactly once, into a
 * project whose composition root it is the first thing to touch.
 *
 * **Four modules where the peer has three.** The
 * `--with-peer-context` context is a pure consumer — contract face,
 * core, gateway, and no `user-side/service`, because nothing in the
 * emitted project ever consumes *it*. An added context publishes a
 * seam from the start, since `keel add module shipping --consumes
 * ordering` is the obvious second command and a context with no seam
 * can never be reached.
 *
 * **The seam is spelled like the skeleton's, with this context's name
 * in it.** `greeting` publishes `GreetingService.greetingFor(String)
 * -> String`; an added `ordering` publishes
 * `OrderingService.orderingFor(String) -> String`. That is what lets
 * one gateway template reach *any* context, keel's own skeleton
 * included, with no table of per-context seam spellings to go stale.
 * Unlike Go's `NewGreeter` or the TypeScript families' `greet`, every
 * name involved here derives from the context name by rule — verified
 * by building, not assumed.
 *
 * **Each context gets its own wiring class, and the shared
 * composition root is never appended to.** The peer context adds a
 * `@Produces` method to `MediatorProducer`, which works because there
 * is only ever one of it. Two added contexts consuming the same third
 * context each declare a `<Consumes>Client` and a `<Consumes>Gateway`
 * in their own packages — different types, identical simple names —
 * and Java has no import aliasing, so one import block cannot name
 * both. A wiring class per context has its own import block, its own
 * method names, and lands as a *new file* rather than a patch, which
 * is idempotency for free. It also matches what the other families
 * already do: Go and both TypeScript stacks emit one wiring file per
 * context.
 *
 * Covers no dimension, deliberately: the family is additive and
 * selected purely by the `modules.context` tag — and, for each wiring
 * adapter, its entrypoint's.
 */

import { addedContext, CONTEXT_TAG, type AddedContext } from './added-context.js';
import { jvmBuildSystem } from './jvm-build-system.js';
import { freshServiceDoc, STALE_SERVICE_DOC, type JvmContextAdapters } from './jvm-peer-context.js';
import { ARCH_TAG, type JvmArch } from './jvm-bootstrap.js';
import {
  MODULITH_LAYOUT_TAG,
  SKELETON_MODULE,
  gradleProject,
  jvmAssembly,
  jvmContextModules,
  jvmLayout,
  jvmSeamModule,
  mavenArtifact,
  type JvmContextModules,
  type JvmLayoutPaths,
} from './jvm-module-layout.js';
import { eolOf, packageToPath, withEol } from '../util.js';
import { IDENTITY_BOOTSTRAPS } from './identity-bootstraps.js';
import { bootstrapAnswers } from './project-identity.js';
import type { Adapter, ContributionPatch, ManifestV2 } from '../../contract/composition.js';

const TEMPLATE_ROOT = 'composition/bounded-context/jvm-context/templates';

const MAVEN_MODULES_END = '  </modules>';

/** Declaration of one JVM added-context family. */
export interface JvmContextSpec {
  /**
   * The shell's adapter id, e.g. `bounded-context/quarkus-context`;
   * each wiring adapter's is this with its entrypoint after it,
   * `…-cli` or `…-rest`.
   */
  readonly id: string;
  /**
   * The bootstrap of each entrypoint. One of them holds the `basePackage` / `projectName`
   * answers; each wiring adapter is ordered after its own.
   */
  readonly bootstrapIds: Readonly<Record<JvmArch, string>>;
  /**
   * The composition-root class, `MediatorProducer`. Nothing is *appended* to it
   * (each context brings its own wiring class), but one line inside it
   * stops being true the moment a context consumes the skeleton's
   * seam, and this is what names the file that line lives in.
   */
  readonly rootClass: string;
  /**
   * Template subtrees under `jvm-context/templates/` rendered on top
   * of the sources — Quarkus' bean-archive marker is the only one so far.
   */
  readonly frameworkTemplates?: readonly string[];
}

/**
 * Builds the added-context adapters: the shell, which writes the context's modules and
 * registers them with the root build, and a wiring adapter for each
 * entrypoint, which requires that entrypoint's tag and wires the
 * context into its assembly alone — so a project composing `arch.cli`
 * and `arch.server-http` gets the new context wired into *both*, not
 * into whichever one an if/else picked, and a project that grows the
 * other entrypoint gets it wired into the new assembly by the one
 * wiring adapter that newly matches (roadmap R.3d).
 */
export function jvmContextAdapters(spec: JvmContextSpec): JvmContextAdapters {
  const requires = [
    'runtime.jvm',
    'lang.java',
    'framework.quarkus',
    MODULITH_LAYOUT_TAG,
    CONTEXT_TAG,
  ];
  const shell: Adapter = {
    id: spec.id,
    vertical: 'bounded-context',
    covers: [],
    predicate: { requires },
    // Ordering hints rather than requirements: under `keel add module`
    // the bootstraps have long since run, and listing them keeps the
    // shell honest about the root build files it patches into.
    after: [spec.bootstrapIds.rest, spec.bootstrapIds.cli],
    async contribute(ctx) {
      const { added, buildSystem, modules, vars } = contextOf(ctx.manifest, spec, spec.id);
      const trees = [
        `${TEMPLATE_ROOT}/java`,
        ...(spec.frameworkTemplates ?? []).map((t) => `${TEMPLATE_ROOT}/${t}`),
        `${TEMPLATE_ROOT}/build/${buildSystem}`,
        ...(added.consumes === null
          ? []
          : [`${TEMPLATE_ROOT}/consumes/java`, `${TEMPLATE_ROOT}/build/${buildSystem}-consumes`]),
      ];
      const rendered = await Promise.all(trees.map((t) => ctx.templates.render(t, '', vars)));
      return {
        files: rendered.flat(),
        patches: [
          buildSystem === 'maven'
            ? mavenModulesPatch(spec.id, modules)
            : gradleIncludesPatch(modules),
        ],
      };
    },
  };
  const wiring = (arch: JvmArch): Adapter => {
    const id = `${spec.id}-${arch}`;
    return {
      id,
      vertical: 'bounded-context',
      covers: [],
      predicate: { requires: [...requires, ARCH_TAG[arch]] },
      after: [spec.id, spec.bootstrapIds[arch]],
      async contribute(ctx) {
        const { added, basePackage, buildSystem, layout, modules, vars } = contextOf(
          ctx.manifest,
          spec,
          id,
        );
        const assembly = jvmAssembly(layout, arch);
        // The wiring class and its test land in the assembly, whose
        // directory and package are both layout decisions — so they
        // render under it rather than at a path of their own.
        const files = await ctx.templates.render(
          `${TEMPLATE_ROOT}/wiring/quarkus/java`,
          assembly.dir,
          { ...vars, assemblyPkg: assembly.pkg, assemblyPkgPath: assembly.pkg.replace(/\./g, '/') },
        );
        const compositionRoot = `${assembly.dir}/src/main/java/${packageToPath(basePackage)}/${assembly.pkg.replace(/\./g, '/')}/${spec.rootClass}.java`;
        return {
          files,
          patches: [
            assemblyDepsPatch(id, buildSystem, basePackage, assembly.dir, added, modules),
            ...(added.consumes === SKELETON_MODULE ? [seamDocPatch(compositionRoot, added)] : []),
          ],
        };
      },
    };
  };
  return { shell, wiring: { cli: wiring('cli'), rest: wiring('rest') } };
}

/**
 * The context an add-module run emits, and what its adapters read:
 * the project's identity, its build system and layout, the context's
 * modules and names, and the template variables — the same values for
 * the shell and for each assembly's wiring.
 */
function contextOf(
  manifest: ManifestV2,
  spec: JvmContextSpec,
  requesterId: string,
): {
  readonly added: AddedContext;
  readonly basePackage: string;
  readonly buildSystem: 'gradle' | 'maven';
  readonly layout: JvmLayoutPaths;
  readonly modules: JvmContextModules;
  readonly vars: Readonly<Record<string, string>>;
} {
  const added = addedContext(manifest, requesterId);
  const bootstrap = bootstrapAnswers(manifest, IDENTITY_BOOTSTRAPS);
  const basePackage = bootstrap?.basePackage;
  const projectName = bootstrap?.projectName;
  if (!basePackage || !projectName) {
    throw new Error(
      `${requesterId}: requires a walking-skeleton bootstrap (one of ${spec.bootstrapIds.rest}, ${spec.bootstrapIds.cli}) to have run first; basePackage/projectName not in manifest`,
    );
  }
  return {
    added,
    basePackage,
    buildSystem: jvmBuildSystem(manifest.tags),
    layout: jvmLayout(manifest.tags),
    modules: jvmContextModules(added.name, added.consumes),
    vars: {
      basePackage,
      projectName,
      pkgPath: packageToPath(basePackage),
      module: added.name,
      Module: pascal(added.name),
      consumes: added.consumes ?? '',
      Consumes: added.consumes === null ? '' : pascal(added.consumes),
      // ejs has no truthiness helper of its own worth trusting across
      // versions, and `consumes` is '' rather than absent so the path
      // token substitutes cleanly. A separate flag keeps the templates
      // reading `if (hasConsumes)`.
      hasConsumes: added.consumes === null ? '' : '1',
    },
  };
}

/**
 * Corrects the one line in the composition root that a context
 * consuming the skeleton makes false.
 *
 * Every modulith root ships its `greetingService` producer under a doc
 * comment saying nothing consumes the seam yet. `--with-peer-context`
 * replaces that line when it binds guestbook's `Welcome`; `keel add
 * module <name> --consumes greeting` is the other door to the same
 * fact, so it replaces it too, naming whichever context the user just
 * added.
 *
 * A no-op when the line is already gone — the peer context got there
 * first, or a previous `add module` did — because `String.replace` of
 * an absent needle returns the source. That is the whole idempotency
 * story here, and it is why this is a replacement rather than an
 * append.
 */
function seamDocPatch(target: string, added: AddedContext): ContributionPatch {
  const port = `${pascal(SKELETON_MODULE)}Client`;
  return {
    target,
    apply: (existing) =>
      existing.replace(STALE_SERVICE_DOC, () =>
        freshServiceDoc(added.name, port, `${pascal(added.name)}Wiring`),
      ),
  };
}

/** The context's modules, in build order, gateway last. */
function moduleDirs(modules: JvmContextModules): readonly string[] {
  return [
    modules.contract,
    modules.core,
    modules.seam,
    ...(modules.gateway === null ? [] : [modules.gateway]),
  ];
}

/** Registers the context's modules with `settings.gradle.kts`. */
function gradleIncludesPatch(modules: JvmContextModules): ContributionPatch {
  const includes = moduleDirs(modules).map((m) => `include("${gradleProject(m)}")`);
  return {
    target: 'settings.gradle.kts',
    apply: (existing) => {
      const missing = includes.filter((line) => !existing.includes(line));
      if (missing.length === 0) return existing;
      const eol = eolOf(existing);
      return `${existing.trimEnd()}${withEol(`\n${missing.join('\n')}\n`, eol)}`;
    },
  };
}

/** Registers the context's modules with the root pom. */
function mavenModulesPatch(adapterId: string, modules: JvmContextModules): ContributionPatch {
  const entries = moduleDirs(modules).map((m) => `    <module>${m}</module>`);
  return {
    target: 'pom.xml',
    apply: (existing) => {
      const missing = entries.filter((entry) => !existing.includes(entry.trim()));
      if (missing.length === 0) return existing;
      if (!existing.includes(MAVEN_MODULES_END)) {
        throw new Error(
          `${adapterId}: could not find the <modules> block in the root pom.xml — add the ${modules.contract} modules manually`,
        );
      }
      return existing.replace(
        MAVEN_MODULES_END,
        `${missing.join('\n')}${eolOf(existing)}${MAVEN_MODULES_END}`,
      );
    },
  };
}

/**
 * Gives the assembly its dependencies on the new context: the contract
 * and seam the wiring class names, the core so its handler is
 * discovered, the gateway so the driven port has an implementation to
 * bind, and the consumed context's seam so the wiring class can hold a
 * deferred handle on it.
 *
 * Each entry is added only if absent, which is what makes this safe to
 * run once per context: the consumed seam is usually the skeleton's,
 * already declared by the bootstrap, and Maven warns about a duplicate
 * `<dependency>` where Gradle merely tolerates it.
 */
function assemblyDepsPatch(
  adapterId: string,
  buildSystem: 'gradle' | 'maven',
  basePackage: string,
  assembly: string,
  added: AddedContext,
  modules: JvmContextModules,
): ContributionPatch {
  const needed = [
    ...moduleDirs(modules),
    ...(added.consumes === null ? [] : [jvmSeamModule(added.consumes)]),
  ];
  if (buildSystem === 'maven') {
    const dependency = (artifactId: string): string => `    <dependency>
      <groupId>${basePackage}</groupId>
      <artifactId>${artifactId}</artifactId>
      <version>\${project.version}</version>
    </dependency>`;
    // Anchor on a dependency the modulith assembly always declares,
    // never on the closing `</dependencies>` tag: a Quarkus pom opens
    // with a `<dependencyManagement>` block that closes one of those
    // first, so anchoring on the tag silently files the dependencies
    // under version management — where they pin versions and add
    // nothing to the classpath. That failed only under a real Maven
    // build, with `package ... does not exist` in the assembly.
    const anchor = dependency(mavenArtifact(jvmSeamModule(SKELETON_MODULE)));
    return {
      target: `${assembly}/pom.xml`,
      apply: (existing) => {
        const missing = needed
          .map(mavenArtifact)
          .filter((artifact) => !existing.includes(`<artifactId>${artifact}</artifactId>`))
          .map(dependency);
        if (missing.length === 0) return existing;
        if (!existing.includes(anchor)) {
          throw new Error(
            `${adapterId}: could not find the ${mavenArtifact(jvmSeamModule(SKELETON_MODULE))} dependency in ${assembly}/pom.xml`,
          );
        }
        return existing.replace(anchor, `${anchor}${eolOf(existing)}${missing.join('\n')}`);
      },
    };
  }
  return {
    target: `${assembly}/build.gradle.kts`,
    apply: (existing) => {
      const missing = needed
        .map((m) => `    implementation(project("${gradleProject(m)}"))`)
        .filter((line) => !existing.includes(line.trim()));
      if (missing.length === 0) return existing;
      const anchor = `    implementation(project("${gradleProject('platform/kernel')}"))`;
      if (!existing.includes(anchor)) {
        throw new Error(
          `${adapterId}: could not find the platform:kernel dependency in ${assembly}/build.gradle.kts`,
        );
      }
      return existing.replace(anchor, [anchor, ...missing].join(eolOf(existing)));
    },
  };
}

/** The context name as a JVM type prefix. */
function pascal(name: string): string {
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}
