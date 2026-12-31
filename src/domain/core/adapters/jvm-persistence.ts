/**
 * The JVM half of the persistence slice layered onto the REST walking
 * skeleton: the `UnitOfWork` and `GreetingLog` secondary ports in the
 * hexagon's contract face, the greeting-log handlers in its
 * implementation face (writes demarcated by the unit of work), the
 * plain-JDBC repository adapter (contract-tested against the dialed
 * engine via Testcontainers) and the canonical fakes beside it, and
 * the `POST|GET /greetings` pair on the REST channel.
 *
 * `quarkus-persistence.ts` owns what is Quarkus': the JTA adapter
 * behind the `UnitOfWork` port and the runtime configuration dialect.
 * This module owns the rest: the template trees under
 * `assets/composition/persistence/jvm-persistence/`, the
 * build-registration patches (module includes, assembly project
 * dependencies, domain-core test dependencies on the fakes), the
 * bootstrap-answer lookup, and the README section.
 *
 * Nothing here names a directory: every path, package and patch
 * anchor is read off {@link jvmLayout}, so the same code serves the
 * flat trisection and the modulith. Where the emitted *content*
 * differs — package declarations, module dependencies, Maven
 * coordinates — a `*-modulith` sibling template tree carries it.
 */

import { jvmBuildSystem, type JvmBuildSystem } from './jvm-build-system.js';
import type { JvmLayoutPaths } from './jvm-module-layout.js';
import type { SqlEngineSpec } from './persistence-engine.js';
import { placeReadmeSection } from '../rank.js';
import { eolAware, eolOf, packageToPath, withEol } from '../util.js';
import { QUARKUS_REST_BOOTSTRAP_ID } from './quarkus-rest-bootstrap.js';
import { PathConflictError } from '../../contract/refusal.js';
import type { Tag } from '../../contract/tags.js';
import type {
  ContributionFile,
  ContributionPatch,
  Ctx,
  ManifestV2,
} from '../../contract/composition.js';

const SHARED_TEMPLATE_ROOT = 'composition/persistence/jvm-persistence';

/**
 * Template-tree suffix selecting the layout's sibling tree — empty
 * under the flat trisection, `-modulith` under the modulith.
 */
export function layoutSuffix(layout: JvmLayoutPaths): string {
  return layout.layout === 'modulith' ? '-modulith' : '';
}

/**
 * The Gradle build file of the runnable HTTP assembly — the shared
 * patch target for framework dependencies.
 */
export const gradleAssemblyTarget = (layout: JvmLayoutPaths): string =>
  `${layout.restRuntime}/build.gradle.kts`;

/** The Maven pom of the runnable HTTP assembly — same target, Maven. */
export const mavenAssemblyTarget = (layout: JvmLayoutPaths): string =>
  `${layout.restRuntime}/pom.xml`;

/** The assembly's runtime configuration — shared patch target. */
export const propertiesTarget = (layout: JvmLayoutPaths): string =>
  `${layout.restRuntime}/src/main/resources/application.properties`;

/**
 * The `filesystem:` prefix Flyway needs to reach `migrations/sql`
 * from the assembly's working directory, which sits at a different
 * depth under each layout.
 */
export const migrationsLocations = (layout: JvmLayoutPaths): string =>
  `filesystem:${layout.upToRoot(layout.restRuntime)}migrations/sql,filesystem:migrations/sql`;

const MAVEN_MODULES_END = '  </modules>';
const MAVEN_DEPENDENCIES_END = '  </dependencies>';

const README_MARKER = '\n### Persistence\n';

const readmeSection = (layout: JvmLayoutPaths, engine: SqlEngineSpec): string =>
  `${README_MARKER}
The persistence slice: \`POST /greetings\` records a greeting durably
and \`GET /greetings?limit=…\` reads the log back, most recent first.
The domain owns two secondary ports — \`GreetingLog\` (the repository)
and \`UnitOfWork\` (the transactional boundary, a domain concept) — in
\`${layout.domainContract}/\`, with the real adapters (plain JDBC on the
pool, the framework's transaction machinery) under
\`${layout.infra('greeting-log')}/\` and \`${layout.infra('unit-of-work')}/\`
beside their canonical fakes. Schema lives in \`migrations/\` — its own
deployment unit, see the Database section. Prod datasource config is
environment-only: \`DB_URL\`, \`DB_USERNAME\`, \`DB_PASSWORD\`. Tests
need a Docker daemon: the JDBC adapter's contract test runs against
a Testcontainers ${engine.name}, and the REST test boots one too.
`;

/**
 * Reads the answers the REST bootstrap recorded at skeleton
 * time. Throws with the bootstrap's id when the walking skeleton has
 * not run.
 */
