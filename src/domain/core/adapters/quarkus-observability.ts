/**
 * `observability/quarkus-observability` adapter — layers three
 * capabilities onto the Quarkus REST walking skeleton:
 *
 *   - **health**: liveness + readiness probe endpoints (SmallRye
 *     Health, `/q/health/*`) plus a template readiness check to hang
 *     real dependency checks on;
 *   - **request-context**: one filter that extracts-or-mints the
 *     `X-Correlation-Id` (and optional `X-Tenant-Id`) header into a
 *     request-scoped context + the MDC, and echoes it on the
 *     response — so every log line of a request is correlated;
 *   - **telemetry**: OpenTelemetry wiring (traces + metrics over
 *     OTLP) with one example span enrichment and one example counter
 *     in the filter.
 *
 * The adapter renders its template tree under
 * `assets/composition/observability/quarkus-observability/` and
 * patches what the walking-skeleton bootstrap wrote: the executable
 * module's build file (Gradle or Maven, selected from the manifest's
 * `pkg.*` tag) gains the observability dependencies, and the runtime
 * config gains probe/telemetry settings and an MDC-bearing log
 * format. Patch anchors are the lines the `jvm-build` trees emit;
 * every patch is guarded so re-installing is a no-op.
 *
 * Reads `basePackage`/`projectName` from the REST bootstrap's manifest
 * answers — the vertical therefore requires the walking skeleton to
 * have run first (greenfield stacks order it so; brownfield `keel add
 * observability` finds the answers in the manifest).
 */

import { jvmBuildSystem } from './jvm-build-system.js';
import { jvmLayout, type JvmLayoutPaths } from './jvm-module-layout.js';
import { QUARKUS_REST_BOOTSTRAP_ID } from './quarkus-rest-bootstrap.js';
import { placeReadmeSection } from '../rank.js';
import { eolAware, packageToPath } from '../util.js';
import type { Adapter, ContributionPatch, ManifestV2 } from '../../contract/composition.js';

export const QUARKUS_OBSERVABILITY_ID = 'observability/quarkus-observability';

const TEMPLATE_ID = 'composition/observability/quarkus-observability/templates';

/**
 * Observability is assembly-level: correlation, probes and telemetry
 * belong to the deployment unit, not to any one bounded context. Both
 * layouts therefore target the module that runs — `application/…` under
 * the modulith, the lone executable under the flat trisection.
 */
const gradleTarget = (l: JvmLayoutPaths): string => `${l.restRuntime}/build.gradle.kts`;
const mavenTarget = (l: JvmLayoutPaths): string => `${l.restRuntime}/pom.xml`;
const propertiesTarget = (l: JvmLayoutPaths): string =>
  `${l.restRuntime}/src/main/resources/application.properties`;

/** Substring proving the build patch already applied. */
const DEPS_GUARD = 'quarkus-smallrye-health';
const GRADLE_ANCHOR = 'implementation("io.quarkus:quarkus-rest-jackson")';
const GRADLE_DEPS = `    implementation("io.quarkus:quarkus-smallrye-health")
    implementation("io.quarkus:quarkus-opentelemetry")`;
const MAVEN_ANCHOR = '<artifactId>quarkus-rest-jackson</artifactId>\n    </dependency>';
const MAVEN_DEPS = `    <dependency>
      <groupId>io.quarkus</groupId>
      <artifactId>quarkus-smallrye-health</artifactId>
    </dependency>
    <dependency>
      <groupId>io.quarkus</groupId>
      <artifactId>quarkus-opentelemetry</artifactId>
    </dependency>`;

const README_MARKER = '\n### Observability\n';

const readmeSection = (layout: JvmLayoutPaths): string =>
  `${README_MARKER}
Liveness \`GET /q/health/live\` (process up — restart on failure)
and readiness \`GET /q/health/ready\` (dependencies ok — gate
traffic on it; grow the shipped service-ready check with real
dependency checks). Every request gets a correlation id:
\`X-Correlation-Id\` is accepted or minted, echoed on the response, and
stamped on every log line (MDC), the OpenTelemetry span, and the
\`app.http.requests\` counter. Add more propagated fields (e.g. a tenant
id — \`X-Tenant-Id\` ships as the example) in the
\`${layout.restRuntimePkg.split('.').join('/')}/observability/RequestContext\` + filter
pair. Telemetry exports
over OTLP; point it at a collector with the standard \`OTEL_*\` env vars.
`;

