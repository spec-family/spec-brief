/**
 * Archival and its reverse, planned.
 *
 * A plan is a pure function of the corpus and a request: what would be
 * refused and why, the text every touched file would hold afterwards, and the
 * operations that get there. Nothing is written here. `--dry-run` prints a
 * plan; `apply.ts` executes one as a transaction. Splitting the two is what
 * makes the ceremony testable without a disk and previewable without risk.
 */

import { BANNER_CLOSE, BANNER_OPEN, type Brief, lineOfField, parseBrief } from './brief.js';
import type { Config } from './config.js';
import { type Corpus, resolveDependency } from './corpus.js';
import { editable, type FrontMatter, readFrontMatter, removeEntry, renderScalar, setEntry } from './frontmatter.js';
import type { CommitInfo, FileChange } from './git.js';
import { type Glob, matchGlob, parseGlob, readingIn } from './glob.js';
import { INTEGRITY_FIELD, integrityOf } from './integrity.js';
import { dirOf, linesLinkingTo, normalisePath, rewriteLinks } from './links.js';
import { configuredSeverity } from './lint.js';
import type { Scan } from './markdown.js';
import { claimLabel, lookUp } from './references.js';
import { type ScopeChange, scopeChanges, scopeOf } from './scope.js';
import { encodeLike, fillTemplate, inWords, joinLines, labelMatches, templateHoles } from './text.js';
import type { Finding, Severity } from './types.js';

export interface PullRequest {
  readonly number: number;
  readonly url: string | null;
}

/**
 * Why the files a round changed are unknown. `git`: there was no git to ask.
 * `revision`: no commit was named and no base configured, so no diff was
 * read. `merged`: the commit is already in the base branch, so the diff from
 * their merge base is empty whatever the round changed - archiving on the base
 * branch after the merge.
 */
export type Unmeasured =
  | { readonly reason: 'git' }
  | { readonly reason: 'revision' }
  | { readonly reason: 'merged'; readonly base: string; readonly commit: string };

export interface ArchiveRequest {
  /** `YYYY-MM-DD`. */
  readonly date: string;
  readonly summary?: string | undefined;
  readonly pr?: PullRequest | undefined;
  readonly commit?: CommitInfo | undefined;
  /** The files the round changed, when they were read. */
  readonly changes?: readonly FileChange[] | undefined;
  /**
   * Why `changes` is missing, when the caller knows. Without changes the
   * scope checks have nothing to check, and a plan that said nothing would
   * read as a round that stayed in scope.
   */
  readonly unmeasured?: Unmeasured | undefined;
  /**
   * The brief as the revision the changes are measured from has it: `text`
   * is `null` where that revision has no such file. Without it the brief's
   * own scope is not compared with what the round started from.
   */
  readonly before?: { readonly revision: string; readonly text: string | null } | undefined;
  /**
   * The other live briefs the round changed, as that revision has each:
   * `text` is `null` for one it does not hold, which the round wrote. Each
   * that is active or deferred is compared with its scope as the round found
   * it; one not given is not.
   */
  readonly others?: readonly { readonly file: string; readonly text: string | null }[] | undefined;
  /** The files of the tree, which decide whether a literal scope pattern names a directory. */
  readonly repoFiles?: readonly string[] | null | undefined;
  /** Uncommitted paths, when the working tree was read. */
  readonly dirty?: readonly string[] | undefined;
  readonly allowDirty?: boolean | undefined;
  /** Out-of-scope changes refuse the archival instead of warning. */
  readonly strict?: boolean | undefined;
  /** The corpus's lint findings; errors on the brief refuse the archival. */
  readonly findings?: readonly Finding[] | undefined;
  /**
   * The documents the brief names in `raises`, by repository path, `null`
   * for one that is not a file there. A claim in a document not given is not
   * checked.
   */
  readonly documents?: ReadonlyMap<string, string | null> | undefined;
}

export type FileOp =
  | {
      readonly kind: 'write';
      readonly path: string;
      readonly content: string;
      /** What the file holds when the plan is made; `null` for a file that must not exist yet. */
      readonly before: string | null;
    }
  | { readonly kind: 'remove'; readonly path: string; readonly before: string };

export interface Plan {
  readonly action: 'archive' | 'unarchive';
  readonly brief: Brief;
  readonly from: string;
  readonly to: string;
  /** The brief is already where this action would put it. */
  readonly done: boolean;
  readonly ops: readonly FileOp[];
  /** Why the action is refused; empty when it may proceed. */
  readonly blocking: readonly Finding[];
  readonly warnings: readonly Finding[];
  readonly linksRewritten: number;
  readonly inboundRewritten: readonly string[];
  /** Links archived briefs hold to the old path. They are frozen and left as they are. */
  readonly inboundFrozen: readonly { readonly file: string; readonly line: number }[];
  readonly banner: readonly string[];
  readonly changes: readonly FileChange[];
}

function problem(
  brief: Brief,
  rule: string,
  severity: Severity,
  line: number,
  message: string,
  hint?: string,
): Finding {
  return { rule, severity, message, file: brief.file, line, brief: brief.id ?? undefined, hint };
}

