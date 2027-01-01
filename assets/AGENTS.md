# Agent conventions — assets

<!-- keel:purpose: everything shipped to a scaffold: template trees, the binding spec, the `keel ui` page, version pins -->

What lives here: everything keel ships to a scaffolded project, none of
it compiled.

- **`composition/`** — adapter template trees (ejs), one directory per
  `<vertical>/<adapter>/`, plus shared trees several adapters render
  (`walking-skeleton/jvm-domain/`). A `*-modulith` sibling tree is the
  same content under the modulith module layout, picked by the
  manifest's `layout.*` tag.
  A template for a `.gitignore` is named `.gitignore.ejs`: npm leaves
  every `.gitignore` out of a package, whatever `files` says, so the
  plain name renders here and not from `npx`.
  `tests/package-contents.test.ts` holds the package to this tree.
- **`project/AGENTS.md`** — the binding spec, source of truth for the
  universal engineering conventions every keel-scaffolded project
  follows, emitted verbatim by `agent-harness/claude-core`. Editing it
  changes what every scaffold preaches; the golden test for the emitted
  harness is what catches an accidental edit.
- **`web/`** — the `keel ui` page: framework-free custom elements on
  `@rgoussu.dev/planks`, served as-is (no bundler). One page for both
  phases: `src/steps.js` says which steps the rail has — the directory
  decides the flow, a new project's preset steps or a keel project's
  Project step, then the Options step both share —
  `src/finder.js` walks the drill-down tree (and says which preset a
  card lands on, whose tier its badge shows), and `src/target.js` says
  how a change moves the run — which of the target, the answers, the
  dials and the request generation it clears, which dials and extras a
  new preset carries, where the answers it holds land once the new
  preset is previewed, what the line under the preset picker says a
  move could not keep, how one service's build system moves a
  product's (`withServiceBuild`, keeping the other services' pairs),
  and which boxes an "Also scaffold" tick moves (`toggleExtra` on a
  new project, `toggleVertical` on a keel project:
  a tick brings what the vertical needs, an untick takes what needs it,
  and what the project has is locked; `rerender` and `toggleRefresh`
  for an installed vertical). That group is one control, drawn by
  `src/dom.js`'s `alsoScaffold` on both flows' Options step, and
  `src/extras.js` sorts it into its parts from the `keel.dials` reply
  (the agent harness's chip a switch where the reply says it may be
  left out; on a product one group per service, from that service's
  own menu, `serviceExtrasGroup`), `src/additions.js` from the project
  status (what is installed ticked and locked), both through the parts
  they share in `src/readiness.js` (ready, needs, what an entrypoint
  the project can grow lets in — a refusal carrying `grow` — and not
  for this project); `src/project.js` says what the project status
  reports once for every card (a harness from another generation), what
  the project is, for the Project step (`projectSummary`, off the
  status's `profile`), and the back entrypoints it lacks, offered or
  refused (`entrypointOffers`, off its `entrypoints`);
  `src/response.js` heads a failure as a refusal, a bug or no answer;
  `src/command.js` spells a run as its command line, and
  finds the flags a sentence names so `dom.js`' `sentence` keeps each
  on one line.
  All of these but `dom.js`, the DOM builder, are pure and unit-tested
  without a browser. Linted with `src` and `tests`, unlike the ejs
  template trees.

## Version pins are a registry, not a grep

`composition/version-pins.json` registers every framework and tool
version the templates pin — BOMs, wrappers, toolchain majors, image
tags, action refs — both in this directory and in the
`src/domain/core/adapters/` sources that embed template content.
`tests/version-pins.test.ts` guards it in `verify` the way
`ci-workflow.test.ts` guards the shard matrix: registry ↔ templates must
agree, and a sweep fails on any pin-shaped string no entry claims.
**Extend the registry, never the sweep's blind spots.**

Bumping a pin is a human-reviewed change that updates the template(s)
and the registry together, proved by the e2e grid. The weekly drift
report that compares each entry against its upstream latest stable is
`version-currency.yml` — see [`.github/`](../.github/AGENTS.md). A pin
kept under a major on purpose says so in its entry's `hold` (`below`,
`reason`), and the report reads the latest stable below it: a hold is
not drift. Lift it when its reason is gone.

This file and its `CLAUDE.md` pointer are keel's own contributor notes
and are excluded from the published tarball (`package.json` → `files`);
everything else in this directory ships.
