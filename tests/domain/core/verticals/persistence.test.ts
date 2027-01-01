/**
 * Tests for the `persistence` vertical. The resolution block proves
 * the Quarkus/Java selection and the hard-fail on stacks without a
 * persistence adapter (no half-installs). The install blocks chain
 * `walking-skeleton` (→ `dev-env` → `observability`) then
 * `persistence` on one tree and assert the layered result: the
 * Unit-of-Work and greeting-log ports with their adapters and fakes,
 * module registration per build system, datasource + Flyway config,
 * the rewired composition root, the isolated `migrations/` unit, and
 * the compose database + migrations one-shot. The exported patch
 * helpers' drift guards are covered directly.
 */

import path from 'node:path';
import os from 'node:os';
import fs from 'fs-extra';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { rejectingPrompt } from '../../../../src/infrastructure/prompt/fake.js';
import { FakeLogger } from '../../../../src/infrastructure/commons/fake-logger.js';
import { ejsTemplateSource } from '../../../../src/infrastructure/template/ejs-template-source.js';
import { spawnProcessRunner } from '../../../../src/infrastructure/process/spawn-process-runner.js';
import { installVertical } from '../../../../src/domain/core/install.js';
import { devEnvVertical } from '../../../../src/domain/core/verticals/dev-env.js';
import { observabilityVertical } from '../../../../src/domain/core/verticals/observability.js';
import { persistenceVertical } from '../../../../src/domain/core/verticals/persistence.js';
import { walkingSkeletonVertical } from '../../../../src/domain/core/verticals/walking-skeleton.js';
import { agentHarnessVertical } from '../../../../src/domain/core/verticals/agent-harness.js';
import {
  PathConflictError,
  RefusalError,
  type PathConflictRefusal,
} from '../../../../src/domain/contract/refusal.js';
import { resolveVertical } from '../../../../src/domain/core/resolver.js';
import { DATABASE_COMPOSE_ID } from '../../../../src/domain/core/adapters/database-compose.js';
import { moduleRegistrationPatch } from '../../../../src/domain/core/adapters/jvm-persistence.js';
import { jvmLayout } from '../../../../src/domain/core/adapters/jvm-module-layout.js';
import { FLYWAY_MIGRATIONS_ID } from '../../../../src/domain/core/adapters/flyway-migrations.js';
import { LIQUIBASE_MIGRATIONS_ID } from '../../../../src/domain/core/adapters/liquibase-migrations.js';
import { MARIADB, POSTGRES } from '../../../../src/domain/core/adapters/persistence-engine.js';
import { databaseComposeAdapter } from '../../../../src/domain/core/adapters/database-compose.js';
import {
  persistencePropertiesBlock,
  QUARKUS_PERSISTENCE_ID,
} from '../../../../src/domain/core/adapters/quarkus-persistence.js';
import { GO_PERSISTENCE_ID } from '../../../../src/domain/core/adapters/go-persistence.js';
import { tsLayout } from '../../../../src/domain/core/adapters/ts-module-layout.js';
import {
  BASIC_LAYOUT_TAG,
  MODULITH_LAYOUT_TAG,
} from '../../../../src/domain/core/adapters/module-layout.js';
import {
  addPackageDependencies,
  patchMainTs,
  patchServerTs,
  TS_PERSISTENCE_ID,
} from '../../../../src/domain/core/adapters/ts-persistence.js';
import { emptyManifestV2, type ManifestV2 } from '../../../../src/domain/contract/manifest.js';
import { FsTree } from '../../../../src/infrastructure/tree/fs-tree.js';

const read = (tree: FsTree, p: string): string => tree.read(p)?.toString() ?? '';

const QUARKUS_JAVA = [
  'lang.java',
  'runtime.jvm',
  'framework.quarkus',
  'arch.hexagonal',
  'arch.server-http',
];

let cwds: string[] = [];

beforeEach(() => {
  cwds = [];
});

afterEach(async () => {
  await Promise.all(cwds.map((c) => fs.remove(c)));
});

