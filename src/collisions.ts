/**
 * The collision matrix: which briefs scheduled to run side by side declare
 * scopes that can name the same file.
 *
 * Scopes are compared as globs, not as strings. `src/auth/**` and
 * `src/**\/session.ts` share no prefix a string comparison would see and both
 * cover `src/auth/session.ts`; the witness search finds that, and names the
 * file. What a brief protects it will not write, so a file either brief of a
 * pair protects is no collision. A brief that declares no scope cannot be
 * proven apart from anything, so it is reported as unscoped rather than
 * silently counted as safe, and a pair the search could not decide is reported
 * as undecided rather than as either.
 *
 * Two briefs that collide are one defect however many of their patterns
 * meet: they are fixed together, by a wave, a dependency or a narrower scope.
 * So a pair is one collision, carrying every pair of patterns that meets.
 */

import type { Brief } from './brief.js';
import { lineOfField } from './brief.js';
import { type Corpus, waitingOnDeferred, type Waiting } from './corpus.js';
import { globBases, parseGlob, readingIn, WITNESS_BUDGET } from './glob.js';
import { configuredSeverity } from './lint.js';
import { meet, type Overlap, reaches, type Reading, type Scope, type ScopePattern, scopeOf, witnessText } from './scope.js';
import { inWords } from './text.js';
import type { Finding, Severity } from './types.js';

export type { Overlap } from './scope.js';

export interface Collision {
  readonly a: Brief;
  readonly b: Brief;
  /** Every pair of patterns that meets, `a`'s first; never empty. */
  readonly overlaps: readonly Overlap[];
}

/**
 * Two briefs whose patterns name no file as written, and name one where case
 * is ignored: `src/Loans.js` and `src/loans.js`, which Windows and macOS
 * hold as one file, so a checkout there cannot hold both once both rounds land.
 */
export interface CaseCollision {
  readonly a: Brief;
  readonly b: Brief;
  /** Each pair of patterns, as written, `a`'s first, and the file they name in lower case; never empty. */
  readonly overlaps: readonly Overlap[];
}

/** Two briefs no pair of whose patterns is known to meet, and some pair the search could not decide. */
export interface UndecidedPair {
  readonly a: Brief;
  readonly b: Brief;
  /** The pairs of patterns, `a`'s first; never empty. */
  readonly patterns: readonly (readonly [string, string])[];
}

/** A brief of a wave that may write what another of the wave protects. */
export interface Intrusion {
  readonly writer: Brief;
  readonly owner: Brief;
  /** Each pair of the writer's affected pattern and the owner's protected one that a file lies in, the writer's first. */
  readonly overlaps: readonly Overlap[];
  /** The pairs the search could not decide within its budget. One of the two lists is not empty. */
  readonly undecided: readonly (readonly [string, string])[];
}

export interface SharedDirectory {
  readonly a: Brief;
  readonly b: Brief;
  /** The directories both write into, sorted; never empty. */
  readonly directories: readonly string[];
}

export interface WaveMatrix {
  /** `null` when every live brief is compared regardless of wave. */
  readonly wave: number | null;
  readonly briefs: readonly Brief[];
  readonly collisions: readonly Collision[];
  readonly undecided: readonly UndecidedPair[];
  /** Pairs that name one file only where case is ignored: neither a collision nor undecided as written. */
  readonly caseCollisions: readonly CaseCollision[];
  readonly shared: readonly SharedDirectory[];
  readonly unscoped: readonly Brief[];
  /** Briefs that may write what another of the wave protects, each way round. */
  readonly intrusions: readonly Intrusion[];
}

export interface CollisionReport {
  readonly waves: readonly WaveMatrix[];
  /** Live briefs with no wave, which the matrix does not place. */
  readonly unscheduled: readonly Brief[];
  /** Deferred briefs, which wait for their trigger and run in no wave. */
  readonly deferred: readonly Brief[];
  /**
   * Briefs that depend on a deferred brief, or on one that waits on one. They
   * cannot start before the deferred work, so they run in no wave either, and
   * are compared with nothing - as `schedule` places them nowhere. By id.
   */
  readonly waiting: readonly Waiting[];
}

