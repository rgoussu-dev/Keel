/**
 * The `walking-skeleton` vertical — emits the thinnest end-to-end
 * runnable project for a given stack/arch combo.
 *
 * Adapters in this vertical compose by predicate: the bootstraps
 * pick the entrypoint shape (Quarkus CLI and REST, Go CLI, Go HTTP, TS CLI,
 * TS HTTP, a web-components SPA), and shared adapters like
 * `sample-port-fake` / `go-port-fake` / `wc-sample-port-fake` add the hexagonal
 * niceties wherever they apply. Each dimension is covered
 * per-platform — e.g. `build-tool` by `gradle-wrapper` under
 * `pkg.gradle`, `maven-wrapper` under `pkg.maven`, and `npm-install`
 * under `pkg.npm` — and the resolver picks whichever predicates
 * match the project's tag set.
 * The Go entrypoints are additive — a tag set carrying both
 * `arch.cli` and `arch.server-http` ships both deployment units on
 * one shared bootstrap shell.
 */

import { PEER_CONTEXT_NEEDS_MODULITH } from '../adapters/module-layout.js';
import { goBootstrapAdapter } from '../adapters/go-bootstrap.js';
import { goCliBootstrapAdapter } from '../adapters/go-cli-bootstrap.js';
import { goHttpBootstrapAdapter } from '../adapters/go-http-bootstrap.js';
import {
  goPeerContextAdapter,
  goPeerContextCliAdapter,
  goPeerContextHttpAdapter,
} from '../adapters/go-peer-context.js';
import {
  tsPeerContextAdapter,
  tsPeerContextCliAdapter,
  tsPeerContextHttpAdapter,
} from '../adapters/ts-peer-context.js';
import { wcPeerContextAdapter } from '../adapters/wc-peer-context.js';
import { goPortFakeAdapter } from '../adapters/go-port-fake.js';
import { gradleWrapperAdapter } from '../adapters/gradle-wrapper.js';
import { mavenWrapperAdapter } from '../adapters/maven-wrapper.js';
import { npmInstallAdapter } from '../adapters/npm-install.js';
import {
  quarkusPeerContextAdapter,
  quarkusPeerContextCliAdapter,
  quarkusPeerContextRestAdapter,
} from '../adapters/quarkus-peer-context.js';
import { pnpmInstallAdapter } from '../adapters/pnpm-install.js';
import { quarkusCliBootstrapAdapter } from '../adapters/quarkus-cli-bootstrap.js';
import { quarkusRestBootstrapAdapter } from '../adapters/quarkus-rest-bootstrap.js';
import { samplePortFakeAdapter } from '../adapters/sample-port-fake.js';
import { tsCliBootstrapAdapter } from '../adapters/ts-cli-bootstrap.js';
import { tsHttpBootstrapAdapter } from '../adapters/ts-http-bootstrap.js';
import { tsPortFakeAdapter } from '../adapters/ts-port-fake.js';
import { wcDesignSystemAdapter } from '../adapters/wc-design-system.js';
import { wcSamplePortFakeAdapter } from '../adapters/wc-sample-port-fake.js';
import { wcSpaBootstrapAdapter } from '../adapters/wc-spa-bootstrap.js';
import type { Vertical } from '../../contract/composition.js';

export const walkingSkeletonVertical: Vertical = {
  id: 'walking-skeleton',
  title: 'Walking skeleton',
  description: 'Greenfield project skeleton with a runnable end-to-end slice.',
  dimensions: ['entrypoint', 'port-example', 'build-tool'],
  // The peer context is this vertical's capability, so the rule
  // constraining it is this vertical's to declare. @see Conflict
  conflicts: [PEER_CONTEXT_NEEDS_MODULITH],
  adapters: [
    quarkusCliBootstrapAdapter,
    quarkusRestBootstrapAdapter,
    samplePortFakeAdapter,
    quarkusPeerContextAdapter,
    quarkusPeerContextCliAdapter,
    quarkusPeerContextRestAdapter,
    gradleWrapperAdapter,
    mavenWrapperAdapter,
    goBootstrapAdapter,
    goCliBootstrapAdapter,
    goHttpBootstrapAdapter,
    goPeerContextAdapter,
    goPeerContextCliAdapter,
    goPeerContextHttpAdapter,
    tsPeerContextAdapter,
    tsPeerContextCliAdapter,
    tsPeerContextHttpAdapter,
    wcPeerContextAdapter,
    goPortFakeAdapter,
    tsCliBootstrapAdapter,
    tsHttpBootstrapAdapter,
    tsPortFakeAdapter,
    wcSpaBootstrapAdapter,
    wcSamplePortFakeAdapter,
    wcDesignSystemAdapter,
    npmInstallAdapter,
    pnpmInstallAdapter,
  ],
};
