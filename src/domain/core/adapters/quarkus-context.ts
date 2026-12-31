/**
 * The Quarkus added-context adapters —
 * `bounded-context/quarkus-context`, a shell and a wiring adapter per
 * entrypoint (`…-cli`, `…-rest`).
 *
 * Quarkus needs **no list widened**. ArC discovers `@DomainHandler`
 * because the kernel declares it a CDI stereotype, so a new context's
 * handler is found the moment its module is a bean archive — which is
 * the one thing this adapter adds beyond the shared machinery: the
 * same empty `beans.xml` marker the greeting and guestbook modules
 * already carry.
 *
 * Everything the container has to be *told* lives in the context's own
 * `<Module>Wiring` class, emitted from the template tree rather than
 * patched into `MediatorProducer`. See
 * [`jvm-context.ts`](./jvm-context.ts) for why that is a new file per
 * context and not another producer method on the shared root.
 */

import { jvmContextAdapters } from './jvm-context.js';
import { QUARKUS_CLI_BOOTSTRAP_ID } from './quarkus-cli-bootstrap.js';
import { QUARKUS_REST_BOOTSTRAP_ID } from './quarkus-rest-bootstrap.js';
import type { Adapter } from '../../contract/composition.js';

export const QUARKUS_CONTEXT_ID = 'bounded-context/quarkus-context';

/** The bean-archive marker for `modules/<name>/domain/core`. */
const BEAN_ARCHIVE_TREE = 'quarkus';

const quarkusContext = jvmContextAdapters({
  id: QUARKUS_CONTEXT_ID,
  bootstrapIds: { cli: QUARKUS_CLI_BOOTSTRAP_ID, rest: QUARKUS_REST_BOOTSTRAP_ID },
  rootClass: 'MediatorProducer',
  frameworkTemplates: [BEAN_ARCHIVE_TREE],
});

/** The shell: the context's own modules and their registration. */
export const quarkusContextAdapter: Adapter = quarkusContext.shell;

/** The wiring into the CLI's assembly, `application/cli`. */
export const quarkusContextCliAdapter: Adapter = quarkusContext.wiring.cli;

/** The wiring into the REST assembly, `application/api`. */
export const quarkusContextRestAdapter: Adapter = quarkusContext.wiring.rest;