const PROPERTIES_GUARD = '--- observability (installed by keel)';

const PROPERTIES_BLOCK = `# --- observability (installed by keel) ---------------------------------
# Health probes (SmallRye Health): liveness = /q/health/live,
# readiness = /q/health/ready — point the orchestrator's probes there.
# OpenTelemetry ships traces + metrics over OTLP; configure the target
# with the standard env vars (OTEL_EXPORTER_OTLP_ENDPOINT, defaults to
# http://localhost:4318) — nothing to change here per environment.
# Every request is traced, as on the other stacks; lower the ratio
# (0.0–1.0) once the traffic makes that too much.
quarkus.otel.traces.sampler.arg=1.0
quarkus.otel.metrics.enabled=true
quarkus.otel.logs.enabled=true
# No collector runs in dev/test, so keep the SDK quiet there. Remove
# the %dev override to watch telemetry from \`quarkus dev\` against a
# local collector.
%dev.quarkus.otel.sdk.disabled=true
%test.quarkus.otel.sdk.disabled=true
`;

const LOG_FORMAT_PLAIN = 'quarkus.log.console.format=%-5p %m%n';
const LOG_FORMAT_MDC = 'quarkus.log.console.format=%-5p [corr=%X{correlationId}] %m%n';

/** Probe and telemetry settings, and the log format carrying the correlation id. */
function propertiesPatch(layout: JvmLayoutPaths): ContributionPatch {
  return {
    target: propertiesTarget(layout),
    apply: eolAware((existing) => {
      let next = existing;
      if (!next.includes(LOG_FORMAT_MDC)) next = next.replace(LOG_FORMAT_PLAIN, LOG_FORMAT_MDC);
      if (!next.includes(PROPERTIES_GUARD)) next = `${next.trimEnd()}\n\n${PROPERTIES_BLOCK}`;
      return next;
    }),
  };
}

/** The observability dependencies, in the build file the project has. */
function dependenciesPatch(layout: JvmLayoutPaths, maven: boolean): ContributionPatch {
  const [target, anchor, deps] = maven
    ? [mavenTarget(layout), MAVEN_ANCHOR, MAVEN_DEPS]
    : [gradleTarget(layout), GRADLE_ANCHOR, GRADLE_DEPS];
  return {
    target,
    apply: eolAware((existing) =>
      existing.includes(DEPS_GUARD) ? existing : existing.replace(anchor, `${anchor}\n${deps}`),
    ),
  };
}

/** The answers the REST bootstrap recorded at skeleton time. */
function restBootstrapAnswers(manifest: ManifestV2): { basePackage: string; projectName: string } {
  const answers = manifest.answers[QUARKUS_REST_BOOTSTRAP_ID];
  const basePackage = answers?.basePackage;
  const projectName = answers?.projectName;
  if (!basePackage || !projectName) {
    throw new Error(
      `${QUARKUS_OBSERVABILITY_ID}: requires '${QUARKUS_REST_BOOTSTRAP_ID}' to have run first; basePackage/projectName not in manifest`,
    );
  }
  return { basePackage, projectName };
}

export const quarkusObservabilityAdapter: Adapter = {
  id: QUARKUS_OBSERVABILITY_ID,
  vertical: 'observability',
  covers: ['health', 'request-context', 'telemetry'],
  predicate: { requires: ['framework.quarkus', 'arch.server-http', 'lang.java'] },
  async contribute(ctx) {
    const { basePackage, projectName } = restBootstrapAnswers(ctx.manifest);
    const layout = jvmLayout(ctx.manifest.tags);
    const files = await ctx.templates.render(
      `${TEMPLATE_ID}${layout.layout === 'modulith' ? '-modulith' : ''}`,
      '',
      { basePackage, projectName, pkgPath: packageToPath(basePackage) },
    );
    return {
      files,
      patches: [
        dependenciesPatch(layout, jvmBuildSystem(ctx.manifest.tags) === 'maven'),
        propertiesPatch(layout),
        {
          target: 'README.md',
          apply: eolAware((existing) => {
            if (existing.includes(README_MARKER)) return existing;
            return placeReadmeSection(existing, readmeSection(layout), ctx.manifest.tags);
          }),
        },
      ],
    };
  },
};