const installChain = async (
  tags: string[],
  {
    devEnv = true,
    observability = false,
    harness = false,
    answers = {},
  }: {
    devEnv?: boolean;
    observability?: boolean;
    /** Install the agent harness after the skeleton, so harness declarations realize. */
    harness?: boolean;
    /**
     * Answers supplied to every install of the chain, as `--set` gives
     * them: each reaches only the adapter it is keyed to, held to the
     * choices its question offers these tags.
     */
    answers?: Record<string, Record<string, string>>;
  } = {},
): Promise<{ tree: FsTree; cwd: string; manifest: ManifestV2 }> => {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'keel-persistence-'));
  cwds.push(cwd);
  const tree = new FsTree(cwd);
  let manifest: ManifestV2 = {
    ...emptyManifestV2('2026-08-11T00:00:00Z', '0.0.0-test'),
    tags,
  };
  const deps = {
    supplied: answers,
    tree,
    mode: 'non-interactive' as const,
    prompt: rejectingPrompt,
    logger: new FakeLogger(),
    cwd,
    templates: ejsTemplateSource,
    processes: spawnProcessRunner,
    now: () => '2026-08-11T12:00:00Z',
  };
  const skeleton = await installVertical({ vertical: walkingSkeletonVertical, manifest, ...deps });
  manifest = skeleton.manifest;
  if (harness) {
    const kit = await installVertical({ vertical: agentHarnessVertical, manifest, ...deps });
    manifest = kit.manifest;
  }
  if (devEnv) {
    const dev = await installVertical({ vertical: devEnvVertical, manifest, ...deps });
    manifest = dev.manifest;
  }
  if (observability) {
    const obs = await installVertical({ vertical: observabilityVertical, manifest, ...deps });
    manifest = obs.manifest;
  }
  const persistence = await installVertical({ vertical: persistenceVertical, manifest, ...deps });
  return { tree, cwd, manifest: persistence.manifest };
};

describe('persistence resolution (per-stack adapter by predicate)', () => {
  it('selects the Quarkus adapter plus the language-agnostic siblings on quarkus-rest (Java)', () => {
    const adapters = resolveVertical(persistenceVertical, [...QUARKUS_JAVA, 'pkg.gradle']);
    expect(adapters.map((a) => a.id).sort()).toEqual([
      DATABASE_COMPOSE_ID,
      FLYWAY_MIGRATIONS_ID,
      LIQUIBASE_MIGRATIONS_ID,
      QUARKUS_PERSISTENCE_ID,
    ]);
    // The migrations one-shot patches after the database it gates on.
    expect(adapters.map((a) => a.id).indexOf(FLYWAY_MIGRATIONS_ID)).toBeGreaterThan(
      adapters.map((a) => a.id).indexOf(DATABASE_COMPOSE_ID),
    );
  });

  it.each([
    [
      'ts-http',
      ['lang.typescript', 'runtime.node', 'arch.hexagonal', 'arch.server-http', 'pkg.npm'],
      TS_PERSISTENCE_ID,
    ],
    [
      'go-http',
      ['lang.go', 'pkg.go-modules', 'arch.hexagonal', 'arch.server-http'],
      GO_PERSISTENCE_ID,
    ],
  ])('selects the per-stack adapter on %s', (_label, tags, adapterId) => {
    const adapters = resolveVertical(persistenceVertical, tags);
    expect(adapters.map((a) => a.id).sort()).toEqual(
      [DATABASE_COMPOSE_ID, FLYWAY_MIGRATIONS_ID, LIQUIBASE_MIGRATIONS_ID, adapterId].sort(),
    );
  });

  it.each([
    [
      'quarkus-cli (no HTTP shape)',
      ['lang.java', 'runtime.jvm', 'framework.quarkus', 'arch.hexagonal', 'arch.cli'],
    ],
    [
      'web-components (no server, no persistence)',
      ['framework.web-components', 'arch.hexagonal', 'arch.spa', 'pkg.npm'],
    ],
  ])('hard-fails on %s instead of half-installing', (_label, tags) => {
    expect(() => resolveVertical(persistenceVertical, tags)).toThrow(RefusalError);
  });
});