function lineOf(brief: Brief, key: string): number {
  return lineOfField(brief, key) + 1;
}

function protectedFinding(brief: Brief, path: string): Finding {
  return {
    ...problem(brief, 'protected-file', 'error', lineOf(brief, 'protectedFiles'), `the round changed ${path}, which this brief protects`, 'revert the change, or ask the person who approved the brief to rule on it (spec-harness escalate): a signed ruling, which a plugin that verifies rulings reads, lifts this'),
    path,
  };
}

/**
 * The files a round changed outside its scope: one finding, since the scope
 * is one defect however many files show it - widened once, or explained once.
 */
function outOfScopeFinding(brief: Brief, paths: readonly string[], strict: boolean): Finding {
  return {
    ...problem(
      brief,
      'out-of-scope',
      strict ? 'error' : 'warning',
      lineOf(brief, 'affectedFiles'),
      `the round changed ${paths.length} file(s) outside affectedFiles: ${listed(paths)}`,
      'widen affectedFiles if the scope was wrong, or say why in the summary',
    ),
    paths,
  };
}

/**
 * How the round changed its own brief's scope: each pattern its
 * `protectedFiles` lost and each its `affectedFiles` gained since the
 * revision it is measured from, one finding each. A round that may loosen
 * the brief it runs under is bounded by nothing: it drops a file from the
 * protections, changes the file, and the archive saw a change in scope at
 * most. Only the two scope fields are compared, so a tick, a ruling row, a
 * banner or any other edit of the brief is none. Each names the pattern, as
 * a waiver names it, and the files the round changed that the change let
 * through, which the brief as it started would have refused or called out of
 * scope. A brief the revision does not have was written by the round, and a
 * person reviews it whole.
 */
/**
 * What a scope change says, measured from the revision `at`; `before` is
 * the brief's `affectedFiles` there, which a scope that bounds nothing any
 * more names.
 */
export function scopeChangeMessage(change: ScopeChange, at: string, before: readonly string[]): string {
  const { field, pattern, undecided } = change;
  if (field === 'protectedFiles') {
    return undecided
      ? `whether protectedFiles still covers "${pattern}", as it did at ${at}, is undecided: the search met its budget`
      : `protectedFiles no longer covers "${pattern}", as it did at ${at}`;
  }
  if (pattern === '**') {
    return `affectedFiles no longer bounds the round: it names no pattern that can be read, and named ${inWords(before.map((p) => `"${p}"`))} at ${at}`;
  }
  return undecided
    ? `whether affectedFiles covered "${pattern}" at ${at} is undecided: the search met its budget`
    : `affectedFiles covers "${pattern}", which it did not at ${at}`;
}

/** The files the round changed that `own` matches and none of `unless` does. */
function letThrough(work: readonly FileChange[], own: Glob, unless: readonly Glob[]): string[] {
  return work.filter((c) => matchGlob(own, c.path) && !unless.some((g) => matchGlob(g, c.path))).map((c) => c.path);
}

function scopeChangedFindings(corpus: Corpus, brief: Brief, request: ArchiveRequest, work: readonly FileChange[], severity: Severity): Finding[] {
  const before = request.before;
  if (before === undefined || before.text === null) return [];
  const old = parseBrief(brief.file, before.text, corpus.config, brief.phase);
  const reading = readingIn(request.repoFiles ?? null);
  // A commit by its short hash, and its parent by the short hash and a caret.
  const at = before.revision.endsWith('^') ? `${before.revision.slice(0, 7)}^` : before.revision.slice(0, 7);
  const kept = globs(brief.protectedFiles);
  const bound = globs(old.affectedFiles);
  return scopeChanges(scopeOf(old, reading), scopeOf(brief, reading)).map((change) => {
    const { field, pattern } = change;
    // Every pattern a change names parses, as scopeChanges read it, and the
    // "**" of a scope that bounds nothing matches every file.
    const own = globs([pattern])[0]!;
    // A protection dropped lets through what the brief still protects
    // nowhere; a scope widened, what it did not cover and does not protect.
    const paths = letThrough(work, own, field === 'protectedFiles' ? kept : [...bound, ...kept]);
    const message = scopeChangeMessage(change, at, old.affectedFiles);
    return {
      ...problem(
        brief,
        'scope-changed',
        severity,
        lineOf(brief, field),
        paths.length === 0 ? message : `${message}, and the round changed ${listed(paths)}`,
        `a round does not change the scope it runs under: restore ${field} as ${at} has it, or have the person who approved the brief rule on the change (spec-harness escalate)`,
      ),
      subject: `${field}: ${pattern}`,
      path: pattern,
      paths,
    };
  });
}

