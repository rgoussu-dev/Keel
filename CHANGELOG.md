# Changelog

All notable changes to `@rgoussu.dev/keel` are documented here.
Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
versioning: [SemVer](https://semver.org/spec/v2.0.0.html).

This file deliberately deviates from Keep a Changelog 1.1.0 in one
way: released sections live one file per release under
[`docs/releases/`](docs/releases/) — the split Kubernetes and Node.js
use to keep a long-lived changelog scannable — and the root keeps
`[Unreleased]` plus the release index below.

## [Unreleased]

### Removed

- **Kotlin, Spring Boot, Micronaut and Rust are gone from the
  catalog.** keel now ships 16 presets on three back-end families, Go,
  TypeScript and Java with Quarkus, beside the `web-components` front
  end: `quarkus-cli`, `quarkus-rest`, `quarkus-cli-rest`, `go-cli`,
  `go-http`, `go-cli-http`, `ts-cli`, `ts-http`, `ts-cli-http`,
  `web-components`, and the products `fullstack`, `fullstack-cli`,
  `fullstack-go`, `fullstack-go-cli`, `fullstack-ts` and
  `fullstack-ts-cli`. The other 30 are refused as
  `keel.unknown-stack`. The 16 that stay keep their ids, and the
  removal changes none of the files they scaffold. A project on a
  removed preset keeps working, since nothing keel emits needs keel to
  run; to add to it with keel, stay on 0.6.0-alpha
  (`npx @rgoussu.dev/keel@0.6.0-alpha`). The adapters and their
  templates are in the Git history, at that version.
- **`rustup` is no longer a toolchain manager.** A manifest that
  records a `rust` need is still read, and `keel toolchain install`
  serves it through mise or asdf.

### Changed

- **The wizard and `keel ui` no longer ask for a framework** on keel's
  own presets: Java's one framework is Quarkus. The question comes back
  where a plugin adds a second one.
- **`keel add module` reserves the words of the languages keel still
  writes.** Names only Rust or Kotlin refused are free (`match`,
  `trait`, `move`, `object`, `when`, …), and seven that TypeScript
  refuses are now refused before anything is written: `arguments`,
  `debugger`, `delete`, `eval`, `export`, `function`, `with`.
- **Every version the templates pin is the current stable again.** The
  majors that moved: Quarkus 3 → 4, Node 24 → 26, pnpm 10 → 12,
  Vitest 4 → 5, happy-dom 20 → 21, the OpenTelemetry JS SDK 2 → 3,
  Testcontainers for Java 1 → 2, Jakarta CDI 4 → 5, the MariaDB driver
  3 → 4, PostgreSQL 18 → 19, MariaDB 12 → 13 and `setup-java` 5 → 6,
  beside Go 1.27, Gradle 9.9 and Maven 3.10. TypeScript stays on 6:
  typescript-eslint does not take 7 yet. A project already scaffolded
  keeps its versions until `keel add <vertical> --reapply` renders one
  again. That leaves the database image in `dev/compose.yaml` alone:
  when you raise it from PostgreSQL 18 to 19 yourself, dump the data or
  drop the `db-data` volume first, since 19 does not start on it.
- **A Quarkus service traces every request, as before.** Quarkus 4
  samples one trace in ten and exports over OTLP/HTTP (port 4318) by
  default; the emitted configuration sets the ratio to 1.

### Fixed

- **The dev environment's Tempo starts.** Tempo 3 refuses the
  `compactor` block the granular monitoring stack configured, so its
  container exited and no trace was kept, in 0.6.0-alpha too.
- **A project created from the npm package gets its `.gitignore`.** npm
  leaves every file of that name out of a package, so in 0.6.0-alpha
  `npx @rgoussu.dev/keel new` wrote none, and the first
  `git add -A` of a TypeScript project took `node_modules` with it. On
  a project it created, add one.
- **A Go service exports its telemetry to the local collector.** With
  no `OTEL_EXPORTER_OTLP_ENDPOINT`, it tried `https://localhost:4318`
  where the collector, and the documentation, speak plain HTTP.
- **A fresh TypeScript or `web-components` project passes its own CI.**
  `eslint .` and `format:check` both failed on files keel had just
  written. The emitted ESLint config also takes `_name` for an unused
  parameter, and no longer asks for a doc comment on a constructor or a
  setter. Formatting holds for the default npm scope: a longer one can
  move an import past 100 columns, which `npm run format` settles.

## Releases

- [0.6.0-alpha](docs/releases/CHANGELOG.0.6.0-alpha.md) — 2026-12-31
- [0.5.0-alpha](docs/releases/CHANGELOG.0.5.0-alpha.md) — 2026-08-09
- [0.4.0-alpha](docs/releases/CHANGELOG.0.4.0-alpha.md) — 2026-06-10 — never tagged or published
- [0.3.0-alpha](docs/releases/CHANGELOG.0.3.0-alpha.md) — 2026-04-26
- [0.2.0-alpha](docs/releases/CHANGELOG.0.2.0-alpha.md) — 2026-04-25
- [0.1.0-alpha.2](docs/releases/CHANGELOG.0.1.0-alpha.2.md) — 2026-04-19 — never tagged or published
- [0.1.0-alpha.1](docs/releases/CHANGELOG.0.1.0-alpha.1.md) — 2026-04-19 — never tagged or published

[Unreleased]: https://github.com/rgoussu-dev/Keel/compare/v0.6.0-alpha...HEAD
