/**
 * `code-style/jvm-format` adapter — Spotless for the JVM
 * stacks, on Gradle and Maven alike.
 *
 * The formatter behind it is prince-of-space, and the choice is
 * load-bearing: the two mainstream Java formatters
 * (google-java-format, palantir-java-format) are unconfigurable by
 * design, which makes a single cross-language style model impossible
 * to honour on Java. prince-of-space exposes exactly the knobs
 * EditorConfig speaks — indent style, indent size, line length — so
 * keel can render Java's formatter config from the same
 * {@link STYLE_MODEL} that produced `.editorconfig`. It ignores
 * `.editorconfig` itself, so this is a **co-render**, not a read.
 *
 * **`spotlessCheck` is deliberately kept out of `check`** —
 * `isEnforceCheck = false` on Gradle, and no `<executions>` binding
 * on Maven. That is the chosen enforcement model: the pre-commit
 * hook auto-fixes, CI verifies, and `./gradlew build` never fails
 * for formatting alone. Without this, a formatter disagreement would
 * break a freshly scaffolded project's very first build.
 *
 * The adapter also emits a deferred `spotlessApply`. keel's own
 * templates are `.ejs` with placeholders, so no Java formatter can
 * be run over them and keel cannot mechanically keep the *rendered*
 * output format-clean. Formatting once at scaffold time makes the
 * tree clean **by construction** instead, at the cost of one extra
 * build-tool invocation — which is what keeps the project's first CI
 * run green.
 *
 * **Wildcard imports are forbidden here, in the formatter's own
 * block, not in a separate `code-style/jvm-lint` step.** Spotless
 * allows exactly one `java { }` block per project, so a second format
 * spec for the same language is not an option: the aggregate
 * `spotlessApply` task applies *every* registered format, and a
 * lint-only step Spotless "cannot auto-fix" (its own message) fails
 * that task rather than being silently skipped — verified on real
 * Gradle. `forbidWildcardImports()` was chosen over its autofixing
 * sibling `expandWildcardImports()` so that the hook blocks a
 * wildcard-importing commit rather than quietly rewriting it.
 * `code-style/jvm-lint` exists only to declare the `linter` dimension
 * covered; the enforcement itself lives here, gated by *this*
 * adapter's existing predicate and template, at zero marginal build
 * cost.
 */

import {
  FORMATTER_DIMENSION,
  STYLE_MANAGED_TAG,
  formatterCommandsFor,
  styleFor,
} from './code-style.js';
import { PathConflictError } from '../../contract/refusal.js';
import { eolAware } from '../util.js';
import { formatStepPatch } from './claude-kit.js';
import type {
  Adapter,
  Contribution,
  Ctx,
  DeferredAction,
  DeferredActionEnv,
  ManifestV2,
} from '../../contract/composition.js';
import type { Logger } from '../../contract/ports/logger.js';
import type { ProcessRunner } from '../../contract/ports/process-runner.js';

export const JVM_FORMAT_ID = 'code-style/jvm-format';

/** Spotless Gradle plugin version. */
export const SPOTLESS_GRADLE_VERSION = '8.12.0';

/** Spotless Maven plugin version. */
export const SPOTLESS_MAVEN_VERSION = '3.12.0';

/**
 * prince-of-space version, the configurable Java formatter.
 * Coordinates are `io.github.agustafson.princeofspace` since 2.x;
 * Spotless resolves them, so only the version is named here.
 */
export const PRINCE_OF_SPACE_VERSION = '2.4.2';

const GRADLE_TARGET = 'build.gradle.kts';
const MAVEN_TARGET = 'pom.xml';

/** Opens the keel-managed Spotless block in a Gradle build script. */
export const GRADLE_STYLE_BEGIN = '// keel:code-style:begin';

/** Closes the keel-managed Spotless block in a Gradle build script. */
export const GRADLE_STYLE_END = '// keel:code-style:end';

/**
 * Renders the Spotless block appended to the root `build.gradle.kts`.
 *
 * Appended as a second top-level `subprojects { }` rather than
 * merged into the bootstrap's existing one: Gradle allows any number
 * of them (they are ordinary function calls), and a sentinel-wrapped
 * append is idempotent without needing surgery inside a block keel
 * did not write.
 *
 * `configure<SpotlessExtension>` rather than a bare `spotless { }`
 * because the Kotlin DSL only generates that accessor where the
 * plugin is applied in the same scope — inside `subprojects` it is
 * not.
 */
