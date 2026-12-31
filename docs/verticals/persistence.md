# `persistence` — where the state lives, and how it changes safely

SQL persistence for HTTP services: a PostgreSQL datasource, the
transactional boundary as a domain port (Unit of Work), a
repository example contract-tested against a real database, and
migrations as **their own deployment unit**. Brownfield only:

```sh
keel add persistence
```

**Every HTTP stack** — Quarkus (Gradle or Maven), Go and TypeScript, each
through one predicate-selected adapter; on a stack with no server the
install is refused — a CLI is told it lacks an HTTP server entrypoint,
its hint naming `keel add entrypoint http` first where the project can
grow one, and `web-components` that persistence has no adapter for its
stack.

## The two dials

The vertical carries two project-wide **sticky questions**, asked
once by `persistence/database-compose` (the first adapter every
install runs) and read by everything downstream:

| Dial         | Choices                           | Where each is served                                                                                                                                                                                                                                                                                                                                      |
| ------------ | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `engine`     | `postgres` (default) \| `mariadb` | PostgreSQL on every HTTP stack. MariaDB on the JVM stacks — JDBC makes it one spec record in `persistence-engine.ts`. The Go/TS drivers (pgx, `pg`) speak the PostgreSQL wire protocol, so the `mariadb` choice declares `runtime.jvm` and is not offered there — a `--set` naming it is refused as `keel.invalid-answer` before anything is written.     |
| `migrations` | `flyway` (default) \| `liquibase` | Flyway on every HTTP stack. Liquibase (YAML changelog over the **same plain SQL**) on Go/TS, whose emitted replay paths are tool-agnostic; the JVM `%dev`/`%test` replay is Flyway-wired today, so the `liquibase` choice excludes `runtime.jvm` and is not offered there (`keel.invalid-answer` if named) — the framework integration is a roadmap item. |

Non-interactively, preset them with
`keel add persistence --set 'persistence/database-compose:engine=mariadb'`
on a JVM stack (or `…:migrations=liquibase` on Go/TS). Each
choice declares where it is served; elsewhere neither the prompt nor
`keel ui` offers it, and a `--set` naming it is refused. The whole
slice follows the engine: driver + pool config, the migration SQL's
dialect, the dev-compose container (image, env, healthcheck), the
Testcontainers image and container class in every emitted test, and
the capability tag (`db.postgres` / `db.mariadb`,
`db.migrations.flyway` / `db.migrations.liquibase`). A further RDBMS
lands as one more spec record on the dial, not an adapter family.

## The five dimensions