export interface CollisionOptions {
  /** Compare every live brief with every other, whatever its wave. */
  readonly all?: boolean;
  /** The files the tree holds, which say whether a literal path is a file or a directory. */
  readonly repoFiles?: readonly string[] | null;
  /** How many states one witness search may visit before it answers `undecided`. */
  readonly budget?: number;
}

/**
 * A scope as a filesystem that ignores case reads it: each pattern in lower
 * case, as `glob-mistyped` lowers one, under the pattern as written. One whose
 * lower case does not parse, `[Z-a]`, is left out: it says nothing here,
 * since a miss costs less than a false report. Filesystems fold case by their
 * own tables, and the characters where theirs and `toLowerCase` differ are
 * misses too.
 */
function folded(scope: Scope, reading: Reading): Scope {
  const lower = (patterns: readonly ScopePattern[]): ScopePattern[] =>
    patterns.flatMap((p) => {
      const parsed = parseGlob(p.pattern.toLowerCase(), { literal: reading });
      return parsed.ok ? [{ pattern: p.pattern, glob: parsed.glob }] : [];
    });
  return { brief: scope.brief, affected: lower(scope.affected), protected: lower(scope.protected) };
}

function matrix(wave: number | null, briefs: readonly Brief[], scopes: ReadonlyMap<Brief, Scope>, budget: number, files: readonly string[] | null, reading: Reading): WaveMatrix {
  const collisions: Collision[] = [];
  const undecided: UndecidedPair[] = [];
  const caseCollisions: CaseCollision[] = [];
  const shared: SharedDirectory[] = [];
  const intrusions: Intrusion[] = [];
  const scoped = briefs.map((brief) => scopes.get(brief) as Scope);
  // One past the end there is no later brief to pair with, so the bound could be one further.
  for (let i = 0; i < scoped.length; i += 1) {
    for (let j = i + 1; j < scoped.length; j += 1) {
      const left = scoped[i] as Scope;
      const right = scoped[j] as Scope;
      // Whatever else the pair does, one may change what the other was
      // promised would hold, either way round.
      for (const [writer, owner] of [
        [left, right],
        [right, left],
      ] satisfies [Scope, Scope][]) {
        const reached = reaches(writer, owner, budget, files);
        if (reached.overlaps.length > 0 || reached.undecided.length > 0) {
          intrusions.push({ writer: writer.brief, owner: owner.brief, overlaps: reached.overlaps, undecided: reached.undecided });
        }
      }
      const meeting = meet(left, right, budget, files);
      if (meeting.overlaps.length > 0) {
        collisions.push({ a: left.brief, b: right.brief, overlaps: meeting.overlaps });
        continue;
      }
      if (meeting.undecided.length > 0) {
        undecided.push({ a: left.brief, b: right.brief, patterns: meeting.undecided });
        continue;
      }
      // Apart as written, and perhaps not where case is ignored. The search
      // there names an example, never a file of the tree, whose paths are
      // written in their own case; one it cannot decide says nothing.
      const caseless = meet(folded(left, reading), folded(right, reading), budget, null);
      // One defect, one finding: two names of one file write into one directory too.
      if (caseless.overlaps.length > 0) {
        caseCollisions.push({ a: left.brief, b: right.brief, overlaps: caseless.overlaps });
        continue;
      }
      const leftDirs = new Set(left.affected.flatMap((s) => globBases(s.glob)).filter((d) => d !== ''));
      const directories = [...new Set(right.affected.flatMap((s) => globBases(s.glob)))].filter((d) => leftDirs.has(d)).sort();
      if (directories.length > 0) shared.push({ a: left.brief, b: right.brief, directories });
    }
  }
  const unscoped = briefs.length > 1 ? scoped.filter((s) => s.affected.length === 0).map((s) => s.brief) : [];
  return { wave, briefs, collisions, undecided, caseCollisions, shared, unscoped, intrusions };
}

