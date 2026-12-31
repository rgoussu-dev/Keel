# Agent conventions — tests/e2e

<!-- keel:purpose: the real-toolchain grid: which cells exist, how they shard, what they cost -->

What lives here: the suites that scaffold a project for real and build
it with its real toolchain. They are opt-in (`KEEL_RUN_E2E=1`) and run
in the `e2e` job, sharded by toolchain — the job shape and the
`mise.toml` pins are in [`.github/`](../../.github/AGENTS.md). This file
is the **grid**: which cells exist, what a cell is, and why each family
is grouped the way it is.

**A suite in no shard never runs, which looks exactly like a suite that
passed.** `tests/ci-workflow.test.ts` parses `ci.yml` and fails in
`verify` when the matrix and this directory disagree. A new suite goes
into a shard in the same change.

**A suite declares what it proves.** One that builds a dial cell as
keel scaffolds it is that cell's row in
`src/domain/core/support-tier.json`, every dial spelled out, and the
row is what makes the cell first-class (roadmap T). One that proves no
cell has its role in `tests/support/e2e-roles.ts`: it changes the cell
before it builds, checks an aspect of another suite's cell, builds
nothing, or drives `keel ui`. `tests/support-tier.test.ts` fails in
`verify` when a file is neither or both, and when the shard running a
proving suite does not probe for its cell's toolchain. A new suite
declares itself in the same change. A new row, role or seed moves the
docs' support tiers, so the same change regenerates them
(`KEEL_UPDATE_GOLDEN=1 pnpm exec vitest run tests/generated-docs.test.ts`);
`verify` fails until it does. A role whose suite scaffolds
in-process names the cells it seeds there. `modulith-baseline` and the
four `modulith-*-peer-context` suites, which the grids below call no
cell, each build a dial cell as it is scaffolded, so each is that
cell's row.

**A suite scaffolds through `e2eMediator`**
(`tests/support/e2e-cell.ts`), never `installMediator`, and so does
every helper here (`support/*-e2e.ts`). It settles each `keel new`
through `keel.dials` and fails the test when the cell is not one the
running file claims, as a row or as a seed of its role; a proving
suite scaffolds its cell with no extras. When the file ends, it fails
unless the file scaffolded every cell it claims (D1); a file in which
any test skipped skips that completeness check whole, since which
cells the skipped test would have reached is not known. The hooks
register when the module is imported, so a suite calls nothing for
them; the record is per file because vitest isolates files.
`support-tier.test.ts` fails in `verify` on an `installMediator(` in
this directory or in an e2e helper (D0), and on a config that stops
isolating files.

**A test file is the unit of CI scheduling.** Vitest parallelises across
files and runs the tests inside one file in sequence, so the slowest
single file floors the whole job regardless of sharding. Long cases get
their own file rather than another `it` in a long one — which is why the
modulith suite is `-modulith`, `-persistence` and `-maven`.

## The grids

- **The JVM shards follow the grid, and the grid comes first.** The
  `basic` stacks ride `jvm-basic-quarkus`; the `modulith` ones ride
  `jvm-modulith-quarkus`, its four cells beside `modulith-baseline` and
  `modulith-persistence`. Never shard onto a cell no suite populates: a
  green check that runs nothing asserts coverage that does not exist,
  and the check name hides it.
- **The JVM modulith grid is 4 cells and one file is one cell.** 2
  stacks × 2 build systems, named `modulith-<stack>-<build>.test.ts` so
  "every cell has a suite" is checkable from `ls`. `modulith-baseline`
  and `modulith-persistence` are the two exceptions and neither is a
  cell: the first is the only e2e scaffolding the layout _without_
  `--with-peer-context` (what proves that adapter family is additive),
  the second is a vertical layered onto a cell. A new stack or build
  system means new cells, and they go in the matrix in the same change.
- **Go, the TypeScript stacks and `web-components` follow the same
  shape, and their grids are small.** Go is 2 stacks × 1 build system
  (`modulith-go-{cli,http}`); each TypeScript stack is 1 stack × 2
  package managers (`modulith-ts-cli-{npm,pnpm}`,
  `modulith-ts-http-{npm,pnpm}`, `modulith-web-components-{npm,pnpm}`).
  The package manager is a real axis rather than a duplicate: npm's
  hoisting hides a missing dependency declaration that pnpm's isolated
  store refuses. Each family also carries a
  `modulith-<family>-peer-context` suite, which is not a cell — same
  role as `modulith-baseline`. Their `walking-skeleton-*` files
  keep the `basic` layout **only**; a modulith case living inside one is
  invisible to `ls tests/e2e/` and floors that file, which is exactly
  the state I.6 found and fixed.