| Dimension            | What lands                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `datasource`         | The stack's idiomatic PostgreSQL access — Agroal (Quarkus), pgx (Go), `pg` (TS). Config is **environment-only** (`DB_URL`, and `DB_USERNAME`/`DB_PASSWORD` on the JVM); dev defaults target the compose database and tests get a throwaway Testcontainers PostgreSQL. On the JVM, pool health feeds readiness and pool metrics — plus JDBC spans — feed telemetry when [`observability`](observability.md) is installed.                                                        |
| `unit-of-work`       | The `UnitOfWork` **secondary port** on the domain's contract face — transaction management as a domain concept, shaped as a Unit of Work: handlers demarcate what commits or rolls back together; the _how_ is a per-stack adapter — JTA (Quarkus), the transaction riding the `context.Context` (Go) / `AsyncLocalStorage` (TS) — each beside its canonical counting fake.                                                                                                     |
| `repository-example` | The earned persistence slice: the `GreetingLog` port, a SQL adapter contract-tested against a **Testcontainers PostgreSQL** (schema applied from the same `migrations/sql/` the runner ships; skips without Docker), its in-memory fake, the record/list operations demarcating writes with the unit of work, and `POST`/`GET /greetings` on the REST channel — mediator handlers on the JVM and TS, per-use-case driving ports on Go, per the binding spec's dispatch stances. |
| `migrations`         | `migrations/` — the schema's own deployment unit: plain-SQL scripts (`V<n>__<desc>.sql`, no XML) baked into the official runner image of the dialed tool — Flyway configured via `FLYWAY_*` env vars, or Liquibase with a YAML changelog (`changelog.yaml`, wrapping the same SQL via `sqlFile`) configured via `LIQUIBASE_COMMAND_*` — run against the database **before the service deploys**, never from inside it.                                                          |
| `database-compose`   | Supplements [`dev-env`](dev-env.md)'s `dev/compose.yaml` with the dialed engine's container (healthcheck-gated, `db-data` volume mounted at the image's own `VOLUME` — `/var/lib/postgresql` on PostgreSQL 18+, whose entrypoint refuses to start against the pre-18 `/var/lib/postgresql/data`) and the migrations one-shot running the very same runner image against it. Also the home of the two sticky dials above.                                                        |

## The migration doctrine

The service never migrates in production. The `migrations/` container
is deployed and run in isolation against the database (a rollout
gate), so a bad migration blocks the deploy instead of taking the
fleet down, and schema-altering credentials never ship in the service
image. Dev and test are the sanctioned exception: `%dev`/`%test`
apply the same `migrations/sql/` at startup for a tight local loop,
and `docker compose -f dev/compose.yaml up` exercises the real runner
against the dev database on every boot.

When the project carries the agent harness, that doctrine also ships
as a **`migrate` skill** (`.claude/skills/migrate/SKILL.md`): the
procedure for adding a script, the tool-specific step beside it (a
Liquibase script with no changeset is never applied, and nothing
reports it), and the two nevers — never edit a migration that has been
applied anywhere, never migrate from inside the service. One shape
over both halves of the dial, spelled for the tool this project
recorded, and emitted only where the vertical is installed. See
[skills](../composition.md#skills).

## Tests

When the project carries the agent harness, `persistence` also
composes a **Persistence** section into the per-directory doc the
family kit keeps for its driven adapters (`infrastructure/` or
`internal/infra/` on `basic`, `modules/` on the modulith): the two ports, where the SQL adapter's
Testcontainers test lives, and that a run on a host without Docker has
not proven the adapter. See
[per-directory docs](agent-harness.md#per-directory-docs).

Every stack ships three layers of tests:

- a **contract test of the SQL adapter against the dialed engine via
  Testcontainers** (the image and container class follow the sticky
  `engine` answer), schema applied from `migrations/sql/`; skipped
  automatically when Docker is absent (Go probes the daemon, TS `describe.skipIf`, JVM
  `disabledWithoutDocker`).
- an **end-to-end REST test** where the framework boots one too:
  Quarkus Dev Services (which requires Docker).
- **domain tests against the fakes** (Scenario + Factory, no mocks),
  asserting the unit-of-work boundary: committed on success, rolled
  back — with nothing persisted — on rejection.

## Module layout

Persistence is a **bounded context's** concern, not the deployment
unit's, so on a
[`layout.modulith`](../stacks/jvm.md#module-layout) project the slice
follows the context rather than the assembly. On the JVM stacks:

| What                                                 | `basic`                     | `modulith`                                |
| ---------------------------------------------------- | --------------------------- | ----------------------------------------- |
| `GreetingLog` + `UnitOfWork` ports                   | `domain/contract`           | `modules/greeting/domain/contract`        |
| greeting-log handlers                                | `domain/core`               | `modules/greeting/domain/core`            |
| JDBC repository, unit-of-work adapter, the fakes     | `infrastructure/…`          | `modules/greeting/infra/…`                |
| `POST\|GET /greetings` resource                      | the executable              | `modules/greeting/user-side/api/adapters` |
| `RecordGreetingRequest` / `RecordedGreetingResponse` | `application/rest/contract` | `modules/greeting/user-side/api/contract` |
| datasource + migration config, boot test             | the executable              | the `application/api` assembly            |

Only the last row belongs to the assembly: the pool, the profile
config and the framework boot test are deployment concerns. Carving
the context out into its own service therefore takes its persistence
with it.

On Go the same rule reads in Go's spelling:

| What                                | `basic`                    | `modulith`                                           |
| ----------------------------------- | -------------------------- | ---------------------------------------------------- |
| `GreetingLog` + `UnitOfWork` ports  | `internal/domain`          | `internal/modules/greeting/internal/domain`          |
| greeting-log validation core        | `internal/domain/internal` | `internal/modules/greeting/internal/domain/internal` |
| pgx adapters, the fakes             | `internal/infra/…`         | `internal/modules/greeting/infra/…`                  |
| `POST\|GET /greetings` decorator    | `internal/app/resthttp`    | `internal/modules/greeting/userside/resthttp`        |
| the system clock                    | `internal/infra/clocksys`  | `internal/platform/clocksys`                         |
| `NewGreetingLogUseCases` for `cmd/` | the domain package itself  | a second factory on the context's facade             |

That last row is the one Go forces and the JVM does not. Under the
modulith the assembly cannot import the context's `domain` at all, so
the factory it calls has to live on the facade — where, like
`NewGreeter`, it hands back something `cmd/` can pass on but not name.

On the TypeScript HTTP stacks (`ts-http`, `ts-cli-http`), the
assembly's composition root is the one source file whose list
persistence and the modulith's other commands both add to: `main.ts`'s
`createRegistryMediator([…])`. `--with-peer-context` and `keel add
module` add their contexts to the same list, so persistence reads it as
it finds it and adds after what is there, in either order, in one run
or two. A root that no longer holds the list is refused as
`keel.path-conflict`, naming the file and what it lacks, before
anything is written.

## Prerequisites

| Requirement                            | When                                                                                                            |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| none at install                        | keel only writes files and patches.                                                                             |
| Docker + Compose                       | To run the dev database + migrations one-shot, and for the generated test suite (Testcontainers, Dev Services). |
| `DB_URL`, `DB_USERNAME`, `DB_PASSWORD` | At service runtime in production — there are no baked-in defaults by design.                                    |

## Related

- [`dev-env`](dev-env.md) — the compose file this vertical
  supplements.
- [`observability`](observability.md) — datasource health joins the
  readiness probe; JDBC spans join the exported traces.
- [Verticals catalog](README.md) ·
  [Compatibility matrix](README.md#compatibility-matrix)
