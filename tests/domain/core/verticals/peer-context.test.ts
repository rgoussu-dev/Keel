/**
 * Tests for the JVM peer-context family — the second bounded context
 * `keel new --module-layout=modulith --with-peer-context` scaffolds,
 * on Quarkus.
 *
 * What is worth asserting here is narrow, and deliberately so. The
 * guestbook tree is checked once; everything else is the **binding**,
 * and a binding is only half-checkable from emitted text. These tests
 * hold the half that is: that the container is told about the new
 * context in the place it needs telling, and that the peer is resolved
 * through a deferred handle rather than eagerly.
 *
 * The other half is not assertable from files at all: whether the
 * container actually finds the handler. That is what the emitted
 * `GuestbookWiringTest` is for, and what
 * `tests/e2e/walking-skeleton-modulith.test.ts` runs.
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
import { resolveVertical } from '../../../../src/domain/core/resolver.js';
import { makeCtx } from '../../../../src/domain/core/apply.js';
import { FakeProcessRunner } from '../../../../src/infrastructure/process/fake.js';
import type {
  Adapter,
  ContributionPatch,
  Tag,
} from '../../../../src/domain/contract/composition.js';
import { walkingSkeletonVertical } from '../../../../src/domain/core/verticals/walking-skeleton.js';
import {
  MODULITH_LAYOUT_TAG,
  PEER_CONTEXT_TAG,
} from '../../../../src/domain/core/adapters/module-layout.js';
import { emptyManifestV2 } from '../../../../src/domain/contract/manifest.js';
import { FsTree } from '../../../../src/infrastructure/tree/fs-tree.js';

/** Both JVM bootstraps answer the same two questions, identically. */
const BOOTSTRAP_ANSWERS = Object.fromEntries(
  ['cli', 'rest'].map((arch) => [
    `walking-skeleton/quarkus-${arch}-bootstrap`,
    { basePackage: 'com.example', projectName: 'demo' },
  ]),
);

type Arch = 'cli' | 'rest';

const cwds: string[] = [];

/** Installs the walking skeleton with the peer context opted in. */
const scaffold = async (arch: Arch, peer = true): Promise<FsTree> => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'keel-peer-'));
  cwds.push(dir);
  const tree = new FsTree(dir);
  await installVertical({
    vertical: walkingSkeletonVertical,
    manifest: {
      ...emptyManifestV2('2026-08-14T00:00:00Z', '0.5.0-alpha'),
      tags: [
        'lang.java',
        'runtime.jvm',
        'pkg.gradle',
        'framework.quarkus',
        'arch.hexagonal',
        arch === 'cli' ? 'arch.cli' : 'arch.server-http',
        MODULITH_LAYOUT_TAG,
        ...(peer ? [PEER_CONTEXT_TAG] : []),
      ],
      answers: BOOTSTRAP_ANSWERS,
    },
    tree,
    mode: 'non-interactive',
    prompt: rejectingPrompt,
    logger: new FakeLogger(),
    cwd: dir,
    templates: ejsTemplateSource,
    processes: spawnProcessRunner,
    now: () => '2026-08-14T12:00:00Z',
  });
  return tree;
};

const read = (tree: FsTree, file: string): string => tree.read(file)?.toString() ?? '';

beforeEach(() => {
  cwds.length = 0;
});

afterEach(async () => {
  await Promise.all(cwds.map((c) => fs.remove(c)));
});

describe('the guestbook context', () => {
  it('has a port that names no peer', async () => {
    const tree = await scaffold('rest');

    const port = read(
      tree,
      'modules/guestbook/domain/contract/src/main/java/com/example/guestbook/domain/contract/signing/Welcome.java',
    );
    expect(port).toContain('Welcome');
    // The prose may name greeting to explain what it avoids; the code
    // must not depend on it. Imports are the part that binds.
    expect(
      port.split('\n').filter((l) => l.startsWith('import ')),
      'the consumer port must not import the provider',
    ).toEqual([]);

    // Exactly one class names two contexts, and it is the gateway.
    const gateway = read(
      tree,
      'modules/guestbook/infra/greeting-gateway/src/main/java/com/example/guestbook/infra/greetinggateway/GreetingWelcome.java',
    );
    expect(gateway).toContain('com.example.greeting.userside.service.GreetingService');
    expect(
      gateway.split('\n').filter((l) => l.startsWith('import ') && l.includes('greeting.domain')),
      "the gateway must not reach past the seam into greeting's domain",
    ).toEqual([]);
  });
});