describe('persistence install on go-http', () => {
  it('lays the Go slice: ports, pgx adapters, fakes, decorator, patched main', async () => {
    const tags = ['lang.go', 'pkg.go-modules', 'arch.hexagonal', 'arch.server-http'];
    const { tree } = await installChain(tags);

    expect(tree.exists('internal/domain/unitofwork.go')).toBe(true);
    expect(tree.exists('internal/domain/greetinglog.go')).toBe(true);
    expect(tree.exists('internal/infra/postgres/postgres.go')).toBe(true);
    expect(tree.exists('internal/infra/greetinglogfake/greetinglog.go')).toBe(true);
    expect(tree.exists('internal/infra/uowfake/uow.go')).toBe(true);
    expect(read(tree, 'internal/app/resthttp/greetings.go')).toContain('func WithGreetings(');
    const main = read(tree, 'cmd/http/main.go');
    expect(main).toContain('postgres.NewPool(context.Background())');
    expect(main).toContain('resthttp.WithGreetings(resthttp.NewHandler(greeter), greetings)');
    expect(main).toContain('"context"');
    expect(read(tree, 'internal/infra/postgres/postgres.go')).toContain(
      'postgres://app:app@localhost:5432/walking_skeleton',
    );
    expect(read(tree, 'internal/infra/postgres/postgres_test.go')).toContain(
      'testcontainers-go/modules/postgres',
    );
  });

  it('wires the persistence slice into the observability-shaped main too', async () => {
    const tags = ['lang.go', 'pkg.go-modules', 'arch.hexagonal', 'arch.server-http'];
    const { tree } = await installChain(tags, { observability: true });
    const main = read(tree, 'cmd/http/main.go');
    expect(main).toContain('resthttp.WithGreetings(resthttp.NewHandler(greeter), greetings)');
    expect(main).toContain('observability.RequestContext');
    expect(main.match(/"context"/g)?.length).toBe(1);
  });
});

describe('persistence composes its section into the family kit’s docs', () => {
  it('lands in the JVM infrastructure doc, beside the layer section', async () => {
    const jvm = await installChain([...QUARKUS_JAVA, 'pkg.gradle'], { harness: true });
    const infrastructure = read(jvm.tree, 'infrastructure/AGENTS.md');
    expect(infrastructure).toContain('<!-- keel:layer:begin -->');
    expect(infrastructure).toContain('<!-- keel:persistence:begin -->\n\n## Persistence');
    expect(infrastructure.indexOf('keel:layer:begin')).toBeLessThan(
      infrastructure.indexOf('keel:persistence:begin'),
    );
    expect(infrastructure).toContain('`JdbcGreetingLogTest`');
    expect(read(jvm.tree, 'infrastructure/CLAUDE.md')).toBe('@AGENTS.md\n');
    expect(read(jvm.tree, 'AGENTS.md')).toContain('](infrastructure/AGENTS.md)');
  });

  it('realizes nothing without the harness', async () => {
    const { tree } = await installChain([...QUARKUS_JAVA, 'pkg.gradle']);
    expect(tree.exists('infrastructure/AGENTS.md')).toBe(false);
  });
});

describe('persistence install on ts-http (npm)', () => {
  it('lays the TS slice: workspace packages, barrel exports, server + main wiring', async () => {
    const tags = [
      'lang.typescript',
      'runtime.node',
      'arch.hexagonal',
      'arch.server-http',
      'pkg.npm',
    ];
    const { tree } = await installChain(tags);

    expect(tree.exists('domain/contract/src/unit-of-work.ts')).toBe(true);
    expect(read(tree, 'domain/contract/src/index.ts')).toContain(
      "export * from './greeting-log.ts';",
    );
    expect(read(tree, 'domain/core/src/index.ts')).toContain('greeting-log-handlers');
    expect(tree.exists('infrastructure/greeting-log/src/pg-greeting-log.ts')).toBe(true);
    expect(tree.exists('infrastructure/unit-of-work/src/pg-unit-of-work.ts')).toBe(true);
    const restPackage = read(tree, 'application/rest/package.json');
    expect(restPackage).toContain('"@acme/infrastructure-greeting-log": "*"');
    expect(restPackage).toContain('"@acme/infrastructure-unit-of-work": "*"');
    const server = read(tree, 'application/rest/src/server.ts');
    expect(server).toContain("if (url.pathname === '/greetings') {");
    const main = read(tree, 'application/rest/src/main.ts');
    expect(main).toContain(
      'createRecordGreetingHandler(greetingLog, systemClock, createPgUnitOfWork(pool))',
    );
    expect(read(tree, 'infrastructure/unit-of-work/src/pool.ts')).toContain(
      'postgres://app:app@localhost:5432/walking_skeleton',
    );
    // The SQL adapter's contract test ships Testcontainers-backed.
    expect(read(tree, 'infrastructure/greeting-log/tests/pg-greeting-log.test.ts')).toContain(
      'PostgreSqlContainer',
    );
    const compose = read(tree, 'dev/compose.yaml');
    expect(compose).toContain('image: postgres:19-alpine');
    expect(compose).toContain('build: ../migrations');
  });
});

