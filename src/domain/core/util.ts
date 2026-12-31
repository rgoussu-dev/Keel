/**
 * Tiny utilities shared by composition adapters. Kept narrow on
 * purpose — anything more specific (case helpers, language
 * resolution) belongs to the adapter that needs it, not to a
 * grab-bag module.
 */

/**
 * Converts a dotted Java package (`com.acme.cli`) to its
 * directory path (`com/acme/cli`). Used by adapters that render
 * package-qualified Java sources into `src/main/java/...`.
 */
export function packageToPath(pkg: string): string {
  return pkg.replace(/\./g, '/');
}

/**
 * Detects the dominant line ending of a text file being patched.
 * Brownfield files (and Windows checkouts under `core.autocrlf`) may
 * be CRLF; splicing LF-only lines into them mixes endings, and
 * LF-authored multi-line anchors silently fail to match.
 */
export function eolOf(text: string): string {
  return text.includes('\r\n') ? '\r\n' : '\n';
}

/**
 * Converts an LF-authored patch fragment (a block to insert, or a
 * multi-line anchor to match) to the target file's line ending.
 * Identity for LF, so LF files round-trip byte-identical.
 */
export function withEol(fragment: string, eol: string): string {
  return eol === '\n' ? fragment : fragment.replace(/\n/g, eol);
}

/**
 * Wraps a patch-apply function so it always operates on LF text: a
 * CRLF file is normalized before `fn` runs and restored after, so
 * LF-authored anchors match and splices stay uniform without every
 * anchor converting individually. LF files pass through untouched.
 * The right tool for patchers with many multi-line anchors; simple
 * appends convert their one fragment with {@link withEol} instead.
 */
export function eolAware(fn: (existing: string) => string): (existing: string) => string {
  return (existing) => {
    const eol = eolOf(existing);
    if (eol === '\n') return fn(existing);
    return fn(existing.replace(/\r\n/g, '\n')).replace(/\n/g, eol);
  };
}

const BASE_PACKAGE_RE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/;
const PROJECT_NAME_RE = /^[a-z][a-z0-9-]{0,62}$/;

/**
 * Validates a `basePackage` answer shared by the JVM bootstrap
 * adapters: a dotted lowercase identifier (e.g. `com.example`).
 * Returns the input on success; throws with `adapterName` as the
 * message prefix otherwise.
 */
export function validateBasePackage(s: string, adapterName: string): string {
  if (!BASE_PACKAGE_RE.test(s)) {
    throw new Error(
      `${adapterName}: invalid basePackage '${s}' — must be a dotted lowercase identifier (e.g. com.example)`,
    );
  }
  return s;
}

/**
 * Validates a `projectName` answer shared by the JVM bootstrap
 * adapters: lowercase + digits + dashes, starting with a letter,
 * at most 63 chars. Returns the input on success; throws with
 * `adapterName` as the message prefix otherwise.
 */
export function validateProjectName(s: string, adapterName: string): string {
  if (!PROJECT_NAME_RE.test(s)) {
    throw new Error(
      `${adapterName}: invalid projectName '${s}' — lowercase + digits + dashes, start with a letter, ≤63 chars`,
    );
  }
  return s;
}

/**
 * The first `projectName` any bootstrap recorded in the manifest —
 * every stack's bootstrap asks it under its own adapter id, so
 * cross-stack adapters (dev-env, observability's monitoring stack)
 * scan the answer map instead of hard-coding bootstrap ids. Falls
 * back to `'service'` when no bootstrap has run.
 */
export function anyProjectName(manifest: {
  readonly answers: Readonly<Record<string, Readonly<Record<string, string>>>>;
}): string {
  for (const answers of Object.values(manifest.answers)) {
    const name = answers?.projectName;
    if (name) return name;
  }
  return 'service';
}

/**
 * Splices `lines` in immediately before a file's first `import`
 * statement.
 *
 * Anchoring on the first *import* rather than on the first line is
 * the whole point: a module that opens with a `/** … *\/` doc comment
 * — which every assembly point keel emits does — would otherwise take
 * the new imports into the middle of that comment, where they are
 * silently inert. The symptom is `TS2304: cannot find name`, pointing
 * at the use rather than at the swallowed import.
 *
 * Falls back to prepending when the file has no import at all, which
 * is the only sensible place left.
 */
export function beforeFirstImport(existing: string, lines: string): string {
  const match = /^import\s/m.exec(existing);
  if (match === null) return `${lines}\n${existing}`;
  return `${existing.slice(0, match.index)}${lines}\n${existing.slice(match.index)}`;
}

/** C-family source — Java, Gradle's Kotlin DSL, TypeScript — or JSONC, as {@link codeOnly} reads it. */
export interface CodeOnly {
  /**
   * The source with every comment, and the inside of every string and
   * character literal, blanked to spaces, line breaks kept: the same
   * length, so an index into one is an index into the other.
   */
  readonly code: string;
  /** Whether the source holds a comment. */
  readonly hasComment: boolean;
}

/**
 * Reads source as code alone, for the patches that read a list rather
 * than match a line — a composition root's handlers, a dev container's
 * features, a Gradle settings file's includes: its brackets, its
 * commas, its last entry. A `,` or `)` inside `"a, b"`, `//` inside a
 * URL, or an entry inside a comment is not the list's.
 *
 * C-family comments and literals are all it knows — `"…"`, `'…'`,
 * `` `…` ``, and a `"""…"""` block — which is enough for those lists,
 * not a grammar: a template's `${…}` reads as part of its literal.
 */
export function codeOnly(source: string): CodeOnly {
  const code = source.split('');
  const blank = (from: number, to: number): void => {
    for (let k = from; k < to; k += 1) if (code[k] !== '\n') code[k] = ' ';
  };
  const endOf = (closer: string, from: number): number => {
    const at = source.indexOf(closer, from);
    return at === -1 ? source.length : at;
  };
  let hasComment = false;
  let i = 0;
  while (i < source.length) {
    if (source.startsWith('//', i) || source.startsWith('/*', i)) {
      const line = source[i + 1] === '/';
      const end = line ? endOf('\n', i) : Math.min(endOf('*/', i + 2) + 2, source.length);
      blank(i, end);
      hasComment = true;
      i = end;
    } else if (source.startsWith('"""', i)) {
      const end = endOf('"""', i + 3);
      blank(i + 3, end);
      i = end + 3;
    } else if (`"'\``.includes(source[i] as string)) {
      let end = i + 1;
      while (end < source.length && source[end] !== source[i]) end += source[end] === '\\' ? 2 : 1;
      blank(i + 1, Math.min(end, source.length));
      i = end + 1;
    } else {
      i += 1;
    }
  }
  return { code: code.join(''), hasComment };
}