/** What a change to another brief's scope says, and which way it moved: `looser` from the scope the round found to the one it left, `narrower` the other way. */
export function otherChangeMessage(other: string, change: ScopeChange, at: string, looser: boolean): string {
  const { field, pattern, undecided } = change;
  if (pattern === '**') {
    return looser
      ? `${other}'s affectedFiles no longer bounds its round: it names no pattern that can be read, and named some at ${at}`
      : `${other}'s affectedFiles bounds its round, where at ${at} it named no pattern that can be read`;
  }
  // A protection the found scope had and the left one does not cover was dropped; read the other way, added.
  const lost = (field === 'protectedFiles') === looser;
  if (undecided) {
    return lost
      ? `whether ${other}'s ${field} still covers "${pattern}", as it did at ${at}, is undecided: the search met its budget`
      : `whether ${other}'s ${field} covered "${pattern}" at ${at} is undecided: the search met its budget`;
  }
  return lost ? `${other}'s ${field} no longer covers "${pattern}", as it did at ${at}` : `${other}'s ${field} covers "${pattern}", which it did not at ${at}`;
}

/**
 * Where the round changed the scope of another brief that is active or
 * deferred: its round was approved with that scope, and this one changed
 * what it was promised. Both ways count, wider and narrower, and each
 * change is a finding on the brief archived, naming the other brief, the
 * field and the pattern. A draft is left out: its scope is no promise yet,
 * and a round often writes the next brief's draft.
 */
function otherScopeFindings(corpus: Corpus, brief: Brief, request: ArchiveRequest, severity: Severity): Finding[] {
  const revision = request.before?.revision;
  const others = request.others;
  if (revision === undefined || others === undefined) return [];
  const at = revision.endsWith('^') ? `${revision.slice(0, 7)}^` : revision.slice(0, 7);
  const reading = readingIn(request.repoFiles ?? null);
  return others.flatMap(({ file, text }) => {
    const now = corpus.live.find((b) => b.file === file && b !== brief && (b.status === 'active' || b.status === 'deferred'));
    if (now === undefined || text === null) return [];
    const found = scopeOf(parseBrief(file, text, corpus.config, now.phase), reading);
    const left = scopeOf(now, reading);
    const name = now.id ?? now.name;
    return [
      ...scopeChanges(found, left).map((change) => ({ change, looser: true })),
      ...scopeChanges(left, found).map((change) => ({ change, looser: false })),
    ].map(({ change, looser }) => ({
      ...problem(
        brief,
        'other-scope-changed',
        severity,
        1,
        `the round changed another brief's scope: ${otherChangeMessage(name, change, at, looser)}`,
        `a round does not change the scope another round runs under: restore ${change.field} in ${file} as ${at} has it, or have the person who approved ${name} rule on the change`,
      ),
      subject: `${name} ${change.field}: ${change.pattern}`,
    }));
  });
}

/** Where an archive rule's finding goes: an error refuses, and under --strict a warning refuses as an error, as out-of-scope does. */
function place(finding: Finding, strict: boolean, blocking: Finding[], warnings: Finding[]): void {
  if (finding.severity === 'error') blocking.push(finding);
  else if (strict && finding.severity === 'warning') blocking.push({ ...finding, severity: 'error' });
  else warnings.push(finding);
}

const UNMEASURED: Readonly<Record<Unmeasured['reason'], { readonly why: string; readonly hint: string }>> = {
  git: {
    why: 'without git, the files the round changed cannot be read',
    hint: 'archive inside the git work tree without --no-git, and name the round with --commit <rev> or --base <rev>',
  },
  revision: {
    why: 'no commit or base was named, so the files the round changed were not read',
    hint: 'pass --commit <rev> for the commit the round landed as, or --base <rev> for the branch it started from, or set "archiving.base"',
  },
  merged: {
    why: 'the diff from their merge base is empty',
    hint: "archive on the round's branch before it merges, or pass --base <rev> naming the commit the round started from",
  },
};

/**
 * The finding for scope checks that had nothing to check. A brief with no
 * scope has nothing to check either way, so it gets none.
 */
function unmeasuredScope(brief: Brief, request: ArchiveRequest, severity: Severity): Finding | null {
  const unmeasured = request.unmeasured ?? (request.changes === undefined ? ({ reason: 'revision' } satisfies Unmeasured) : undefined);
  const fields = [
    ...(brief.protectedFiles.length > 0 ? ['protectedFiles'] : []),
    ...(brief.affectedFiles.length > 0 ? ['affectedFiles'] : []),
  ];
  if (unmeasured === undefined || fields.length === 0) return null;
  const { why, hint } = UNMEASURED[unmeasured.reason];
  const cause = unmeasured.reason === 'merged' ? `${unmeasured.commit.slice(0, 7)} is already in ${unmeasured.base}, so ${why}` : why;
  return problem(brief, 'scope-unmeasured', severity, lineOf(brief, fields[0] as string), `${fields.join(' and ')} went unchecked: ${cause}`, hint);
}

/**
 * Scope patterns, for matching the files a round changed. A changed path is a
 * file that exists or existed, so a literal pattern is read as either: its own
 * path, and everything beneath it. Nothing can lie beneath a file, so the
 * reading cannot invent a match, and the tree need not be asked - it has
 * changed since the scope was written, by the round itself.
 */
