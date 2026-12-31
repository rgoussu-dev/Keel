/**
 * The Quarkus peer-context adapters — `walking-skeleton/quarkus-peer-context`,
 * a shell and a wiring adapter per entrypoint (`…-cli`, `…-rest`).
 *
 * Quarkus binds guestbook's `Welcome` port with a CDI `@Produces`
 * method on the assembly's existing `MediatorProducer`, and marks
 * `guestbook/domain/core` a bean archive so ArC discovers the
 * `@DomainHandler`-stereotyped handler inside it — the same
 * `beans.xml` the greeting module already carries.
 *
 * See [`jvm-peer-context.ts`](./jvm-peer-context.ts) for what the peer
 * context is and what it proves; this file is only how Quarkus wires
 * it.
 */

import {
  appendToClassBody,
  freshServiceDoc,
  jvmPeerContextAdapters,
  peerNames,
  PEER_PORT,
  STALE_SERVICE_DOC,
  type PeerBinding,
} from './jvm-peer-context.js';
import { PEER_MODULE } from './module-layout.js';
import { QUARKUS_CLI_BOOTSTRAP_ID } from './quarkus-cli-bootstrap.js';
import { QUARKUS_REST_BOOTSTRAP_ID } from './quarkus-rest-bootstrap.js';
import type { Adapter, ContributionPatch } from '../../contract/composition.js';

export const QUARKUS_PEER_CONTEXT_ID = 'walking-skeleton/quarkus-peer-context';

/** The bean-archive marker for `guestbook/domain/core`. */
const BEAN_ARCHIVE_TREE = 'quarkus';

const PRODUCER_DOC = `    /**
     * Binds guestbook's {@link Welcome} port to the greeting module.
     * This is the carve-out seam: swapping {@link GreetingWelcome}
     * for an HTTP twin built on greeting's published API moves that
     * module into its own service, and nothing above this line
     * changes.
     *
     * <p>The peer is injected as {@link Instance} and handed over as
     * a supplier, not resolved here. The mediator is built by
     * materialising every handler, so resolving the greeting service
     * at this point would close a construction cycle — mediator →
     * SignHandler → Welcome → GreetingService → mediator — and the
     * container would recurse until the stack ran out. Deferring the
     * lookup to the first call breaks it.
     */`;

function welcomeBinding(binding: PeerBinding): readonly ContributionPatch[] {
  const names = peerNames(binding.basePackage);
  const anchorImport = `import ${names.serviceAdapter};`;
  const imports = [anchorImport, `import ${names.welcome};`, `import ${names.gateway};`].join('\n');
  const producer = `${PRODUCER_DOC}
    @Produces
    @Singleton
    public Welcome welcome(Instance<GreetingService> greeting) {
        return new GreetingWelcome(greeting::get);
    }`;
  return [
    {
      target: binding.sourceFile('MediatorProducer'),
      apply: (existing) => {
        if (existing.includes('GreetingWelcome')) return existing;
        if (!existing.includes(anchorImport)) {
          throw new Error(
            `${binding.adapterId}: could not find the GreetingServiceAdapter import in the composition root`,
          );
        }
        const withImports = existing.replace(anchorImport, imports);
        const withDoc = withImports.replace(
          STALE_SERVICE_DOC,
          freshServiceDoc(PEER_MODULE, PEER_PORT, null),
        );
        return appendToClassBody(withDoc, producer);
      },
    },
  ];
}

const quarkusPeerContext = jvmPeerContextAdapters({
  id: QUARKUS_PEER_CONTEXT_ID,
  bootstrapIds: { cli: QUARKUS_CLI_BOOTSTRAP_ID, rest: QUARKUS_REST_BOOTSTRAP_ID },
  frameworkTemplates: [BEAN_ARCHIVE_TREE],
  bind: welcomeBinding,
});

/** The shell: guestbook's own modules and their registration. */
export const quarkusPeerContextAdapter: Adapter = quarkusPeerContext.shell;

/** The wiring into the CLI's assembly, `application/cli`. */
export const quarkusPeerContextCliAdapter: Adapter = quarkusPeerContext.wiring.cli;

/** The wiring into the REST assembly, `application/api`. */
export const quarkusPeerContextRestAdapter: Adapter = quarkusPeerContext.wiring.rest;
