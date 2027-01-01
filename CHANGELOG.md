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
  keeps its versions until a vertical is re-rendered; a dev database
  on PostgreSQL 18 does not start under 19 on the same `db-data`
  volume, so drop that volume or dump it first.
- **A Quarkus service traces every request, as before.** Quarkus 4
  samples one trace in ten and exports over OTLP/HTTP (port 4318) by
  default; the emitted configuration sets the ratio to 1.

### Fixed

- **The dev environment's Tempo starts.** Tempo 3 refuses the
  `compactor` block the granular monitoring stack configured, so its
  container exited and no trace was kept, in 0.6.0-alpha too.

## Releases

- [0.6.0-alpha](docs/releases/CHANGELOG.0.6.0-alpha.md) — 2026-12-31
- [0.5.0-alpha](docs/releases/CHANGELOG.0.5.0-alpha.md) — 2026-08-09
- [0.4.0-alpha](docs/releases/CHANGELOG.0.4.0-alpha.md) — 2026-06-10 — never tagged or published
- [0.3.0-alpha](docs/releases/CHANGELOG.0.3.0-alpha.md) — 2026-04-26
- [0.2.0-alpha](docs/releases/CHANGELOG.0.2.0-alpha.md) — 2026-04-25
- [0.1.0-alpha.2](docs/releases/CHANGELOG.0.1.0-alpha.2.md) — 2026-04-19 — never tagged or published
- [0.1.0-alpha.1](docs/releases/CHANGELOG.0.1.0-alpha.1.md) — 2026-04-19 — never tagged or published

[Unreleased]: https://github.com/rgoussu-dev/Keel/compare/v0.6.0-alpha...HEAD