function globs(patterns: readonly string[]): Glob[] {
  return patterns.flatMap((p) => {
    const parsed = parseGlob(p, { literal: 'either' });
    return parsed.ok ? [parsed.glob] : [];
  });
}

/** A list marker opening a line, after its indentation, and the space that makes it one. */
const ITEM_START = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]/;

/** A line that ends a sentence: a stop, then only closing marks. */
const SENTENCE_END = /[.!?][)\]*_"'`]*[ \t]*$/;

/**
 * Where a note's text starts: after its indentation and a list marker, if it
 * has one. Every part is optional, so it matches at the start of any line,
 * anchored or not.
 */
const NOTE_START = /^[ \t]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)?/;

/**
 * Whether an open box carries a note that closes it: a line under the box,
 * within its item, that starts with a disposition marker and starts a note -
 * a bullet, "- **Delegated to** 012", a paragraph after a blank line, or a
 * line after one that ends a sentence, "... did not." over "**Rejected** by
 * ...", which is how notes are written where they are written most. A line
 * that continues a sentence is not one: "- [ ] Explain why the" over
 * "**Rejected** designs failed" is the box's own sentence wrapping, and an
 * open task, as a marker in the middle of the box's line is a word in it. The note belongs to the box above
 * it, so the search stops at the first nested box: a child's note does not
 * close its parent.
 *
 * Where the note starts is read from the lines as written, and the marker from
 * the masked line, so a marker in code or a comment, or one after a code span,
 * closes nothing.
 */
function dispositioned(scanned: Scan, line: number, end: number, markers: readonly string[]): boolean {
  const boxes = new Set(scanned.tasks.map((t) => t.line));
  for (let i = line + 1; i < end; i += 1) {
    if (boxes.has(i)) return false;
    const written = scanned.lines[i] as string;
    const above = scanned.lines[i - 1]!;
    const startsNote = ITEM_START.test(written) || above.trim() === '' || SENTENCE_END.test(above);
    if (!startsNote) continue;
    const start = (NOTE_START.exec(written) as RegExpExecArray)[0].length;
    const text = scanned.masked[i] as string;
    if (markers.some((marker) => text.startsWith(marker, start))) return true;
  }
  return false;
}

/** A path inside a directory that may be the root itself. */
function within(directory: string, name: string): string {
  return directory === '' ? name : `${directory}/${name}`;
}

/**
 * Whether a path is a brief: a file directly in the live or archive directory
 * whose name the configuration takes for a brief. Edits to briefs are the
 * ceremony, not the round, and are left out of the scope and tree checks.
 * Nothing else in those directories is: a README beside the briefs is work.
 */
function isBriefPath(path: string, config: Config): boolean {
  const directory = dirOf(path);
  if (directory !== normalisePath(config.briefs) && directory !== normalisePath(config.archive)) return false;
  const name = path.slice(path.lastIndexOf('/') + 1);
  const accept = parseGlob(config.files);
  const excluded = config.exclude.some((e) => {
    const parsed = parseGlob(e);
    return parsed.ok && matchGlob(parsed.glob, name);
  });
  return accept.ok && matchGlob(accept.glob, name) && !excluded;
}

/** Task items that must be closed before a brief can be archived. */
export function openTasks(brief: Brief, corpus: Corpus): Brief['tasks'] {
  const { tasks: scope, dispositions } = corpus.config.archiving;
  // A box is never on a heading's line or past the last one, so neither bound is ever met.
  const inScope =
    scope === 'all'
      ? brief.tasks
      : brief.tasks.filter((task) =>
          brief.sections.some(
            (s) => task.line > s.heading.line && task.line < s.end && scope.some((name) => labelMatches(s.heading.text, name)),
          ),
        );
  return inScope.filter((task) => !task.checked && !dispositioned(brief.scan, task.line, task.end, dispositions));
}

function diffstat(changes: readonly FileChange[]): string {
  const insertions = changes.reduce((sum, c) => sum + (c.insertions ?? 0), 0);
  const deletions = changes.reduce((sum, c) => sum + (c.deletions ?? 0), 0);
  const files = changes.length === 1 ? '1 file changed' : `${changes.length} files changed`;
  return `${files}, +${insertions} \u2212${deletions}`;
}

/**
 * The banner's lines, markers included. A template line whose placeholders
 * are not all filled is left out, so a round with no pull request has no
 * pull-request sentence rather than a sentence with a hole in it. A template
 * with nothing left writes no banner at all, markers included.
 */
export function renderBanner(template: readonly string[], values: Readonly<Record<string, string>>): string[] {
  const kept = template
    .filter((line) => templateHoles(line).every((hole) => (values[hole] ?? '') !== ''))
    .map((line) => fillTemplate(line, values));
  if (kept.length === 0) return [];
  return [BANNER_OPEN, ...kept.map((line) => (line === '' ? '>' : `> ${line}`)), BANNER_CLOSE];
}

/**
 * Removes a banner block and the blank line written after it. The exact
 * reverse of {@link withBanner}, so reopening a brief leaves its blank lines
 * as they were.
 */