describe('persistence install on quarkus-rest (Gradle)', () => {
  it('lays the full slice: ports, adapters, fakes, wiring, config, migrations, compose', async () => {
    const { tree } = await installChain([...QUARKUS_JAVA, 'pkg.gradle']);

    // Ports in domain/contract, adapters + fakes under infrastructure/.
    expect(tree.exists('domain/contract/src/main/java/com/example/contract/UnitOfWork.java')).toBe(
      true,
    );
    expect(
      tree.exists(
        'domain/contract/src/main/java/com/example/contract/greetinglog/GreetingLog.java',
      ),
    ).toBe(true);
    expect(
      tree.exists(
        'infrastructure/greeting-log/jdbc/src/main/java/com/example/greetinglog/jdbc/JdbcGreetingLog.java',
      ),
    ).toBe(true);
    expect(
      tree.exists(
        'infrastructure/greeting-log/fake/src/main/java/com/example/greetinglog/fake/FakeGreetingLog.java',
      ),
    ).toBe(true);
    expect(
      tree.exists(
        'infrastructure/unit-of-work/jta/src/main/java/com/example/unitofwork/jta/JtaUnitOfWork.java',
      ),
    ).toBe(true);
    expect(
      tree.exists(
        'infrastructure/unit-of-work/fake/src/main/java/com/example/unitofwork/fake/FakeUnitOfWork.java',
      ),
    ).toBe(true);

    // The Testcontainers contract test ships with the JDBC adapter.
    const jdbcTest = read(
      tree,
      'infrastructure/greeting-log/jdbc/src/test/java/com/example/greetinglog/jdbc/JdbcGreetingLogTest.java',
    );
    expect(jdbcTest).toContain('@Testcontainers(disabledWithoutDocker = true)');
    expect(jdbcTest).toContain('filesystem:../../../migrations/sql');

    // Modules registered and dependencies patched (Gradle).
    const settings = read(tree, 'settings.gradle.kts');
    expect(settings).toContain('include(":infrastructure:greeting-log:jdbc")');
    expect(settings).toContain('include(":infrastructure:unit-of-work:fake")');
    const executableBuild = read(tree, 'application/rest/executable/build.gradle.kts');
    expect(executableBuild).toContain('io.quarkus:quarkus-jdbc-postgresql');
    expect(executableBuild).toContain('io.quarkus:quarkus-flyway');
    expect(executableBuild).toContain('org.flywaydb:flyway-database-postgresql');
    expect(executableBuild).toContain(
      'implementation(project(":infrastructure:greeting-log:jdbc"))',
    );
    expect(executableBuild).toContain(
      'implementation(project(":infrastructure:unit-of-work:jta"))',
    );
    const coreBuild = read(tree, 'domain/core/build.gradle.kts');
    expect(coreBuild).toContain('testImplementation(project(":infrastructure:greeting-log:fake"))');
    expect(coreBuild).toContain('testImplementation(project(":infrastructure:clock:fake"))');

    // Runtime config: env-only prod, compose db in dev, Dev Services
    // in test, migrations disabled outside dev/test.
    const properties = read(
      tree,
      'application/rest/executable/src/main/resources/application.properties',
    );
    expect(properties).toContain('quarkus.datasource.db-kind=postgresql');
    expect(properties).toContain('%prod.quarkus.datasource.jdbc.url=${DB_URL}');
    expect(properties).toContain(
      '%dev.quarkus.datasource.jdbc.url=jdbc:postgresql://localhost:5432/walking_skeleton',
    );
    expect(properties).toContain('quarkus.flyway.migrate-at-start=false');
    expect(properties).toContain('%test.quarkus.flyway.migrate-at-start=true');
    expect(properties).toContain('quarkus.datasource.health.enabled=true');
    expect(properties).not.toContain('quarkus.datasource.jdbc.telemetry=true');

    // The composition root is NOT rewired: the handlers carry
    // @DomainHandler and PersistenceProducer already exposes their
    // ports as beans, so ArC discovers the whole slice.
    const recordHandler = read(
      tree,
      'domain/core/src/main/java/com/example/core/greetinglog/RecordGreetingHandler.java',
    );
    expect(recordHandler).toContain('@DomainHandler');
    const producer = read(
      tree,
      'application/rest/executable/src/main/java/com/example/rest/MediatorProducer.java',
    );
    expect(producer).toContain('mediator(Instance<Handler<?, ?>> handlers)');
    expect(producer).not.toContain('RecordGreetingHandler');

    // The isolated migrations unit.
    expect(read(tree, 'migrations/sql/V1__create_greeting.sql')).toContain('create table greeting');
    const dockerfile = read(tree, 'migrations/Dockerfile');
    expect(dockerfile).toContain('FROM flyway/flyway:13-alpine');
    expect(dockerfile).toContain('CMD ["migrate"]');
    expect(read(tree, 'migrations/README.md')).toContain('walking-skeleton-migrations');

    // Compose: database + healthcheck-gated one-shot + volume.
    const compose = read(tree, 'dev/compose.yaml');
    expect(compose).toContain('db:');
    expect(compose).toContain('image: postgres:19-alpine');
    expect(compose).toContain('POSTGRES_DB: walking_skeleton');
    expect(compose).toContain('pg_isready -U app -d walking_skeleton');
    expect(compose).toContain('build: ../migrations');
    expect(compose).toContain('FLYWAY_URL: jdbc:postgresql://db:5432/walking_skeleton');
    expect(compose).toContain('condition: service_healthy');
    expect(compose).toMatch(/volumes:\n {2}db-data:/);
    // The volume mounts the image's own VOLUME, which for PostgreSQL
    // 18 is /var/lib/postgresql — PGDATA moved down into a
    // version-scoped subdirectory and the entrypoint now *refuses to
    // start* when it finds a volume still mounted at the old
    // /var/lib/postgresql/data (docker-library/postgres#1259). The
    // literal path is the assertion: nothing else in the suite boots
    // this container.
    expect(compose).toContain('- db-data:/var/lib/postgresql\n');
    expect(compose).not.toContain('/var/lib/postgresql/data');

    // README sections and the REST slice.
    const readme = read(tree, 'README.md');
    expect(readme).toContain('### Persistence');
    expect(readme).toContain('### Database');
    expect(
      tree.exists(
        'application/rest/executable/src/main/java/com/example/rest/GreetingLogResource.java',
      ),
    ).toBe(true);
    expect(
      tree.exists(
        'application/rest/executable/src/main/java/com/example/rest/PersistenceProducer.java',
      ),
    ).toBe(true);
  });

  it('records the capability tags on the manifest', async () => {
    const { manifest } = await installChain([...QUARKUS_JAVA, 'pkg.gradle']);
    expect(manifest.tags).toContain('db.postgres');
    expect(manifest.tags).toContain('db.migrations.flyway');
    expect(manifest.verticals.map((v) => v.id)).toContain('persistence');
  });

  it('turns JDBC telemetry on when the observability vertical is already installed', async () => {
    const { tree } = await installChain([...QUARKUS_JAVA, 'pkg.gradle'], { observability: true });
    const properties = read(
      tree,
      'application/rest/executable/src/main/resources/application.properties',
    );
    expect(properties).toContain('quarkus.datasource.jdbc.telemetry=true');
  });

  it('creates dev/compose.yaml from the seed when dev-env is absent', async () => {
    const { tree } = await installChain([...QUARKUS_JAVA, 'pkg.gradle'], { devEnv: false });
    const compose = read(tree, 'dev/compose.yaml');
    expect(compose).toContain('name: walking-skeleton-dev');
    expect(compose).toContain('db:');
    expect(compose).toContain('migrations:');
    expect(compose).not.toContain('services: {}');
  });
});