## The combo grid — 7 cells, two halves, two depths

The stacks pairing `arch.cli` with `arch.server-http` ship one hexagon
with two deployment units, and `combo-<layout>-<stack>[-<build>].test.ts`
is one file per cell, same rule as above; the build segment is absent
where the stack offers no build system (`combo-basic-go-cli-http`). The `modulith` half is
**exhausted** — `quarkus-cli-rest` on Gradle and Maven, plus
`ts-cli-http` on npm and pnpm = 4 — because that is the half issue #108 was about and
no build had ever compiled one. The `basic` half is **sampled at one
build per stack** (3: Go's has one cell, having no build system to
sample), the TypeScript sample taking pnpm rather than npm: PR #110 built the whole `basic` half by
hand before shipping the mechanism, so what was missing there was a
standing check, not a first look — and the 4 modulith cells re-exercise
the seed builders in `jvm-shared-root.ts` on every run regardless. What
is genuinely `basic`-only is the per-arch module list and the README
shape, and one build per stack pins those.

**One JVM shard, not three, and that is the opposite call from
`add-module-*` below.** `jvm-combo-quarkus` holds the three Quarkus
files: a combo cell builds _two_ assemblies, and grouped the three
still finish inside the matrix floor, where a job per cell would buy
cold JDK+Gradle provisions for a red X the test name already gives.
`web-combo` gets a shard rather than riding `web` because its cells
render nothing, so a shard probing for Chromium would misdescribe them.

**Go's cell rides the `go` shard** rather than a combo shard of its
own, on the Go home every Go suite there shares. It drives its units
with its family's harness (`driveGreetCli` and `driveGreetContract`, in
`go-e2e.ts`), the same drives as the family's walking skeleton, and has
no modules to register: a Go module has no root build file. The
`modulith` half stays the JVM's and TypeScript's: `go-cli-http` on
`modulith` has no combo file.

**Every cell ends in a runtime entrypoint check.** A green compile is
not the claim — both entrypoints reachable off one hexagon is. The two
drive steps are the single-entrypoint suites' own (`driveCliJar`,
`driveRestJar`), lifted into `tests/support/jvm-combo-e2e.ts` so a combo
cell asserts the same stdout and the same `/greet` wire contract rather
than a paraphrase. Each cell also asserts the root build file registers
every module exactly once — the shared-root upsert's whole reason to
exist, and the one failure a scaffold-and-read test cannot see.