export function renderGradleSpotlessBlock(): string {
  const style = styleFor('jvm');
  const formatterBlock = [
    '        java {',
    '            target("src/**/*.java")',
    '            toggleOffOn()',
    `            princeOfSpace("${PRINCE_OF_SPACE_VERSION}")`,
    '                .indentStyle("SPACES")',
    `                .indentSize(${style.indentSize})`,
    `                .lineLength(${style.lineWidth ?? 120})`,
    '            endWithNewline()',
    '            trimTrailingWhitespace()',
    "            // linter dimension: parity with ktlint's default",
    '            // standard:no-wildcard-imports on the Kotlin side.',
    '            forbidWildcardImports()',
    '        }',
  ];
  return [
    GRADLE_STYLE_BEGIN,
    '// Managed by keel — regenerated by `keel add code-style --reapply`.',
    'subprojects {',
    '    apply(plugin = "com.diffplug.spotless")',
    '',
    '    configure<com.diffplug.gradle.spotless.SpotlessExtension> {',
    '        // The commit gate stays out of `check`: the pre-commit hook',
    '        // auto-fixes and CI runs `spotlessCheck` on its own, so a',
    '        // formatting drift never fails `./gradlew build`.',
    '        isEnforceCheck = false',
    '        lineEndings = com.diffplug.spotless.LineEnding.UNIX',
    '',
    ...formatterBlock,
    '    }',
    '}',
    GRADLE_STYLE_END,
    '',
  ].join('\n');
}

/**
 * Adds the Spotless plugin to the root build script and appends the
 * managed configuration block. Idempotent: a script that already
 * names the plugin is returned untouched.
 *
 * A script with no `plugins {` block is not one keel wrote, and is
 * refused as a {@link PathConflictError} naming it: the anchor is the
 * user's to add, since keel patches the file and never rewrites it.
 */
export function addSpotlessToGradle(existing: string): string {
  if (existing.includes('com.diffplug.spotless')) return existing;
  const pluginsAt = existing.indexOf('plugins {');
  if (pluginsAt === -1) {
    throw new PathConflictError(GRADLE_TARGET, JVM_FORMAT_ID, "'plugins {' block");
  }
  const insertAt = pluginsAt + 'plugins {\n'.length;
  const withPlugin =
    existing.slice(0, insertAt) +
    `    id("com.diffplug.spotless") version "${SPOTLESS_GRADLE_VERSION}"\n` +
    existing.slice(insertAt);
  return `${withPlugin.trimEnd()}\n\n${renderGradleSpotlessBlock()}`;
}

/** Renders the `<plugin>` element for the Maven build. */
function renderMavenSpotlessPlugin(): string {
  const style = styleFor('jvm');
  const formatterBlock = [
    '            <java>',
    '              <toggleOffOn/>',
    '              <princeOfSpace>',
    `                <version>${PRINCE_OF_SPACE_VERSION}</version>`,
    '                <indentStyle>SPACES</indentStyle>',
    `                <indentSize>${style.indentSize}</indentSize>`,
    `                <lineLength>${style.lineWidth ?? 120}</lineLength>`,
    '              </princeOfSpace>',
    '              <endWithNewline/>',
    '              <trimTrailingWhitespace/>',
    "              <!-- linter dimension: parity with ktlint's default",
    '                   standard:no-wildcard-imports on the Kotlin side. -->',
    '              <forbidWildcardImports/>',
    '            </java>',
  ];
  return [
    '        <!-- Managed by keel. Deliberately unbound to any lifecycle',
    '             phase: the pre-commit hook auto-fixes and CI runs',
    '             spotless:check, so `mvnw verify` never fails on format. -->',
    '        <plugin>',
    '          <groupId>com.diffplug.spotless</groupId>',
    '          <artifactId>spotless-maven-plugin</artifactId>',
    `          <version>${SPOTLESS_MAVEN_VERSION}</version>`,
    '          <configuration>',
    '            <lineEndings>UNIX</lineEndings>',
    ...formatterBlock,
    '          </configuration>',
    '        </plugin>',
  ].join('\n');
}

/**
 * Masks `<pluginManagement>` regions with same-length filler so a
 * subsequent index search finds only a `<plugins>` that is a *direct*
 * child of `<build>`. Same-length replacement keeps every index valid
 * against the original string.
 */