describe('persistence install on quarkus-rest (Maven)', () => {
  it('registers the modules and dependencies through the poms', async () => {
    const { tree } = await installChain([...QUARKUS_JAVA, 'pkg.maven']);

    const rootPom = read(tree, 'pom.xml');
    expect(rootPom).toContain('<module>infrastructure/greeting-log/jdbc</module>');
    expect(rootPom).toContain('<module>infrastructure/unit-of-work/fake</module>');
    const executablePom = read(tree, 'application/rest/executable/pom.xml');
    expect(executablePom).toContain('<artifactId>quarkus-jdbc-postgresql</artifactId>');
    expect(executablePom).toContain('<artifactId>quarkus-flyway</artifactId>');
    expect(executablePom).toContain('<artifactId>infrastructure-greeting-log-jdbc</artifactId>');
    expect(executablePom).toContain('<artifactId>infrastructure-unit-of-work-jta</artifactId>');
    const corePom = read(tree, 'domain/core/pom.xml');
    expect(corePom).toContain('<artifactId>infrastructure-greeting-log-fake</artifactId>');
    expect(corePom).toContain('<artifactId>infrastructure-clock-fake</artifactId>');
    expect(corePom).toContain('<scope>test</scope>');
    expect(tree.exists('infrastructure/greeting-log/jdbc/pom.xml')).toBe(true);
    expect(tree.exists('infrastructure/unit-of-work/jta/pom.xml')).toBe(true);
  });
});