export function collisions(corpus: Corpus, options: CollisionOptions = {}): CollisionReport {
  const files = options.repoFiles ?? null;
  const reading = readingIn(files);
  const budget = options.budget ?? WITNESS_BUDGET;
  const deferred = corpus.live.filter((b) => b.status === 'deferred');
  const waiting = waitingOnDeferred(corpus);
  const held = new Set(waiting.map((w) => w.brief));
  const live = corpus.live.filter((b) => b.status !== 'deferred' && !held.has(b));
  const scopes = new Map(live.map((brief) => [brief, scopeOf(brief, reading)]));
  if (options.all === true) return { waves: [matrix(null, live, scopes, budget, files, reading)], unscheduled: [], deferred, waiting };
  const byWave = new Map<number, Brief[]>();
  const unscheduled: Brief[] = [];
  for (const brief of live) {
    if (brief.wave === null) unscheduled.push(brief);
    else byWave.set(brief.wave, [...(byWave.get(brief.wave) ?? []), brief]);
  }
  const waves = [...byWave.keys()].sort((a, b) => a - b).map((wave) => matrix(wave, byWave.get(wave) as Brief[], scopes, budget, files, reading));
  return { waves, unscheduled, deferred, waiting };
}

function label(brief: Brief): string {
  return brief.id ?? brief.name;
}

function where(wave: number | null): string {
  return wave === null ? 'among the live briefs' : `in wave ${wave}`;
}

function collisionMessage(c: Collision, wave: number | null): string {
  if (c.overlaps.length === 1) {
    const only = c.overlaps[0] as Overlap;
    return `"${only.patterns[1]}" overlaps ${label(c.a)}'s "${only.patterns[0]}" ${where(wave)}; both cover ${witnessText(only)}`;
  }
  const each = c.overlaps.map((o) => `"${o.patterns[1]}" and ${label(c.a)}'s "${o.patterns[0]}" both cover ${witnessText(o)}`);
  return `overlaps ${label(c.a)} ${where(wave)} through ${c.overlaps.length} pairs of patterns: ${each.join('; ')}`;
}

function caseMessage(c: CaseCollision, wave: number | null): string {
  const each = c.overlaps.map((o) => `"${o.patterns[1]}" and ${label(c.a)}'s "${o.patterns[0]}" name ${o.witness}`);
  return `names a file ${label(c.a)} names ${where(wave)} in another case, which Windows and macOS hold as one file: ${each.join('; ')}`;
}

/** A pair whose collision the search could not decide, as one finding on the later brief. */
export function undecidedFinding(severity: Severity, a: Brief, b: Brief, patterns: readonly (readonly [string, string])[], wave: number | null): Finding {
  const pairs = patterns.map(([x, y]) => `"${y}" and ${label(a)}'s "${x}"`);
  return {
    rule: 'collision-undecided',
    severity,
    message: `whether it can write a file ${label(a)} writes ${where(wave)} is undecided: the search met its budget for ${inWords(pairs)}`,
    file: b.file,
    line: lineOfField(b, 'affectedFiles') + 1,
    brief: b.id ?? undefined,
    hint: 'narrow one of the patterns, or run the two in different waves',
    subject: label(a),
  };
}

/**
 * The report as the run tells it: what a rule that is off would have marked
 * is left out. The findings are made from this and the matrix a terminal
 * shows is drawn from it, so the two agree by construction: every mark in the
 * grid, and every line beneath it, is a finding of the run. A rule that is
 * off marks nothing, and `shared-directory` is off unless a repository turns
 * it on (ADR-0005).
 */
export function reported(corpus: Corpus, report: CollisionReport): CollisionReport {
  const on = (rule: string): boolean => configuredSeverity(corpus, rule) !== null;
  const waves = report.waves.map((wave) => ({
    ...wave,
    collisions: on('collision') ? wave.collisions : [],
    undecided: on('collision-undecided') ? wave.undecided : [],
    caseCollisions: on('collision-case') ? wave.caseCollisions : [],
    shared: on('shared-directory') ? wave.shared : [],
    unscoped: on('unscoped') ? wave.unscoped : [],
    intrusions: on('writes-protected') ? wave.intrusions : [],
  }));
  return { ...report, waves };
}

/**
 * The report as findings. One pair of briefs is one finding, placed on the
 * later brief of the pair, which is usually the one still being written.
 */