function withoutBanner(lines: readonly string[], banner: Brief['banner']): string[] {
  if (banner === null) return [...lines];
  const after = lines[banner.end]?.trim() === '' ? banner.end + 1 : banner.end;
  return [...lines.slice(0, banner.start), ...lines.slice(after)];
}

/**
 * Inserts a banner under the front matter, after the blank line that usually
 * follows it, and writes one blank line after the banner. A front matter never
 * closed has no line to go under: its `close` is -1, which is the top, as for
 * a brief with none.
 */
function withBanner(lines: readonly string[], banner: readonly string[]): string[] {
  const frontMatter = readFrontMatter(lines);
  let at = frontMatter === null ? 0 : frontMatter.close + 1;
  if (at > 0 && lines[at]?.trim() === '') at += 1;
  return [...lines.slice(0, at), ...banner, '', ...lines.slice(at)];
}

/**
 * Sets the integrity field to the hash of everything else. The field is put in
 * place before hashing, so the lines hashed are exactly the lines a later
 * check sees once it takes the field back out. The hash is taken without the
 * field's line, so the word that holds its place is never read.
 */
function withIntegrity(lines: readonly string[]): string[] {
  const placed = setEntry(lines, readFrontMatter(lines), INTEGRITY_FIELD, 'pending');
  const hash = integrityOf(joinLines(placed, '\n'));
  return setEntry(placed, readFrontMatter(placed), INTEGRITY_FIELD, hash);
}

/**
 * Whether a plan can write into the brief's front matter: it has none, or one
 * closed and written in YAML. One never closed, or TOML, cannot be written
 * into. The front-matter rule reports both, and a plan that `edits` the front
 * matter and is not refused by it already - the rule lowered, or a reopening,
 * which lint does not gate - is refused here. It leaves the front matter as
 * written rather than half edited.
 *
 * The front matter judged is the brief's own, or for a brief read as having
 * none, whatever block the `lines` about to be edited open with. They open
 * with one where a banner stood at the very top of the file: it hid the block
 * under it from every reader, and with the banner taken out that block is
 * what an edit would go into.
 */
function writable(brief: Brief, lines: readonly string[], edits: boolean, blocking: Finding[]): boolean {
  const frontMatter = brief.frontMatter ?? readFrontMatter(lines);
  if (frontMatter === null || editable(frontMatter)) return true;
  if (edits && !blocking.some((f) => f.rule === 'front-matter')) {
    const open = frontMatter.close === -1;
    blocking.push(
      problem(
        brief,
        'front-matter',
        'error',
        1,
        open ? 'the front matter is never closed, so it cannot be written into' : 'the front matter is TOML, which spec-brief does not write',
        open ? 'close the front matter with a "---" line' : 'write the front matter as YAML between "---" lines',
      ),
    );
  }
  return false;
}

interface Place {
  readonly file: string;
  readonly line: number;
}

interface Inbound {
  readonly ops: FileOp[];
  readonly rewritten: string[];
  readonly frozen: Place[];
  /** Links live briefs hold to it, left as they are because rewriting is off. */
  readonly stale: Place[];
}

/**
 * Links other briefs hold to a file that is moving: rewritten in live briefs,
 * reported in frozen ones. `archiving.rewriteLinks` governs these as it does
 * the moving brief's own links, so with it off a live brief is not written,
 * and the links it is left holding are reported instead.
 */
function inbound(corpus: Corpus, moving: Brief, to: string): Inbound {
  const result: Inbound = { ops: [], rewritten: [], frozen: [], stale: [] };
  for (const other of corpus.briefs) {
    if (other === moving) continue;
    const directory = dirOf(other.file);
    const lines = linesLinkingTo(other.scan, directory, moving.file);
    if (lines.length === 0) continue;
    if (other.phase === 'archived' || !corpus.config.archiving.rewriteLinks) {
      const left = other.phase === 'archived' ? result.frozen : result.stale;
      for (const line of lines) left.push({ file: other.file, line: line + 1 });
      continue;
    }
    const rewritten = rewriteLinks(other.scan, directory, directory, (p) => (p === moving.file ? to : p));
    result.ops.push({ kind: 'write', path: other.file, content: encodeLike(other.source, rewritten.lines), before: other.source });
    result.rewritten.push(other.file);
  }
  return result;
}

/** Five items, and a count of the rest. */
function listed(items: readonly string[]): string {
  return items.slice(0, 5).join(', ') + (items.length > 5 ? `, and ${items.length - 5} more` : '');
}

/**
 * Links live briefs will hold to nothing once the brief moves, when rewriting
 * is off: the move is what breaks them, so the move says where they are.
 */
function staleLinks(corpus: Corpus, brief: Brief, stale: readonly Place[], strict: boolean, blocking: Finding[], warnings: Finding[]): void {
  const severity = configuredSeverity(corpus, 'stale-link');
  if (severity === null || stale.length === 0) return;
  const finding = problem(
    brief,
    'stale-link',
    severity,
    1,
    `links on ${stale.length} line(s) of other live briefs will stop resolving when it moves: ${listed(stale.map((s) => `${s.file}:${s.line}`))}`,
    'turn "archiving.rewriteLinks" on to have them rewritten, or fix them by hand',
  );
  place(finding, strict, blocking, warnings);
}