export function jvmPersistenceBootstrapAnswers(
  manifest: ManifestV2,
  adapterId: string,
): { basePackage: string; projectName: string } {
  const bootstrapId = QUARKUS_REST_BOOTSTRAP_ID;
  const answers = manifest.answers[bootstrapId];
  const basePackage = answers?.basePackage;
  const projectName = answers?.projectName;
  if (!basePackage || !projectName) {
    throw new Error(
      `${adapterId}: requires '${bootstrapId}' to have run first; basePackage/projectName not in manifest`,
    );
  }
  return { basePackage, projectName };
}

/**
 * Renders the shared sources plus the matching
 * build-system module files, both from the layout's tree.
 */
export async function jvmSharedPersistenceFiles(
  ctx: Ctx,
  layout: JvmLayoutPaths,
  vars: Readonly<Record<string, string>>,
): Promise<ContributionFile[]> {
  const suffix = layoutSuffix(layout);
  const [sources, build] = await Promise.all([
    ctx.templates.render(`${SHARED_TEMPLATE_ROOT}/java${suffix}`, '', vars),
    ctx.templates.render(
      `${SHARED_TEMPLATE_ROOT}/build${suffix}/${jvmBuildSystem(ctx.manifest.tags)}`,
      '',
      vars,
    ),
  ]);
  return [...sources, ...build];
}

/** The persistence modules, with the framework's unit-of-work impl. */
const moduleNames = (layout: JvmLayoutPaths, uowModule: string): readonly string[] => [
  layout.infra('greeting-log/jdbc'),
  layout.infra('greeting-log/fake'),
  layout.infra(`unit-of-work/${uowModule}`),
  layout.infra('unit-of-work/fake'),
];

/**
 * Registers the four persistence modules with the build: a
 * `settings.gradle.kts` include block under Gradle, `<module>`
 * entries in the root pom under Maven.
 */
export function moduleRegistrationPatch(
  buildSystem: JvmBuildSystem,
  adapterId: string,
  uowModule: string,
  layout: JvmLayoutPaths,
): ContributionPatch {
  const modules = moduleNames(layout, uowModule);
  const guardModule = layout.infra('greeting-log/jdbc');
  if (buildSystem === 'maven') {
    const entries = modules.map((m) => `    <module>${m}</module>`).join('\n');
    return {
      target: 'pom.xml',
      apply: eolAware((existing) => {
        if (existing.includes(`<module>${guardModule}</module>`)) return existing;
        if (!existing.includes(MAVEN_MODULES_END)) {
          throw new PathConflictError('pom.xml', adapterId, '<modules> element');
        }
        return existing.replace(MAVEN_MODULES_END, `${entries}\n${MAVEN_MODULES_END}`);
      }),
    };
  }
  const includes = modules.map((m) => `include("${layout.gradleProject(m)}")`).join('\n');
  return {
    target: 'settings.gradle.kts',
    apply: (existing) => {
      if (existing.includes(`include("${layout.gradleProject(guardModule)}")`)) return existing;
      const eol = eolOf(existing);
      return `${existing.trimEnd()}${withEol(`\n${includes}\n`, eol)}`;
    },
  };
}

const mavenDependency = (basePackage: string, artifactId: string, scope?: string): string =>
  `    <dependency>
      <groupId>${basePackage}</groupId>
      <artifactId>${artifactId}</artifactId>
      <version>\${project.version}</version>${scope === undefined ? '' : `\n      <scope>${scope}</scope>`}
    </dependency>`;

/**
 * Adds the assembly's project dependencies on the JDBC repository
 * and the framework's unit-of-work adapter. The anchor is the
 * dependency on the REST transport contract that every assembly
 * declares — `application/rest/contract` under the flat trisection,
 * the module's `user-side/api/contract` under the modulith.
 */
export function executableProjectDepsPatch(
  buildSystem: JvmBuildSystem,
  basePackage: string,
  uowModule: string,
  layout: JvmLayoutPaths,
): ContributionPatch {
  const jdbcModule = layout.infra('greeting-log/jdbc');
  const uowModuleDir = layout.infra(`unit-of-work/${uowModule}`);
  if (buildSystem === 'maven') {
    const guard = layout.mavenArtifact(jdbcModule);
    const anchor = mavenDependency(basePackage, layout.mavenArtifact(layout.restContract));
    const deps = [
      mavenDependency(basePackage, guard),
      mavenDependency(basePackage, layout.mavenArtifact(uowModuleDir)),
    ].join('\n');
    return {
      target: mavenAssemblyTarget(layout),
      apply: eolAware((existing) => {
        if (existing.includes(guard)) return existing;
        return existing.replace(anchor, `${anchor}\n${deps}`);
      }),
    };
  }
  const guard = layout.gradleProject(jdbcModule);
  const anchor = `implementation(project("${layout.gradleProject(layout.restContract)}"))`;
  const deps = `    implementation(project("${guard}"))
    implementation(project("${layout.gradleProject(uowModuleDir)}"))`;
  return {
    target: gradleAssemblyTarget(layout),
    apply: eolAware((existing) => {
      if (existing.includes(guard)) return existing;
      return existing.replace(anchor, `${anchor}\n${deps}`);
    }),
  };
}