describe('the CDI binding', () => {
  it('produces Welcome from a lazily-resolved Instance', async () => {
    const producer = read(
      await scaffold('rest'),
      'application/api/src/main/java/com/example/application/api/MediatorProducer.java',
    );
    expect(producer).toContain('Welcome welcome(Instance<GreetingService> greeting)');
  });

  it('marks the peer core a bean archive, as the greeting module is', async () => {
    const tree = await scaffold('rest');
    expect(
      tree.read('modules/guestbook/domain/core/src/main/resources/META-INF/beans.xml'),
    ).not.toBeNull();
  });
});

describe('the wiring test — the only thing that catches a handler nobody found', () => {
  it.each([
    { arch: 'rest' as const, suffix: 'api' },
    { arch: 'cli' as const, suffix: 'cli' },
  ])('lands in the $arch assembly under its own package', async ({ arch, suffix }) => {
    const test = read(
      await scaffold(arch),
      `application/${suffix}/src/test/java/com/example/application/${suffix}/GuestbookWiringTest.java`,
    );
    expect(test).toContain(`package com.example.application.${suffix}`);
    expect(test, 'the test must dispatch through the real mediator').toContain(
      'mediator.dispatch(',
    );
    expect(test).toContain('SignCommand("Romain")');
  });
});

describe('without the flag, nothing changes', () => {
  it('leaves the skeleton exactly as the modulith emits it', async () => {
    const tree = await scaffold('rest', false);
    expect(tree.read('modules/guestbook/domain/contract/build.gradle.kts')).toBeNull();
    expect(read(tree, 'settings.gradle.kts')).not.toContain('guestbook');
    expect(read(tree, 'application/api/build.gradle.kts')).not.toContain('guestbook');
  });
});

/**
 * On a stack composing `arch.cli` and `arch.server-http`, the peer
 * context has *two* assemblies to reach — and the adapter used to
 * take whichever one an `if (arch.cli)` picked, wiring the CLI and
 * leaving the HTTP assembly knowing nothing of guestbook. That
 * project compiles, packages and starts; it simply does not do half
 * of what was asked for. One wiring adapter per entrypoint, each
 * selected by its predicate, is what removes it (roadmap R.3d): a
 * project with both matches both, and one that grows the other
 * entrypoint installs the one that newly matches.
 */