function donePlan(action: Plan['action'], brief: Brief): Plan {
  return {
    action,
    brief,
    from: brief.file,
    to: brief.file,
    done: true,
    ops: [],
    blocking: [],
    warnings: [],
    linksRewritten: 0,
    inboundRewritten: [],
    inboundFrozen: [],
    banner: [],
    changes: [],
  };
}

/**
 * Each claim the brief raises whose label does not say the work is done
 * (ADR-0012). A claim that is not there, or not a claim, is the `raises`
 * rule's finding, which refuses the archival as any error does; the evidence
 * of a claim that is there is spec-guard's `claims` to check, in CI.
 */
function unraisedClaims(brief: Brief, config: Config, documents: ReadonlyMap<string, string | null> | undefined): Finding[] {
  if (documents === undefined) return [];
  const meanings = config.claims.labels;
  const labels = Object.keys(meanings);
  const done = labels.filter((label) => meanings[label] === 'done');
  const out: Finding[] = [];
  for (const written of brief.raises) {
    const named = lookUp(written, documents);
    if (named === null || named.kind !== 'read') continue;
    const label = claimLabel(named.text, named.reference.name, labels);
    if (label === null || meanings[label] === 'done') continue;
    const hint =
      done.length === 0
        ? 'no label in "claims.labels" says "done": add the one a finished claim is written with'
        : `raise it to ${done.map((word) => `"${word}"`).join(' or ')} once its evidence is in, or drop it from raises if this round does not raise it`;
    out.push(problem(brief, 'claim-not-raised', 'error', lineOf(brief, 'raises'), `raises "${written}", which is still "${label}"`, hint));
  }
  return out;
}