/** The canonical fakes the greeting-log handler tests compile against. */
const fakeModules = (layout: JvmLayoutPaths): readonly string[] => [
  layout.infra('clock/fake'),
  layout.infra('greeting-log/fake'),
  layout.infra('unit-of-work/fake'),
];

/**
 * Adds the domain-core module's test dependencies on the canonical
 * fakes so the greeting-log handler tests compile.
 */
export function coreTestDepsPatch(
  buildSystem: JvmBuildSystem,
  basePackage: string,
  layout: JvmLayoutPaths,
): ContributionPatch {
  const modules = fakeModules(layout);
  const guardModule = layout.infra('greeting-log/fake');
  if (buildSystem === 'maven') {
    const guard = layout.mavenArtifact(guardModule);
    const deps = modules
      .map((m) => mavenDependency(basePackage, layout.mavenArtifact(m), 'test'))
      .join('\n');
    return {
      target: `${layout.domainCore}/pom.xml`,
      apply: eolAware((existing) => {
        if (existing.includes(guard)) return existing;
        return existing.replace(MAVEN_DEPENDENCIES_END, `${deps}\n${MAVEN_DEPENDENCIES_END}`);
      }),
    };
  }
  const guard = layout.gradleProject(guardModule);
  const block = `dependencies {
${modules.map((m) => `    testImplementation(project("${layout.gradleProject(m)}"))`).join('\n')}
}`;
  return {
    target: `${layout.domainCore}/build.gradle.kts`,
    apply: eolAware((existing) => {
      if (existing.includes(guard)) return existing;
      return `${existing.trimEnd()}\n\n${block}\n`;
    }),
  };
}

/**
 * The guarded `### Persistence` README section, shared verbatim, at its
 * rank among the project's others (`rank.ts`).
 */
export function persistenceReadmePatch(
  layout: JvmLayoutPaths,
  engine: SqlEngineSpec,
  tags: readonly Tag[],
): ContributionPatch {
  return {
    target: 'README.md',
    apply: eolAware((existing) => {
      if (existing.includes(README_MARKER)) return existing;
      return placeReadmeSection(existing, readmeSection(layout, engine), tags);
    }),
  };
}

/** True when the observability vertical is recorded on the manifest. */
export function observabilityInstalled(manifest: ManifestV2): boolean {
  return manifest.verticals.some((v) => v.id === 'observability');
}

/** Template vars every JVM persistence tree renders with. */
export function jvmPersistenceVars(
  basePackage: string,
  projectName: string,
  layout: JvmLayoutPaths,
  engine: SqlEngineSpec,
): Readonly<Record<string, string>> {
  return {
    basePackage,
    projectName,
    pkgPath: packageToPath(basePackage),
    // The JDBC contract test applies `migrations/sql` itself, and both
    // build systems run a test from its own module directory — so the
    // way back to the root is layout-dependent: three levels under the
    // flat trisection, five under the modulith.
    migrationsFromJdbcModule: `${layout.upToRoot(layout.infra('greeting-log/jdbc'))}migrations/sql`,
    // The engine dial, spelled the way the templates consume it: the
    // Testcontainers image + container class, the driver's plain
    // DataSource, the build coordinates, and the SQL spellings that
    // differ between engines.
    engineId: engine.id,
    engineName: engine.name,
    dbImage: engine.image,
    tcPackage: engine.testcontainers.containerPackage,
    tcClass: engine.testcontainers.containerClass,
    tcArtifact: engine.testcontainers.artifactId,
    dsClass: engine.testDataSource.className,
    dsFqcn: engine.testDataSource.fqcn,
    truncateGreetingSql: engine.sql.truncateGreeting,
    jdbcDriverGroupId: engine.jdbcDriver.groupId,
    jdbcDriverArtifactId: engine.jdbcDriver.artifactId,
    jdbcDriverVersion: engine.jdbcDriver.version,
    flywayModuleArtifactId: engine.flywayModule.artifactId,
  };
}