describe('a composed cli + server-http project wires the peer into both assemblies', () => {
  const composed = async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'keel-peer-combo-'));
    cwds.push(dir);
    const tree = new FsTree(dir);
    await installVertical({
      vertical: walkingSkeletonVertical,
      manifest: {
        ...emptyManifestV2('2026-08-14T00:00:00Z', '0.5.0-alpha'),
        tags: [
          'lang.java',
          'runtime.jvm',
          'pkg.gradle',
          'framework.quarkus',
          'arch.hexagonal',
          'arch.cli',
          'arch.server-http',
          MODULITH_LAYOUT_TAG,
          PEER_CONTEXT_TAG,
        ],
        answers: BOOTSTRAP_ANSWERS,
      },
      tree,
      mode: 'non-interactive',
      prompt: rejectingPrompt,
      logger: new FakeLogger(),
      cwd: dir,
      templates: ejsTemplateSource,
      processes: spawnProcessRunner,
      now: () => '2026-08-14T12:00:00Z',
    });
    return tree;
  };

  it('declares guestbook on both assemblies', async () => {
    const tree = await composed();

    for (const assembly of ['application/cli', 'application/api']) {
      const build = read(tree, `${assembly}/build.gradle.kts`);
      expect(build, `${assembly} must depend on guestbook's core`).toContain(
        'modules:guestbook:domain:core',
      );
    }
  });

  it('renders a wiring test into both assemblies', async () => {
    const tree = await composed();
    const test = (pkg: string): string =>
      read(
        tree,
        `application/${pkg}/src/test/java/com/example/application/${pkg}/GuestbookWiringTest.java`,
      );

    expect(test('cli'), 'missing the CLI wiring test').not.toBe('');
    // The same test in each, but for the package its assembly is in.
    expect(test('cli')).toBe(
      test('api').replace('com.example.application.api', 'com.example.application.cli'),
    );
  });

  it('resolves the shell and one wiring adapter per entrypoint', () => {
    const tags = [
      'lang.java',
      'runtime.jvm',
      'pkg.gradle',
      'framework.quarkus',
      'arch.hexagonal',
      MODULITH_LAYOUT_TAG,
      PEER_CONTEXT_TAG,
    ];
    const shell = 'walking-skeleton/quarkus-peer-context';
    const peers = (entrypoints: readonly string[]): readonly string[] =>
      resolveVertical(walkingSkeletonVertical, [...tags, ...entrypoints])
        .map((adapter) => adapter.id)
        .filter((id) => id.startsWith(shell));

    expect(peers(['arch.cli', 'arch.server-http'])).toEqual([
      shell,
      `${shell}-cli`,
      `${shell}-rest`,
    ]);
    expect(peers(['arch.cli'])).toEqual([shell, `${shell}-cli`]);
    expect(peers(['arch.server-http'])).toEqual([shell, `${shell}-rest`]);
  });
});

/**
 * A wiring adapter's patches are its own: a composition root drifted
 * past its anchors is reported against the adapter that patches it,
 * the one per entrypoint (roadmap R.3d).
 */
describe('the peer’s wiring adapter, on its own assembly', () => {
  /** A peer modulith's tags, on one entrypoint and build system. */
  const tagsOf = (entrypoint: Tag, pkg: 'gradle' | 'maven'): readonly Tag[] => [
    'lang.java',
    'runtime.jvm',
    `pkg.${pkg}`,
    'framework.quarkus',
    'arch.hexagonal',
    entrypoint,
    MODULITH_LAYOUT_TAG,
    PEER_CONTEXT_TAG,
  ];

  /** The patches `adapter` contributes on a project with `tags`. */
  const patchesOf = async (
    adapter: Adapter,
    tags: readonly Tag[],
  ): Promise<readonly ContributionPatch[]> => {
    const manifest = {
      ...emptyManifestV2('2026-08-14T00:00:00Z', '0.5.0-alpha'),
      tags: [...tags],
      answers: BOOTSTRAP_ANSWERS,
    };
    const ctx = makeCtx(
      adapter,
      {},
      {
        manifest,
        logger: new FakeLogger(),
        cwd: os.tmpdir(),
        templates: ejsTemplateSource,
        processes: new FakeProcessRunner(),
      },
    );
    return (await adapter.contribute(ctx)).patches ?? [];
  };

  it('names itself on every build system and entrypoint, whatever drifted', async () => {
    const named: string[] = [];
    for (const pkg of ['gradle', 'maven'] as const) {
      for (const [entrypoint, arch] of [
        ['arch.cli', 'cli'],
        ['arch.server-http', 'rest'],
      ] as const) {
        const tags = tagsOf(entrypoint, pkg);
        const id = `walking-skeleton/quarkus-peer-context-${arch}`;
        const adapter = resolveVertical(walkingSkeletonVertical, tags).find((a) => a.id === id);
        expect(adapter, id).toBeDefined();
        // Every file it patches, drifted past recognition: each
        // patch refuses, and says which adapter it is.
        for (const patch of await patchesOf(adapter as Adapter, tags)) {
          expect(() => patch.apply(''), `${id} on ${patch.target}`).toThrow(`${id}: `);
          named.push(id);
        }
      }
    }
    // A build file and a composition root on each of the four.
    expect(named).toHaveLength(8);
  });
});