export function collisionFindings(corpus: Corpus, report: CollisionReport): Finding[] {
  const findings: Finding[] = [];
  // Asked only of a rule with something left in the report told, which is a rule that is on.
  const severity = (rule: string): Severity => configuredSeverity(corpus, rule) as Severity;
  for (const wave of reported(corpus, report).waves) {
    for (const c of wave.collisions) {
      findings.push({
        rule: 'collision',
        severity: severity('collision'),
        message: collisionMessage(c, wave.wave),
        file: c.b.file,
        line: lineOfField(c.b, 'affectedFiles') + 1,
        brief: c.b.id ?? undefined,
        hint: `run them in different waves, make one depend on the other, or narrow a scope`,
        // The pair is the problem, whichever patterns meet and whatever file is named.
        subject: label(c.a),
      });
    }
    for (const u of wave.undecided) findings.push(undecidedFinding(severity('collision-undecided'), u.a, u.b, u.patterns, wave.wave));
    for (const c of wave.caseCollisions) {
      findings.push({
        rule: 'collision-case',
        severity: severity('collision-case'),
        message: caseMessage(c, wave.wave),
        file: c.b.file,
        line: lineOfField(c.b, 'affectedFiles') + 1,
        brief: c.b.id ?? undefined,
        hint: 'write the two names in one case, or run the two in different waves',
        subject: label(c.a),
      });
    }
    for (const s of wave.shared) {
      findings.push({
        rule: 'shared-directory',
        severity: severity('shared-directory'),
        message: `writes into ${inWords(s.directories.map((d) => `${d}/`))}, as ${label(s.a)} does ${where(wave.wave)}`,
        file: s.b.file,
        line: lineOfField(s.b, 'affectedFiles') + 1,
        brief: s.b.id ?? undefined,
        hint: 'check that the two do not depend on one decision in that directory; if they do, order them',
        subject: label(s.a),
      });
    }
    for (const i of wave.intrusions) findings.push(intrusionFinding(severity('writes-protected'), i, wave.wave));
    for (const brief of wave.unscoped) findings.push(unscopedFinding(severity('unscoped'), brief, `the ${wave.briefs.length - 1} other brief(s) ${where(wave.wave)}`));
  }
  return findings;
}

/**
 * A brief that may write what another of its wave protects, as one finding on
 * the writer, which is the one to narrow or to move.
 */
function intrusionFinding(severity: Severity, i: Intrusion, wave: number | null): Finding {
  const owner = label(i.owner);
  const each = i.overlaps.map((o) => `"${o.patterns[0]}" reaches "${o.patterns[1]}" at ${witnessText(o)}`);
  const undecided = i.undecided.map(([x, y]) => `"${x}" and "${y}"`);
  const message =
    i.overlaps.length === 0
      ? `whether it writes what ${owner} protects ${where(wave)} is undecided: the search met its budget for ${inWords(undecided)}`
      : `may write what ${owner} protects ${where(wave)}: ${each.join('; ')}${undecided.length === 0 ? '' : `, and is undecided for ${inWords(undecided)}`}`;
  return {
    rule: 'writes-protected',
    severity,
    message,
    file: i.writer.file,
    line: lineOfField(i.writer, 'affectedFiles') + 1,
    brief: i.writer.id ?? undefined,
    hint: `run them in different waves, make one depend on the other, or narrow affectedFiles to leave what ${owner} protects alone`,
    subject: owner,
  };
}

/**
 * A brief with no scope, which nothing can be proved apart from. One that
 * declares patterns none of which can be read, `src/../x` or `!x`, was told
 * it declares none, and sent to write what it had written: it is told why
 * they scope nothing, and pointed at the fix.
 */
export function unscopedFinding(severity: Severity, brief: Brief, others: string): Finding {
  const written = brief.affectedFiles.length > 0;
  return {
    rule: 'unscoped',
    severity,
    message: written
      ? `has no pattern in affectedFiles that can be read, ${inWords(brief.affectedFiles.map((p) => `"${p}"`))}, so it cannot be checked against ${others}`
      : `declares no affectedFiles, so it cannot be checked against ${others}`,
    file: brief.file,
    line: written ? lineOfField(brief, 'affectedFiles') + 1 : 1,
    brief: brief.id ?? undefined,
    hint: written ? 'fix the patterns as spec-brief lint says under "glob"' : 'list the files or globs this round writes under "affectedFiles"',
  };
}