export function planArchive(corpus: Corpus, brief: Brief, request: ArchiveRequest): Plan {
  if (brief.phase === 'archived') return donePlan('archive', brief);
  const { config } = corpus;
  const archiveDir = normalisePath(config.archive);
  const to = within(archiveDir, brief.name);
  const blocking: Finding[] = [];
  const warnings: Finding[] = [];

  // Under --strict a warning is an error, here as in lint.
  const refuses = (finding: Finding): boolean =>
    finding.file === brief.file && (finding.severity === 'error' || (request.strict === true && finding.severity === 'warning'));
  blocking.push(...(request.findings?.filter(refuses) ?? []));
  // Only a status field can say "draft" or "deferred", so there is one to point at.
  const field = config.status.field as string;
  if (brief.status === 'draft') {
    blocking.push(
      problem(brief, 'archive-draft', 'error', lineOf(brief, field), 'is a draft, and a draft has not been executed', `set "${field}: ${config.status.active}" once the round runs`),
    );
  }
  if (brief.status === 'deferred') {
    blocking.push(
      problem(
        brief,
        'archive-deferred',
        'error',
        lineOf(brief, field),
        'is deferred, and deferred work has not been executed',
        `set "${field}: ${config.status.active}" when its trigger fires and the round runs`,
      ),
    );
  }
  for (const task of openTasks(brief, corpus)) {
    blocking.push(
      problem(
        brief,
        'open-task',
        'error',
        task.line + 1,
        `"${task.text === '' ? '(empty)' : task.text}" is neither ticked nor dispositioned`,
        `tick it, or say why under it, as a bullet or as a paragraph after a blank line, starting ${config.archiving.dispositions.map((d) => `"${d}"`).join(', ')}`,
      ),
    );
  }
  for (const dependency of brief.dependsOn) {
    const target = resolveDependency(corpus, dependency);
    if (target !== undefined && target !== brief && target.phase === 'live') {
      blocking.push(
        problem(brief, 'dependency-open', 'error', lineOf(brief, 'dependsOn'), `depends on ${target.id ?? target.name}, which is not archived yet`, `archive ${target.id ?? target.name} first, or drop the dependency if it was never real`),
      );
    }
  }
  blocking.push(...unraisedClaims(brief, config, request.documents));
  const bookkeeping = (path: string): boolean => isBriefPath(path, config);
  if (request.dirty !== undefined && request.allowDirty !== true) {
    const outside = request.dirty.filter((path) => !bookkeeping(path));
    if (outside.length > 0) {
      blocking.push(
        problem(brief, 'dirty-tree', 'error', 1, `the working tree has uncommitted changes outside the briefs: ${listed(outside)}`, 'commit them so the recorded commit holds the round, or pass --allow-dirty'),
      );
    }
  }

  const work = (request.changes ?? []).filter((change) => !bookkeeping(change.path));
  const protectedGlobs = globs(brief.protectedFiles);
  const affectedGlobs = globs(brief.affectedFiles);
  // Each protected file changed is its own defect - reverted, or ruled on,
  // one file at a time - so each is a finding that names its path.
  for (const change of work) {
    if (protectedGlobs.some((g) => matchGlob(g, change.path))) blocking.push(protectedFinding(brief, change.path));
  }
  const changedSeverity = configuredSeverity(corpus, 'scope-changed');
  const scopeChanged = changedSeverity === null ? [] : scopeChangedFindings(corpus, brief, request, work, changedSeverity);
  // A file the brief protected when the round started, and no longer does, is
  // reported once, with the protection the round dropped. A widened scope's
  // files are inside affectedFiles, or there is none to be outside of.
  const unguarded = new Set(scopeChanged.flatMap((f) => f.paths!));
  // A protected file is reported once, as protected, and not again as out of scope.
  const unprotected = work.filter((c) => !protectedGlobs.some((g) => matchGlob(g, c.path)) && !unguarded.has(c.path));
  const outside = affectedGlobs.length === 0 ? [] : unprotected.filter((c) => !affectedGlobs.some((g) => matchGlob(g, c.path)));
  if (outside.length > 0) {
    const finding = outOfScopeFinding(brief, outside.map((c) => c.path), request.strict === true);
    (request.strict === true ? blocking : warnings).push(finding);
  }
  for (const finding of scopeChanged) place(finding, request.strict === true, blocking, warnings);
  const otherSeverity = configuredSeverity(corpus, 'other-scope-changed');
  if (otherSeverity !== null) for (const finding of otherScopeFindings(corpus, brief, request, otherSeverity)) place(finding, request.strict === true, blocking, warnings);
  const scopeSeverity = configuredSeverity(corpus, 'scope-unmeasured');
  const unmeasured = scopeSeverity === null ? null : unmeasuredScope(brief, request, scopeSeverity);
  if (unmeasured !== null) place(unmeasured, request.strict === true, blocking, warnings);
  if (corpus.briefs.some((b) => b.file === to)) {
    blocking.push(problem(brief, 'archive-exists', 'error', 1, `${to} already exists`, 'an archived brief is never overwritten'));
  }

  let lines: string[] = [...brief.lines];
  let linksRewritten = 0;
  if (config.archiving.rewriteLinks) {
    const rewritten = rewriteLinks(brief.scan, dirOf(brief.file), archiveDir, (p) => (p === brief.file ? to : p));
    lines = rewritten.lines;
    linksRewritten = rewritten.count;
  }
  lines = withoutBanner(lines, brief.banner);

  const pr = request.pr;
  const values: Record<string, string> = {
    date: request.date,
    summary: request.summary?.trim() ?? '',
    pr: pr === undefined ? '' : pr.url === null ? `#${pr.number}` : `[#${pr.number}](${pr.url})`,
    commit: request.commit?.sha.slice(0, 7) ?? '',
    diffstat: request.commit === undefined || request.changes === undefined ? '' : diffstat(request.changes),
    links:
      linksRewritten === 0
        ? ''
        : `Relative links were rewritten to resolve from \`${archiveDir}/\` (${linksRewritten}); no other word changed.`,
    id: brief.id ?? '',
    title: brief.title ?? '',
    author: request.commit?.author ?? '',
  };
  const banner = renderBanner(config.archiving.banner, values);
  if (banner.length > 0) lines = withBanner(lines, banner);
  const writes = writable(brief, lines, config.status.field !== null || config.archiving.freeze, blocking);
  if (writes && config.status.field !== null) {
    lines = setEntry(lines, readFrontMatter(lines), config.status.field, renderScalar(config.status.archived));
  }
  lines = removeEntry(lines, readFrontMatter(lines), INTEGRITY_FIELD);
  if (writes && config.archiving.freeze) lines = withIntegrity(lines);

  const incoming = inbound(corpus, brief, to);
  staleLinks(corpus, brief, incoming.stale, request.strict === true, blocking, warnings);
  return {
    action: 'archive',
    brief,
    from: brief.file,
    to,
    done: false,
    ops: [
      { kind: 'write', path: to, content: encodeLike(brief.source, lines), before: null },
      ...incoming.ops,
      { kind: 'remove', path: brief.file, before: brief.source },
    ],
    blocking,
    warnings,
    linksRewritten,
    inboundRewritten: incoming.rewritten,
    inboundFrozen: incoming.frozen,
    banner,
    changes: request.changes ?? [],
  };
}

/** A plugin's answer to a refusal it may lift: which rule, for which path, and why. */
export interface Waiver {
  readonly rule: string;
  readonly path: string;
  readonly reason: string;
}

/**
 * The refusals and warnings a plugin may lift. A tool that verifies a ruling
 * can say a protected file was allowed to change, that a file outside the
 * scope was, or that the brief's scope was changed by a person's decision;
 * whether a round is done is spec-brief's to say.
 */
export const WAIVABLE: readonly string[] = ['protected-file', 'out-of-scope', 'scope-changed'];

/** Whether a waiver names a finding: by its path, or for out-of-scope by one of its paths. */
function waives(waiver: Waiver, finding: Finding): boolean {
  if (finding.rule !== waiver.rule) return false;
  // A scope change is waived by the pattern, as a whole: the files it let
  // through are what the pattern let through, and not each a change of scope.
  if (finding.rule === 'scope-changed') return finding.path === waiver.path;
  return finding.path === waiver.path || finding.paths?.includes(waiver.path) === true;
}

