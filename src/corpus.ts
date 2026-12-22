/**
 * Every brief of a repository at once, and the dependency graph between them.
 */

import { parseBrief, type Brief } from './brief.js';
import type { Config } from './config.js';
import { normalisePath } from './links.js';
import type { Phase } from './types.js';

export interface SourceFile {
  readonly path: string;
  readonly text: string;
  readonly phase: Phase;
}

export interface Corpus {
  readonly config: Config;
  /** Sorted by path. */
  readonly briefs: readonly Brief[];
  readonly live: readonly Brief[];
  readonly archived: readonly Brief[];
}

export function buildCorpus(files: readonly SourceFile[], config: Config): Corpus {
  // Paths are unique, so no two compare equal.
  const briefs = [...files]
    .sort((a, b) => (a.path < b.path ? -1 : 1))
    .map((file) => parseBrief(file.path, file.text, config, file.phase));
  return {
    config,
    briefs,
    live: briefs.filter((b) => b.phase === 'live'),
    archived: briefs.filter((b) => b.phase === 'archived'),
  };
}

/**
 * The form in which ids are compared. Numeric ids compare by value, so a
 * dependency written `34` - which YAML would read as a number anyway - names
 * brief `034`. The value is the digits without their leading zeros, `0`
 * where all are zeros, as spec-harness keys them: read as a `Number`, two
 * ids of 16 digits or more could share a key, and a long one read as
 * `Infinity`, the key of every other.
 */
export function idKey(id: string): string {
  return /^\d+$/.test(id) ? id.replace(/^0+/, '') || '0' : id;
}

/** Briefs an id, a file name or a path names. More than one is an ambiguity the caller reports. */
export function findBriefs(corpus: Corpus, reference: string): Brief[] {
  const key = idKey(reference.trim());
  // The null test is for the types: a missing id is no key, and equals none.
  const byId = corpus.briefs.filter((b) => b.id !== null && idKey(b.id) === key);
  if (byId.length > 0) return byId;
  try {
    const path = normalisePath(reference);
    return corpus.briefs.filter((b) => b.file === path || b.name === path);
  } catch {
    // A path that leaves the repository names no brief in it.
    return [];
  }
}

/** The brief a dependency names, preferring a live one when an id is ambiguous. */
export function resolveDependency(corpus: Corpus, id: string): Brief | undefined {
  const found = findBriefs(corpus, id);
  return found.find((b) => b.phase === 'live') ?? found[0];
}

/** Briefs grouped by id, for the ids more than one file claims. */
export function duplicateIds(corpus: Corpus): Map<string, Brief[]> {
  const groups = new Map<string, Brief[]>();
  for (const brief of corpus.briefs) {
    if (brief.id === null) continue;
    const key = idKey(brief.id);
    groups.set(key, [...(groups.get(key) ?? []), brief]);
  }
  return new Map([...groups].filter(([, members]) => members.length > 1));
}

/** Another holder of an id that one id is cut from, or cut to, where a branch's id can end. */
export interface IdPrefix<T> {
  readonly other: T;
  /** Whether the other's id is the cut: `rotate` beside this `rotate-tokens`. */
  readonly otherIsCut: boolean;
  /** The character the longer id is cut before: `-` in `rotate-tokens`, `.` in `rotate.v2`. */
  readonly before: string;
}

/** Adds a value to the list a key holds, in place: copied, a list of n would cost n² to fill. */
function append<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list === undefined) map.set(key, [value]);
  else list.push(value);
}

/** A node of the trie the ids are read through: the next node by the word up to the next hyphen, and what holds the id that ends here. */
interface IdNode<T> {
  readonly next: Map<string, IdNode<T>>;
  readonly ends: T[];
}

/**
 * The run spec-harness reads a branch's id from: a letter or a digit, then
 * letters, digits and hyphens (spec-harness branch.ts, `idsAt`). Whatever
 * character ends it, `_`, `.`, `/` or any other, ends the id.
 */
const BRANCH_RUN = /^[A-Za-z0-9][A-Za-z0-9-]*/;

/**
 * The holders of ids that are one another cut where a branch's id can end,
 * `rotate` and `rotate-tokens`, or `rotate` and `rotate.v2`, each with every
 * other it pairs with, whichever is the shorter. spec-harness reads from a
 * branch named for the longer, `brief/rotate-tokens`, the run of letters,
 * digits and hyphens its name opens with, and offers that run cut before
 * each of its hyphens and the run whole: the shorter is one of them, and
 * spec-harness refuses a branch that names two briefs, or takes the shorter
 * where the longer is no id it reads
 * (docs/records/2026-12-13-a-brief-id-can-be-a-slug.md). The ids compare as
 * `idKey` and spec-harness compare them: `12-x` cut is `012`.
 *
 * Each character of each id is read a bounded number of times: the ids are
 * walked through a trie of the words between their hyphens, where taking
 * each cut out of each id would read an id once for every hyphen in it.
 */