function maskPluginManagement(slice: string): string {
  return slice.replace(/<pluginManagement>[\s\S]*?<\/pluginManagement>/g, (m) =>
    ' '.repeat(m.length),
  );
}

/**
 * Adds the Spotless plugin to a root POM.
 *
 * The root keel emits carries only a `<pluginManagement>` block, so a
 * `<plugins>` is created; one the user gave a direct `<plugins>` has
 * the element inserted into it. Idempotent. A POM with no
 * `<build>` element is refused as {@link addSpotlessToGradle} refuses
 * a script with no `plugins {` block.
 */
export function addSpotlessToPom(existing: string): string {
  if (existing.includes('spotless-maven-plugin')) return existing;
  const buildOpen = existing.indexOf('<build>');
  const buildClose = existing.indexOf('</build>', buildOpen);
  if (buildOpen === -1 || buildClose === -1) {
    throw new PathConflictError(MAVEN_TARGET, JVM_FORMAT_ID, '<build> element');
  }
  const plugin = renderMavenSpotlessPlugin();
  const masked = maskPluginManagement(existing.slice(buildOpen, buildClose));
  const directPlugins = masked.indexOf('<plugins>');
  if (directPlugins !== -1) {
    // Insert the element before the existing block's closing tag,
    // keeping that tag on its own line at its original indent.
    const at = buildOpen + masked.indexOf('</plugins>', directPlugins);
    const head = existing.slice(0, at);
    const indent = /[ \t]*$/.exec(head)?.[0] ?? '    ';
    return `${head.slice(0, head.length - indent.length)}${plugin}\n${indent}${existing.slice(at)}`;
  }
  const head = existing.slice(0, buildClose).replace(/[ \t]*$/, '');
  return `${head}    <plugins>\n${plugin}\n    </plugins>\n  ${existing.slice(buildClose)}`;
}

/**
 * The deferred scaffold-time format run. Emitted because keel's
 * `.ejs` templates cannot themselves be run through a Java
 * formatter — see the module docs.
 */
function formatAction(manifest: ManifestV2): DeferredAction {
  const commands = formatterCommandsFor(manifest.tags);
  const command = commands?.format ?? './gradlew spotlessApply';
  const [bin, ...args] = command.split(' ');
  return {
    id: JVM_FORMAT_ID,
    description: `${command} (format the scaffold so its first CI run is green)`,
    run: ({ cwd, logger, processes }: DeferredActionEnv) => {
      runFormat(cwd, bin ?? './gradlew', args, command, logger, processes);
      return Promise.resolve();
    },
  };
}

/**
 * Runs the format command, warning rather than failing.
 *
 * A formatter that cannot run leaves the tree merely unformatted —
 * every file is still valid and the project still builds, since
 * `spotlessCheck` is out of `check`. Failing the whole install for
 * that would be out of proportion.
 */
function runFormat(
  cwd: string,
  bin: string,
  args: readonly string[],
  command: string,
  logger: Logger,
  processes: ProcessRunner,
): void {
  const result = processes.run(bin, [...args], { cwd });
  if (result.status === 0) {
    logger.success(`code-style: formatted the scaffold with \`${command}\``);
    return;
  }
  logger.warn(
    `code-style: \`${command}\` did not complete; the tree is unformatted but valid. Run it yourself when convenient.`,
  );
}

export const jvmFormatAdapter: Adapter = {
  id: JVM_FORMAT_ID,
  vertical: 'code-style',
  covers: [FORMATTER_DIMENSION],
  predicate: { requires: ['runtime.jvm'] },
  contribute(ctx: Ctx): Contribution {
    const tags = ctx.manifest.tags;
    const commands = formatterCommandsFor(tags);
    if (commands === undefined) {
      throw new Error(`${JVM_FORMAT_ID}: no formatter commands for a runtime.jvm tag set.`);
    }
    const maven = tags.includes('pkg.maven');
    return {
      patches: [
        maven
          ? { target: MAVEN_TARGET, apply: eolAware((e) => addSpotlessToPom(e)) }
          : { target: GRADLE_TARGET, apply: eolAware((e) => addSpotlessToGradle(e)) },
      ],
      harnessPatches: [formatStepPatch(commands.format)],
      actions: [formatAction(ctx.manifest)],
      tagsAdd: [STYLE_MANAGED_TAG],
    };
  },
};