const BASIC_LAYOUT = jvmLayout([]);
const MODULITH_LAYOUT = jvmLayout([MODULITH_LAYOUT_TAG]);
/** The refusal a patch throws, for a test to read its fields. */
const thrownBy = (patch: () => unknown): PathConflictRefusal => {
  try {
    patch();
  } catch (error) {
    expect(error).toBeInstanceOf(PathConflictError);
    return (error as PathConflictError).refusal;
  }
  throw new Error('expected the patch to refuse');
};

describe('persistence patch helpers', () => {
  it('refuses a root pom with no <modules> element to register the modules in', () => {
    const patch = moduleRegistrationPatch(
      'maven',
      QUARKUS_PERSISTENCE_ID,
      'narayana',
      BASIC_LAYOUT,
    );

    expect(thrownBy(() => patch.apply('<project/>\n'))).toMatchObject({
      path: 'pom.xml',
      adapterId: QUARKUS_PERSISTENCE_ID,
      anchor: '<modules> element',
    });
  });

  it('merges package.json dependencies without clobbering existing entries', () => {
    const pkg = JSON.stringify({ name: 'x', dependencies: { pg: '^8.0.0' } }, null, 2);
    const patched = addPackageDependencies(pkg, 'dependencies', {
      pg: '^9.9.9',
      '@acme/infrastructure-unit-of-work': '*',
    });
    const parsed = JSON.parse(patched) as { dependencies: Record<string, string> };
    expect(parsed.dependencies['pg']).toBe('^8.0.0');
    expect(parsed.dependencies['@acme/infrastructure-unit-of-work']).toBe('*');
    expect(addPackageDependencies(patched, 'dependencies', { pg: '^9.9.9' })).toBe(patched);
  });

  it('refuses TS entrypoints that lost their anchors as files in the way, naming them', () => {
    // Both anchors are layout-derived — the package the assembly
    // imports the domain from is the whole difference between them —
    // so the guard is exercised under each layout rather than one.
    for (const tag of [BASIC_LAYOUT_TAG, MODULITH_LAYOUT_TAG]) {
      const layout = tsLayout([tag], 'acme');
      expect(thrownBy(() => patchServerTs(layout)('const custom = true;'))).toMatchObject({
        path: 'application/rest/src/server.ts',
        adapterId: TS_PERSISTENCE_ID,
        anchor: `import of greetCommand and GREET_REJECTED from '${layout.contractPkg}'`,
      });
      const contractImport = `import { greetCommand, GREET_REJECTED } from '${layout.contractPkg}';`;
      expect(thrownBy(() => patchServerTs(layout)(`${contractImport}\n`))).toMatchObject({
        path: 'application/rest/src/server.ts',
        adapterId: TS_PERSISTENCE_ID,
        anchor: "check for the '/greet' route",
      });
      expect(thrownBy(() => patchMainTs(layout)('const custom = true;'))).toMatchObject({
        path: 'application/rest/src/main.ts',
        adapterId: TS_PERSISTENCE_ID,
        anchor:
          tag === MODULITH_LAYOUT_TAG
            ? `import of createGreetHandler from '${layout.corePkg}'`
            : `import of createGreetHandler and createRegistryMediator from '${layout.corePkg}'`,
      });
      const domainImport =
        tag === MODULITH_LAYOUT_TAG
          ? `import { createGreetHandler } from '${layout.corePkg}';`
          : `import { createGreetHandler, createRegistryMediator } from '${layout.corePkg}';`;
      // No array, and an array with a comment among its entries, which
      // splitting on commas would re-emit as an entry — a hole.
      for (const mediator of [
        '',
        'const mediator = createRegistryMediator([createGreetHandler(), /* more here */]);\n',
      ]) {
        expect(thrownBy(() => patchMainTs(layout)(`${domainImport}\n${mediator}`))).toMatchObject({
          path: 'application/rest/src/main.ts',
          adapterId: TS_PERSISTENCE_ID,
          anchor: "'createRegistryMediator([…])' call holding only handlers",
        });
      }
    }
  });

  it('keeps the telemetry line out of the properties block until observability is installed', () => {
    expect(persistencePropertiesBlock('app_db', false, BASIC_LAYOUT, POSTGRES)).not.toContain(
      'quarkus.datasource.jdbc.telemetry',
    );
    expect(persistencePropertiesBlock('app_db', true, BASIC_LAYOUT, POSTGRES)).toContain(
      'quarkus.datasource.jdbc.telemetry=true',
    );
    expect(persistencePropertiesBlock('app_db', true, BASIC_LAYOUT, POSTGRES)).toContain(
      'jdbc:postgresql://localhost:5432/app_db',
    );
    // The assembly sits three directories deep under `basic` and two
    // under the modulith, so Flyway's filesystem location follows.
    expect(persistencePropertiesBlock('app_db', false, BASIC_LAYOUT, POSTGRES)).toContain(
      'filesystem:../../../migrations/sql',
    );
    expect(persistencePropertiesBlock('app_db', false, MODULITH_LAYOUT, POSTGRES)).toContain(
      'filesystem:../../migrations/sql',
    );
  });
});