export function idPrefixes<T extends { readonly id: string | null }>(holders: readonly T[]): Map<T, IdPrefix<T>[]> {
  const node = (): IdNode<T> => ({ next: new Map(), ends: [] });
  const root = node();
  const byKey = new Map<string, T[]>();
  for (const holder of holders) {
    if (holder.id === null) continue;
    let at = root;
    for (const word of holder.id.split('-')) {
      const next = at.next.get(word) ?? node();
      at.next.set(word, next);
      at = next;
    }
    at.ends.push(holder);
    append(byKey, idKey(holder.id), holder);
  }
  const found = new Map<T, IdPrefix<T>[]>();
  const pair = (cut: T, whole: T, before: number): void => {
    const character = String.fromCodePoint(before);
    append(found, cut, { other: whole, otherIsCut: false, before: character });
    append(found, whole, { other: cut, otherIsCut: true, before: character });
  };
  for (const whole of holders) {
    if (whole.id === null) continue;
    const run = BRANCH_RUN.exec(whole.id)?.[0];
    // An id that opens with no letter or digit is read from no branch.
    if (run === undefined) continue;
    const words = run.split('-');
    let at = root;
    let end = 0;
    // A cut ends before each hyphen of the run and where the run ends. The
    // run's last word is cut from a word of the whole, so its path can end
    // before it, and then no longer cut is there either.
    for (const word of words) {
      const next = at.next.get(word);
      if (next === undefined) break;
      at = next;
      end += word.length;
      // Nothing after the run: it is the whole id, which duplicate-id answers for.
      const before = whole.id.codePointAt(end);
      if (before !== undefined) for (const cut of at.ends) pair(cut, whole, before);
      end += 1;
    }
    // The first word is compared by value too, as `idKey` compares a
    // number; spelt alike, the two were paired above.
    const first = words[0]!;
    const after = whole.id.codePointAt(first.length);
    if (after !== undefined) for (const cut of byKey.get(idKey(first)) ?? []) if (cut.id !== first) pair(cut, whole, after);
  }
  return found;
}

/** The live dependencies of a brief that are not archived yet. */
export function pendingDependencies(corpus: Corpus, brief: Brief): string[] {
  return brief.dependsOn.filter((dependency) => {
    const target = resolveDependency(corpus, dependency);
    return target !== undefined && target.phase === 'live';
  });
}

/**
 * A live brief whose every dependency is archived can be executed now, unless
 * it is still being written or is deferred until its trigger.
 */
export function isReady(corpus: Corpus, brief: Brief): boolean {
  if (brief.phase !== 'live' || brief.status === 'draft' || brief.status === 'deferred') return false;
  return brief.dependsOn.every((dependency) => resolveDependency(corpus, dependency)?.phase === 'archived');
}

function label(brief: Brief): string {
  return brief.id ?? brief.name;
}

/** Briefs by id, numbers by value; by path where two ids agree. */
export function byId(a: Brief, b: Brief): number {
  const x = label(a);
  const y = label(b);
  const numeric = /^\d+$/.test(x) && /^\d+$/.test(y);
  if (numeric && Number(x) !== Number(y)) return Number(x) - Number(y);
  if (x < y) return -1;
  if (x > y) return 1;
  return a.file < b.file ? -1 : a.file > b.file ? 1 : 0;
}

/** The live briefs a brief depends on, by id. Archived ones are done, and unknown ones are the dependency rule's. */
export function liveDependencies(corpus: Corpus, brief: Brief): Brief[] {
  const targets = brief.dependsOn
    .map((d) => resolveDependency(corpus, d))
    .filter((t): t is Brief => t !== undefined && t !== brief && t.phase === 'live');
  return [...new Set(targets)].sort(byId);
}

/** A live brief that cannot start before deferred work, and the dependency it waits through. */
export interface Waiting {
  readonly brief: Brief;
  /** The deferred brief it depends on, or the brief through which it waits on one; the first by id. */
  readonly waitsOn: Brief;
}

/**
 * Live briefs that wait on deferred work: each depends on a deferred brief,
 * or on a brief that waits on one. Neither can start before an event nobody
 * has scheduled, so neither runs in a wave (ADR-0011): `schedule` places them
 * nowhere and `matrix` compares them with nothing. By id.
 */