**A grown project is its twin's cell, and gets no suite.** `keel add
entrypoint` grows a CLI or HTTP project into its combo stack, and the
composition grid's growth axis (I10) holds the grown tree, manifest and
queued actions to `keel new` of the combo on the same dials, byte for
byte. So a combo cell's suite covers the cells that grow into it, and
a combo with no suite leaves its grown cells as uncovered as its own.
Adding one is a combo cell like any other, not a growth suite. Every
modulith combo suite scaffolds with the peer context, so the four
of them — the JVM's two and TypeScript's two — cover the peer
moduliths that grow into them, since roadmap R.3d lifted the last
family's refusal. None adds a `keel add module` history, so a grown
modulith with one has no suite by proof. `combo-basic-go-cli-http`
covers the `basic` `go-cli` and `go-http` projects that grow into it,
so Go's basic grown cells have a suite.

## The add-module grid — a job per cell, on the JVM only

**On the JVM, `add-module-*` _is_ a grid — the same 4 cells, and one
job each.** `add-module-<stack>-<build>.test.ts`, 2 stacks × 2 build
systems, named so "every cell has a suite" is checkable from `ls`, and
each with a shard of its own (`jvm-add-module-<stack>-<build>`).
Typology is a real axis rather than a duplicate of its row: it picks
the assembly the wiring class renders into and the build file the new
dependencies anchor in. The body is shared
(`tests/support/jvm-add-module-e2e.ts`) so four cells cannot drift
into four slightly different assertions.

Two cells carry a negative the other two do not, and deliberately so: the
scope holding the seam wall is a property of the **build system**, not
of the cell, so it is asserted once per build system — `implementation`
in `add-module-quarkus-rest-gradle`, `optional` in
`add-module-quarkus-rest-maven`, whose Maven half once shipped without
it. A second copy of the fact would cost a build and prove nothing more.

This is the one place a `keel add module` grid is worth its runner time.
A container has its own way to fail silently: a handler it never found
compiles perfectly and starts perfectly. The other
three families stay one file per family
(`add-module-{go,ts,wc}.test.ts`, same status as
`modulith-baseline`), riding their family's existing shard, because a
Go context has no container to lose a handler in.

`add-module-ts` builds on npm alone, and npm's hoisting hides what
pnpm's store refuses (above): a context `keel add module --consumes`
adds does not declare the context it consumes in its `package.json`,
so on pnpm its gateway's import of `@<scope>/<consumed>/service` is a
`TS2307`, and `pnpm run typecheck` fails in that context and in each
assembly wiring it — while its tests pass, vitest resolving what tsc
does not. Roadmap R.3c found it growing a pnpm modulith, whose twin
fails alike, as does a `ts-http` modulith given the same `keel add
module` with no growth at all. A pnpm cell for it, and the fix, are
the roadmap Backlog's _A TypeScript context declares the context it
consumes_.

## The products — one file each, at the default setting

**A product suite builds one service and proves the other by P2.** Each
`fullstack*` file, one per product that has a suite, scaffolds its product as `keel new` leaves it on its
default dials, a monorepo, through `scaffoldProduct`
(`tests/support/product-e2e.ts`), and is that product cell's row. The
frontend is the same `web-components` service on every product, so
`fullstack` builds it and fakes the backend's toolchain; every other
product suite builds its backend and fakes the frontend's install,
which P2 reads as built by `fullstack`. The fake is keyed by scope: a
TypeScript backend queues `walking-skeleton/npm-install` too, and its
install runs for real. Each suite checks that every image
`compose.yaml` builds has a `Dockerfile` under its context, and never
builds one: an image is deployment glue, which no e2e suite vouches
for. A suite that builds its backend boots it once, with its dev-only
CORS accommodation on, and `driveGatewayContract` drives the wire the
frontend encodes; a backend with a CLI beside its server greets
through the CLI too, with its family's `driveGreetCli`. No suite
builds a JVM product's backend, so those
backends stay best-effort (roadmap DT12): a suite for them needs shards
of its own, and new shards wait on the user's word.

## The suites that are not cells

- **`dev-compose` is the only shard that runs an emitted
  `dev/compose.yaml`, and it exists because nothing did.** Every other
  docker-using suite reaches its database through Testcontainers, which
  mounts no volume — so the whole grid stayed green over a dev database
  whose volume mount made PostgreSQL 18 refuse to start
  (docker-library/postgres#1259). A unit test reads the YAML; only
  `docker compose up --wait` reads it the way a user does. The suite
  fakes every deferred action, so it scaffolds the reporting stack with
  no JDK and probes for `docker` alone, and it boots the database only:
  the SELinux relabel the monitoring mounts carry is inert on a GitHub
  runner, so starting those five containers would buy the shard a
  gigabyte of pulls and no assertion.
- **`keel ui` has four browser-driven suites, and none is a cell.**
  Each spawns `keel ui --port 0`, parses the URL and token the CLI
  prints, and drives the page with Playwright over the shared harness
  (`tests/support/ui-e2e.ts`); none runs a toolchain, and all four ride
  the `web` shard, which already declares `browser` in `tools:`. They are
  four files because they differ by what is on disk when the page
  opens, or by what they drive once it has:
  `ui-stack-finder` (an empty directory; the greenfield stepper),
  `ui-plugin-stack` (a keel plugin on disk; a stack keel never shipped),
  `ui-refusal` (a scaffolded project; what it cannot carry, shown before
  the click, the action such a refusal carries — the entrypoint the
  project can grow, previewed and reviewed — a refusal only the click
  meets, shown in the plan column, and the re-render state) and
  `ui-compose` (an empty directory, two scaffolded projects and a
  TypeScript product; the Options step's "Also scaffold" group on both
  flows — a product's, one per service; a keel project's, opened on with
  what it has ticked and locked and its Project step, which offers the
  entrypoint it lacks — a preset move keeping the dials, the extras and
  a package, boxes ticked into one run, the bodies the page posts for
  them — `watchTraffic` keeps what went out — and a product root's
  **Open backend/** button into a service). What they cover is the seam
  nothing else can: the narrowing, the steps, the transitions and the
  groups are pure and unit-tested (`finder.js`, `steps.js`, `target.js`,
  `extras.js`, `additions.js`), but the element rebuilds its subtree on
  every change and `<keel-app>` replaces the element itself, so keeping
  a choice — or the focus — across a step is a claim about surviving a
  DOM replacement. A page-level suite is the only thing that sees a
  `pageerror` too — a throw inside a listener leaves the page looking
  right and aborts the rest of that handler. **None of them presses
  Generate on a JVM stack**: the `web` shard provisions no JDK, and a
  real Quarkus install queues `gradle wrapper`. The one Generate is
  `ui-compose`'s, on a `ts-http` project seeded in-process, adding what
  queues no action there.
- **Persistence is built on Quarkus and Go, and on TypeScript it
  compiles nowhere.** `modulith-persistence` and `-mariadb` (Quarkus) and
  `modulith-go-persistence` and `-liquibase` build the slice for real — `dev-compose`
  scaffolds it on Quarkus but builds nothing, booting the compose
  database alone; no suite builds it on the TypeScript stacks. A slice nothing
  compiles can rot green: roadmap Q3.5 built Micronaut's by hand, while
  keel had it, and found its test no longer compiling. A TypeScript
  suite is a step of its own.

## Cost — what is measured, and what inverted the guess

**`jvm-modulith-quarkus` is the slowest shard in the matrix, and it
is what the whole e2e phase's wall clock is floored by.** That is the
bar to check a new shard against: one that finishes inside it is free,
one that does not moves the phase. Every `jvm-add-module-*` shard and
every `jvm-combo-*` shard finishes inside it, which is what makes a job
per cell cost nothing there. If that shard grows, split it before adding
to it.

**A job per cell buys attribution and costs cold caches, and that trade
is only worth taking at this granularity.** Each `jvm-add-module-*`
shard runs one file with one real build, so each pays its own JDK +
Gradle provisioning and its own cold dependency resolve — four of them
where two files in one shard paid two. What it buys is a red X that
names the cell — `e2e (jvm-add-module-quarkus-cli-maven)` is a
diagnosis, where a failure inside a wider shard is a log to read. Wall
clock is unaffected (the shards run in parallel); runner minutes are
not. Collapsing it back is one edit — merge the
`files` lists, as the modulith grid does — and
the suites need no change for it.

Two results worth keeping because they invert the obvious guess. The
**Maven cells are consistently faster than the Gradle ones** across the
add-module grid — Maven's half is the cheap half, the opposite of the
assumption that made `-maven` a separate file "for the standing reason a
long case is". And on `web` the floor changed hands when `add-module-wc`
landed: the standing note naming `modulith-wc-peer-context` as the
permanent floor was wrong within one release. The one-shard conclusion
for `web` survives; the file named in it did not.

**A shared dependency cache per file is worth more than a split.** Both
JVM `add-module` suites first shipped taking a fresh `GRADLE_USER_HOME` /
`-Dmaven.repo.local` in `beforeEach`, so their second case re-resolved
and re-downloaded everything the first had just fetched — enough to make
the file look like a file wanting to be two. Moving the cache to
`beforeAll` (one home per file, the project tree still per case) took
most of the second case's cost away and the shard's with it.

That answers the split question, and inverts the obvious reading of it:
splitting those two cases would hand the second its own cold Gradle
resolve back and buy attribution with wall clock. **Fix the cache, not
the file layout.** So the two cells that carry a negative keep both
cases in one file with one shared home (`beforeAll`), and any suite
running two real builds should share its home from the start.

Note what this does _not_ say. It is an argument about two cases of the
same cell, where the second reuses the first's artifacts almost
entirely. It is not an argument against the job per cell: those cells
scaffold different stacks, so they would share little even co-located,
and the attribution is worth more when the axis under test is which
assembly and build system broke.

**Running the JVM suites on a workstation: back each fresh home with
yours, read-only.** Every file still resolves into a home of its own,
so a local batch fetches everything from Maven Central again, and meets
its rate limit: in roadmap R.3d fifteen Gradle suites failed on HTTP
429s while resolving, before compiling anything, and passed when run
again. Point Gradle at a _copy_ of your `~/.gradle/caches/modules-2`
(Gradle reads a read-only cache only as a copy, without the `*.lock`
and `gc.properties` files) with `GRADLE_RO_DEP_CACHE=<the directory
holding it>`, and Maven at your repository with
`MAVEN_OPTS=-Dmaven.repo.local.tail=$HOME/.m2/repository` (a chained
local repository, Maven 3.9 and later). Both are read-only fallbacks:
what a suite resolves still lands in its own home. The host `gradle`
generating the wrapper must be 9.7.0 under JDK 25, since Gradle 8.x
cannot start on JDK 25 — the coupling in
[`.github/`](../../.github/AGENTS.md); where the image's is older, the
9.7.0 distribution under `~/.gradle/wrapper/dists/` serves, put first
on `PATH`.