describe('the persistence dials (engine + migrations tool)', () => {
  it('declares both dials as sticky questions on database-compose', () => {
    const questions = databaseComposeAdapter.questions ?? [];
    expect(questions.map((q) => q.id)).toEqual(['engine', 'migrations']);
    expect(questions.every((q) => q.memory === 'sticky')).toBe(true);
    expect(questions.map((q) => q.default)).toEqual(['postgres', 'flyway']);
  });

  it('threads mariadb through the whole Quarkus slice', async () => {
    const { tree, manifest } = await installChain([...QUARKUS_JAVA, 'pkg.gradle'], {
      answers: { [DATABASE_COMPOSE_ID]: { engine: 'mariadb' } },
    });

    // Runtime config: db-kind, Dev Services image and the %dev url
    // all follow the dial.
    const properties = read(
      tree,
      'application/rest/executable/src/main/resources/application.properties',
    );
    expect(properties).toContain('quarkus.datasource.db-kind=mariadb');
    expect(properties).toContain('quarkus.datasource.devservices.image-name=mariadb:13');
    expect(properties).toContain(
      '%dev.quarkus.datasource.jdbc.url=jdbc:mariadb://localhost:3306/walking_skeleton',
    );

    // The build follows: driver + Flyway database module, in the
    // assembly and in the JDBC module's own test dependencies.
    const executableBuild = read(tree, 'application/rest/executable/build.gradle.kts');
    expect(executableBuild).toContain('io.quarkus:quarkus-jdbc-mariadb');
    expect(executableBuild).toContain('org.flywaydb:flyway-mysql');
    expect(executableBuild).not.toContain('flyway-database-postgresql');
    const jdbcBuild = read(tree, 'infrastructure/greeting-log/jdbc/build.gradle.kts');
    expect(jdbcBuild).toContain('org.mariadb.jdbc:mariadb-java-client:4.0.0');
    expect(jdbcBuild).toContain('org.testcontainers:testcontainers-mariadb:2.0.5');
    expect(jdbcBuild).toContain('org.flywaydb:flyway-mysql:13.15.0');

    // The contract test and the Testcontainers image follow the
    // chosen engine, per the dial's contract.
    const jdbcTest = read(
      tree,
      'infrastructure/greeting-log/jdbc/src/test/java/com/example/greetinglog/jdbc/JdbcGreetingLogTest.java',
    );
    expect(jdbcTest).toContain('new MariaDBContainer("mariadb:13")');
    expect(jdbcTest).toContain('import org.mariadb.jdbc.MariaDbDataSource;');
    expect(jdbcTest).toContain('statement.execute("truncate table greeting")');
    expect(jdbcTest).not.toContain('restart identity');

    // The adapter's time mapping and the schema speak the dialect.
    const jdbcAdapter = read(
      tree,
      'infrastructure/greeting-log/jdbc/src/main/java/com/example/greetinglog/jdbc/JdbcGreetingLog.java',
    );
    expect(jdbcAdapter).toContain('Timestamp.from(greetedAt)');
    expect(jdbcAdapter).not.toContain('OffsetDateTime');
    const migration = read(tree, 'migrations/sql/V1__create_greeting.sql');
    expect(migration).toContain('bigint auto_increment primary key');
    expect(migration).toContain('datetime(6) not null');

    // The dev environment follows: container, env dialect,
    // healthcheck, data dir, and the one-shot's JDBC url.
    const compose = read(tree, 'dev/compose.yaml');
    expect(compose).toContain('image: mariadb:13');
    expect(compose).toContain('MARIADB_DATABASE: walking_skeleton');
    expect(compose).toContain('MARIADB_RANDOM_ROOT_PASSWORD');
    expect(compose).toContain('healthcheck.sh');
    expect(compose).toContain('db-data:/var/lib/mysql');
    expect(compose).toContain('FLYWAY_URL: jdbc:mariadb://db:3306/walking_skeleton');

    // The choice is recorded: capability tag + sticky memory.
    expect(manifest.tags).toContain('db.mariadb');
    expect(manifest.tags).not.toContain('db.postgres');
    expect(manifest.answers[DATABASE_COMPOSE_ID]?.['engine']).toBe('mariadb');
  });

  it('does not take a non-postgres engine where the driver is postgres-only', async () => {
    // `mariadb` declares `runtime.jvm`, so off the JVM it is not one of
    // the question's choices at all — refused where the answer reaches
    // the dials' adapter, before it contributes a file.
    await expect(
      installChain(['lang.go', 'pkg.go-modules', 'arch.hexagonal', 'arch.server-http'], {
        answers: { [DATABASE_COMPOSE_ID]: { engine: 'mariadb' } },
      }),
    ).rejects.toMatchObject({
      code: 'keel.invalid-answer',
      message:
        "'mariadb' is not a choice for persistence/database-compose:engine; choices: postgres",
    });
  });

  it('lays the Liquibase migrations unit on ts-http when the dial says so', async () => {
    const tags = [
      'lang.typescript',
      'runtime.node',
      'arch.hexagonal',
      'arch.server-http',
      'pkg.npm',
    ];
    const { tree, manifest } = await installChain(tags, {
      answers: { [DATABASE_COMPOSE_ID]: { migrations: 'liquibase' } },
    });

    // The runner unit is Liquibase-shaped, wrapping the same SQL.
    const dockerfile = read(tree, 'migrations/Dockerfile');
    expect(dockerfile).toContain('FROM liquibase/liquibase:5.0-alpine');
    expect(dockerfile).toContain('CMD ["update"]');
    const changelog = read(tree, 'migrations/changelog.yaml');
    expect(changelog).toContain('sqlFile');
    expect(changelog).toContain('path: sql/V1__create_greeting.sql');
    const migration = read(tree, 'migrations/sql/V1__create_greeting.sql');
    expect(migration).toContain('timestamptz not null');

    // The one-shot follows the tool; nothing Flyway-shaped remains.
    const compose = read(tree, 'dev/compose.yaml');
    expect(compose).toContain('LIQUIBASE_COMMAND_URL: jdbc:postgresql://db:5432/walking_skeleton');
    expect(compose).not.toContain('FLYWAY_URL');
    expect(read(tree, 'README.md')).toContain('Liquibase');

    // The choice is recorded — and the Flyway adapter stood down.
    expect(manifest.tags).toContain('db.migrations.liquibase');
    expect(manifest.tags).not.toContain('db.migrations.flyway');
    expect(manifest.answers[DATABASE_COMPOSE_ID]?.['migrations']).toBe('liquibase');
  });

  it('does not take liquibase on a JVM stack, whose replay is Flyway-wired', async () => {
    await expect(
      installChain([...QUARKUS_JAVA, 'pkg.gradle'], {
        answers: { [DATABASE_COMPOSE_ID]: { migrations: 'liquibase' } },
      }),
    ).rejects.toMatchObject({
      code: 'keel.invalid-answer',
      message:
        "'liquibase' is not a choice for persistence/database-compose:migrations; choices: flyway",
    });
  });

  it('keeps the two engine spec records disjoint where the adapters branch', () => {
    // A second engine is one spec record; these are the fields the
    // adapters and templates read, so a new engine that forgets one
    // fails here rather than in an emitted project.
    for (const engine of [POSTGRES, MARIADB]) {
      expect(engine.jdbcUrl('h', 'd')).toContain(`:${engine.port}/d`);
      expect(engine.composeEnv('d')).toContain('d');
      expect(engine.healthcheckTest('d')).toMatch(/^\["CMD/);
      expect(engine.sql.truncateGreeting).toContain('truncate table greeting');
    }
    expect(MARIADB.quarkusDbKind).toBe('mariadb');
    expect(MARIADB.flywayModule.artifactId).toBe('flyway-mysql');
    expect(MARIADB.testcontainers.containerClass).toBe('MariaDBContainer');
  });
});