export function waitingOnDeferred(corpus: Corpus): Waiting[] {
  const candidates = corpus.live.filter((b) => b.status !== 'deferred');
  const dependencies = new Map(candidates.map((b) => [b, liveDependencies(corpus, b)]));
  const held = new Set<Brief>();
  const holds = (d: Brief): boolean => d.status === 'deferred' || held.has(d);
  // Each pass holds another brief or is the last, so there is at most one pass more than there are briefs.
  for (let grew = true; grew; ) {
    grew = false;
    for (const brief of candidates) {
      if (held.has(brief) || !(dependencies.get(brief) as Brief[]).some(holds)) continue;
      held.add(brief);
      grew = true;
    }
  }
  return [...held].sort(byId).map((brief) => ({ brief, waitsOn: (dependencies.get(brief) as Brief[]).find(holds) as Brief }));
}

/**
 * Dependency cycles among live briefs, each as the ids along it with the first
 * repeated at the end. Found with Tarjan's algorithm; each strongly connected
 * component is reported once, starting from its first brief by path.
 */
export function dependencyCycles(corpus: Corpus): Brief[][] {
  const nodes = corpus.live;
  const edges = new Map<Brief, Brief[]>();
  for (const brief of nodes) {
    // A brief that depends on itself is the dependency rule's finding; left
    // in, the edge would be the shortest way round any cycle it is part of.
    const targets = brief.dependsOn
      .map((d) => resolveDependency(corpus, d))
      .filter((t): t is Brief => t !== undefined && t !== brief && t.phase === 'live');
    edges.set(brief, targets);
  }

  const index = new Map<Brief, number>();
  const low = new Map<Brief, number>();
  // A component is popped down to the brief it started from, so nothing under that brief is ever read.
  const stack: Brief[] = [];
  const onStack = new Set<Brief>();
  const components: Brief[][] = [];
  let counter = 0;

  // Recursion depth is bounded by the number of live briefs.
  const connect = (v: Brief): void => {
    index.set(v, counter);
    low.set(v, counter);
    counter += 1;
    stack.push(v);
    onStack.add(v);
    for (const w of edges.get(v) as Brief[]) {
      if (!index.has(w)) {
        connect(w);
        low.set(v, Math.min(low.get(v) as number, low.get(w) as number));
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v) as number, index.get(w) as number));
      }
    }
    if (low.get(v) === index.get(v)) {
      // The component is the brief and everything pushed after it, taken at
      // once: a loop that pops to the brief runs on past an empty stack where
      // the brief was never pushed.
      const component = stack.splice(stack.lastIndexOf(v));
      for (const w of component) onStack.delete(w);
      if (component.length > 1) components.push(component);
    }
  };
  // Visited again, a brief would be a component of one, which is no cycle: the test saves the visit.
  for (const brief of nodes) if (!index.has(brief)) connect(brief);

  return components.map((component) => {
    // Two briefs of a component are two files, so no two compare equal.
    const start = [...component].sort((a, b) => (a.file < b.file ? -1 : 1))[0]!;
    return cyclePath(start, edges);
  });
}

/**
 * A cycle as a finding's subject: the briefs on it, each once, in order. `lint`
 * and `schedule` word a cycle differently and report it as one problem.
 */
export function cycleSubject(cycle: readonly Brief[]): string {
  return [...new Set(cycle.map((b) => b.id ?? b.name))].sort().join(', ');
}

/**
 * The shortest path from a brief in a cycle back to itself, found
 * breadth-first. Every brief on a way back is in the start's component, and
 * no brief the search reaches outside the component leads back into it, so
 * the search need not be told which briefs those are: the others are visited
 * and lead nowhere.
 */
function cyclePath(start: Brief, edges: ReadonlyMap<Brief, Brief[]>): Brief[] {
  // Each brief is queued with the way to it, so the way back is read, never
  // walked: a walk back through a record of where each brief came from runs
  // on without end where the record is missing one.
  const queue: Brief[][] = [[start]];
  const reached = new Set<Brief>();
  // Ends by construction: a component of two or more always leads back to its
  // start, and each brief is queued once, so the queue holds the way back
  // before it runs out.
  for (let head = 0; ; head += 1) {
    const path = queue[head]!;
    for (const next of edges.get(path[path.length - 1]!)!) {
      if (next === start) return [...path, start];
      // mutation-equivalent next-line ConditionalExpression `reached.has(next)` -> `false`: a brief queued twice is a longer search for the same shortest way back
      if (reached.has(next)) continue;
      // mutation-equivalent next-line CallExpression `reached.add(next);` -> `;`: a brief queued twice is a longer search for the same shortest way back
      reached.add(next);
      queue.push([...path, next]);
    }
  }
}