/**
 * The plan with the findings plugins waived turned into notes. A waiver
 * matches a refusal by rule and path, or a scope-changed warning by its
 * pattern: a protected-file or scope-changed finding is replaced by the note,
 * and an out-of-scope refusal loses the path and goes when none is left. An
 * out-of-scope warning is left as it is: what a plugin lifts is what stops an
 * archival, and a scope change, which a person must see either way. A waiver
 * that matches nothing changes nothing, and one for any other rule is ignored
 * with a warning, which refuses under --strict as any warning does.
 */
export function applyWaivers(plan: Plan, waivers: readonly { readonly plugin: string; readonly waiver: Waiver }[], strict = false): Plan {
  const { brief } = plan;
  const blocking = [...plan.blocking];
  const warnings = [...plan.warnings];
  for (const { plugin, waiver } of waivers) {
    if (!WAIVABLE.includes(waiver.rule)) {
      const ignored = problem(
        brief,
        'waiver-ignored',
        'warning',
        1,
        `${plugin} asked to waive ${waiver.rule} for ${waiver.path}; a plugin may waive only ${inWords(WAIVABLE)}`,
        `report it to the plugin's authors: ${waiver.rule} is spec-brief's to decide`,
      );
      place(ignored, strict, blocking, warnings);
      continue;
    }
    const refused = blocking.findIndex((f) => waives(waiver, f));
    const list = refused >= 0 ? blocking : warnings;
    const at = refused >= 0 ? refused : warnings.findIndex((f) => f.rule === 'scope-changed' && waives(waiver, f));
    if (at < 0) continue;
    const found = list[at] as Finding;
    const rest = found.rule === 'out-of-scope' ? found.paths!.filter((p) => p !== waiver.path) : [];
    list.splice(at, 1, ...(rest.length > 0 ? [outOfScopeFinding(brief, rest, true)] : []));
    warnings.push({
      ...problem(brief, 'waived', 'note', found.line, `${plugin} waives ${waiver.rule} for ${waiver.path}: ${waiver.reason}`, 'review the waiver with the round; it stands where the refusal was'),
      path: waiver.path,
    });
  }
  return { ...plan, blocking, warnings };
}

export interface UnarchiveRequest {
  /** Warnings refuse the reopening, as they fail lint. */
  readonly strict?: boolean | undefined;
}

/**
 * Reopens an archived brief: the banner and the freeze come off, the status
 * goes back to the live word, and the links are rewritten for the directory
 * it returns to. What the round wrote stays in history, where it belongs.
 */
export function planUnarchive(corpus: Corpus, brief: Brief, request: UnarchiveRequest = {}): Plan {
  if (brief.phase === 'live') return donePlan('unarchive', brief);
  const { config } = corpus;
  const briefsDir = normalisePath(config.briefs);
  const to = within(briefsDir, brief.name);
  const blocking: Finding[] = [];
  const warnings: Finding[] = [];
  if (corpus.briefs.some((b) => b.file === to)) {
    blocking.push(problem(brief, 'unarchive-exists', 'error', 1, `${to} already exists`, 'rename one of them first'));
  }

  let lines: string[] = [...brief.lines];
  let linksRewritten = 0;
  if (config.archiving.rewriteLinks) {
    const rewritten = rewriteLinks(brief.scan, dirOf(brief.file), briefsDir, (p) => (p === brief.file ? to : p));
    lines = rewritten.lines;
    linksRewritten = rewritten.count;
  }
  lines = withoutBanner(lines, brief.banner);
  lines = removeEntry(lines, readFrontMatter(lines), INTEGRITY_FIELD);
  const field = config.status.field;
  if (writable(brief, lines, field !== null, blocking) && field !== null) {
    lines = setEntry(lines, readFrontMatter(lines), field, renderScalar(config.status.active));
  }
  // Archival gives a brief with no front matter a block to hold its hash.
  // A block this reopening emptied goes too, and the brief is the one that
  // was archived. One that was empty before it was archived reads the same
  // once the hash is in it, and goes with it; one empty in the archive stays.
  // No edit above reaches the opening line, so a brief that had a block has
  // one still, and only a YAML block has lost a line.
  const had = brief.frontMatter;
  const emptied = had !== null && had.close > 1 && (readFrontMatter(lines) as FrontMatter).close === 1;
  if (emptied) lines = lines.slice(2);

  const incoming = inbound(corpus, brief, to);
  staleLinks(corpus, brief, incoming.stale, request.strict === true, blocking, warnings);
  return {
    action: 'unarchive',
    brief,
    from: brief.file,
    to,
    done: false,
    ops: [
      { kind: 'write', path: to, content: encodeLike(brief.source, lines), before: null },
      ...incoming.ops,
      { kind: 'remove', path: brief.file, before: brief.source },
    ],
    blocking,
    warnings,
    linksRewritten,
    inboundRewritten: incoming.rewritten,
    inboundFrozen: incoming.frozen,
    banner: [],
    changes: [],
  };
}
