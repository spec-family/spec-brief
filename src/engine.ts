/**
 * The engine: one repository's briefs, with the operations the CLI offers and
 * the same ones for a harness or an orchestrator that would rather call a
 * function than parse a terminal.
 *
 * This module and the CLI are where the pieces meet their implementations -
 * the real filesystem, the real git, the plugins a configuration names.
 * Everything they compose is a pure function that takes those as arguments,
 * so an engine can equally run over a `MemoryFileSystem` and no git at all.
 */

import { access } from 'node:fs/promises';
import { basename, dirname, relative, resolve, sep } from 'node:path';

import { applyPlan } from './apply.js';
import {
  applyWaivers,
  type ArchiveRequest,
  planArchive,
  type Plan,
  planUnarchive,
  type PullRequest,
  type UnarchiveRequest,
  type Unmeasured,
  WAIVABLE,
  type Waiver,
} from './archive.js';
import type { Brief } from './brief.js';
import { collisionFindings, collisions, type CollisionOptions, type CollisionReport } from './collisions.js';
import { type Config, ConfigError, DEFAULT_CONFIG, locateConfig, parseConfig, typeSections } from './config.js';
import { buildCorpus, type Corpus, findBriefs, idPrefixes, isReady, pendingDependencies, type SourceFile } from './corpus.js';
import { canonicalPath, type FileSystem, NodeFileSystem, NotAFileError, type Reads } from './fs.js';
import { type CommitInfo, type FileChange, type Git, NodeGit, pullRequestUrl } from './git.js';
import { matchGlob, parseGlob } from './glob.js';
import { normalisePath } from './links.js';
import { lint, type Plugin } from './lint.js';
import { asWaivers, loadPlugins } from './plugins.js';
import { documentsNamed } from './references.js';
import { idPrefixProblem } from './rules.js';
import { fileNameFor, nextId, renderNewBrief } from './scaffold.js';
import { planWaves, type Schedule, schedule, scheduleFindings, type ScheduleOptions } from './schedule.js';
import { shown, slugify, templateHoles } from './text.js';
import type { Finding, Phase } from './types.js';
import { isRealDate, isSlug, SLUG_MAX_LENGTH, whyNotARecordName } from './vendor/spec-core/records/index.js';

export class EngineError extends Error {
  readonly code: 'not-found' | 'ambiguous' | 'invalid' | 'refused' | 'exists';

  constructor(code: EngineError['code'], message: string) {
    super(message);
    this.name = 'EngineError';
    this.code = code;
  }
}

export interface EngineSetup {
  /** Absolute root: the directory holding the configuration. */
  readonly root: string;
  readonly config: Config;
  /** Repository-relative configuration path, or `null` when the defaults apply. */
  readonly configFile: string | null;
  readonly fs: FileSystem;
  readonly git: Git | null;
  readonly plugins?: readonly Plugin[];
}

export interface OpenOptions {
  /** Where discovery starts. Defaults to the process's directory. */
  readonly cwd?: string;
  /** An explicit configuration file; discovery is skipped. */
  readonly config?: string | undefined;
  /** Use the defaults even where a configuration file exists. */
  readonly noConfig?: boolean;
  /** `null` runs without git. Defaults to git when the root is inside a working tree. */
  readonly git?: Git | null;
  readonly fs?: FileSystem;
  /**
   * `false` where nothing the caller asks of the engine reads git, as `list`
   * asks it nothing: where a configuration file names the root, git is then
   * not asked where the work tree's top is, and the engine has no git.
   * Without one, git is still asked, since its answer is the root.
   */
  readonly needsGit?: boolean;
}

/**
 * Everything an answer was read from, for a tool that would give it again
 * without starting spec-brief (ADR-0002, amended 2026-10-19). Each file is
 * named with the SHA-256 of its bytes, or `null` where it was looked for and
 * was not there; each directory with the names of the files in it, sorted,
 * or `null` where there was no directory to list. Each `null` is a path
 * that must still not be there. Paths are from the root, which wherever `keep` is true is the directory
 * the run started in. `git` is `null`, since no answer named here asks git
 * anything. `keep` is `false`, and the lists are empty, wherever that cannot
 * be named whole.
 */
export interface Inputs {
  readonly keep: boolean;
  readonly files: readonly { readonly path: string; readonly sha256: string | null }[];
  readonly directories: readonly { readonly path: string; readonly entries: readonly string[] | null }[];
  readonly git: null;
}

export interface ArchiveOptions {
  readonly pr?: number | undefined;
  /** The commit the round landed as. */
  readonly commit?: string | undefined;
  /** The branch the round started from; the diff runs from its merge base. */
  readonly base?: string | undefined;
  readonly summary?: string | undefined;
  readonly date?: string | undefined;
  readonly allowDirty?: boolean | undefined;
  readonly strict?: boolean | undefined;
  /** Leave git out, even where there is a repository. */
  readonly noGit?: boolean | undefined;
}

/** Where a new brief's id came from: `--id`, the next free number, or a slug of the title. */
export type IdSource = 'option' | 'next' | 'title';

export interface Created {
  readonly file: string;
  readonly content: string;
  readonly id: string;
  /** A slug made of the title is the writer's to keep or replace, so the caller says it (dev-method: a slug is never made silently). */
  readonly idFrom: IdSource;
}

export interface NewOptions {
  readonly title: string;
  readonly id?: string | undefined;
  readonly type?: string | undefined;
  readonly wave?: number | undefined;
  readonly dependsOn?: readonly string[] | undefined;
  readonly affectedFiles?: readonly string[] | undefined;
  readonly protectedFiles?: readonly string[] | undefined;
  readonly date?: string | undefined;
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    // Absent, or not to be reached: the search goes on either way. An empty
    // catch would answer `undefined`, which the search reads the same.
    return false;
  }
}

/** The last second of 9999-12-31, the last date written YYYY-MM-DD. */
const LAST_SECOND = 253402300799;

/**
 * Today, in UTC. `SOURCE_DATE_EPOCH` wins where it is set, which is what makes
 * a banner written in a reproducible pipeline reproducible.
 *
 * Set, it is what its specification says it is: whole seconds since
 * 1970-01-01 in digits alone, as `date +%s` prints them, and here no later
 * than the last date written YYYY-MM-DD. Anything else is refused by name,
 * an empty value too, which is what a command substitution that failed
 * leaves. Read as unset, it had the run write the clock's date where a
 * pipeline asked for its own, and say nothing.
 */
export function today(env: Readonly<Record<string, string | undefined>> = process.env): string {
  const epoch = env['SOURCE_DATE_EPOCH'];
  let when = new Date();
  if (epoch !== undefined) {
    // Quoted as JSON, so a newline or a tab in it is seen, and the refusal stays one line.
    const held = `SOURCE_DATE_EPOCH is ${JSON.stringify(epoch)}`;
    if (!/^\d+$/.test(epoch)) {
      throw new EngineError('invalid', `${held}, which is not a whole number of seconds since 1970-01-01; set it to one in digits alone, as "date +%s" prints it, or unset it`);
    }
    if (Number(epoch) > LAST_SECOND) {
      throw new EngineError('invalid', `${held}, which is after 9999-12-31, the last date written YYYY-MM-DD; set it to ${LAST_SECOND} or less, or unset it`);
    }
    when = new Date(Number(epoch) * 1000);
  }
  return when.toISOString().slice(0, 10);
}

/**
 * A deep copy of a value in which every object and array is frozen. Plain
 * data only, as `structuredClone` takes it; the recursion ends at the data's
 * own depth.
 */
function frozenCopy<T>(value: T): T {
  const freeze = (item: unknown): void => {
    if (typeof item !== 'object' || item === null) return;
    for (const child of Object.values(item)) freeze(child);
    Object.freeze(item);
  };
  const copy = structuredClone(value);
  freeze(copy);
  return copy;
}

/**
 * Why a date is refused, or null for a day of the calendar written
 * YYYY-MM-DD. It is read as spec-core reads the date of a record's name, so
 * a date spec-brief writes is one every tool of the family reads; that
 * reading wants a year from 1000 on, where spec-brief took `0999-12-31` as
 * well. Of a date written so, the refusal names each part that is wrong.
 */
export function dateRefusal(text: string): string | null {
  if (isRealDate(text)) return null;
  const refusal = `"${shown(text)}" is not a date written YYYY-MM-DD`;
  const parts = /^(\d{4})-(\d\d)-(\d\d)$/.exec(text);
  if (parts === null) return refusal;
  const [year, month, day] = [parts[1]!, parts[2]!, parts[3]!];
  // Each part is asked of spec-core's calendar too. An early year is asked
  // 2000 years on, which keeps its leap years, so its days are still read.
  const early = year.startsWith('0');
  const asked = early ? String(Number(year) + 2000) : year;
  const isMonth = isRealDate(`2000-${month}-01`);
  const wrong = [
    ...(early ? ['the year is before 1000'] : []),
    ...(isMonth ? [] : [`there is no month ${month}`]),
    ...(isRealDate(`${asked}-${isMonth ? month : '01'}-${day}`) ? [] : [isMonth ? `${year}-${month} has no day ${day}` : `no month has a day ${day}`]),
  ];
  return `${refusal}: ${wrong.join('; ')}`;
}

/**
 * Whether a file of a name is a brief under a configuration: null where it
 * is, and where it is not, the key that leaves it out. The patterns are
 * parsed once, for every name of a listing. One that does not parse matches
 * nothing; the configuration has refused it already.
 */
function briefNames(config: Config): (name: string) => string | null {
  const accept = parseGlob(config.files);
  const reject = config.exclude.map((pattern) => ({ pattern, parsed: parseGlob(pattern) }));
  return (name) => {
    if (!(accept.ok && matchGlob(accept.glob, name))) return `"files" is "${config.files}", which the name does not match; set it to a pattern that matches it, such as "*.md"`;
    const left = reject.find(({ parsed }) => parsed.ok && matchGlob(parsed.glob, name));
    return left === undefined ? null : `"exclude" holds "${left.pattern}", which matches the name; take it out, or name the brief otherwise`;
  };
}

/**
 * Why an id is no slug, with the title it was made of where it was made of
 * one: spec-core's reason, or the date a dated record's name opens with.
 */
function notASlug(id: string, title: string | null): string {
  const why = whyNotARecordName(id) ?? 'a date opening it, which makes it a dated record name';
  const what = title === null ? `"${shown(id)}" is no slug` : `the title "${shown(title)}" makes "${shown(id)}", which is no slug`;
  return `${what} (${why}): under "id.style": "slug" an id is two words or more of a-z and 0-9 joined by hyphens, a letter first, such as rotate-tokens; pass one with --id`;
}

export class BriefEngine {
  readonly root: string;
  readonly config: Config;
  readonly configFile: string | null;
  readonly fs: FileSystem;
  readonly git: Git | null;
  private plugins: readonly Plugin[] | undefined;
  private loaded: Corpus | undefined;
  /**
   * What the engine has read, where `open` made it, and whether that is
   * every input of an answer made of the briefs and the configuration alone.
   * Set false by a read that is not on it: the files git or a walk lists,
   * and a plugin's module.
   */
  private reading: { readonly reads: Reads; whole: boolean } | undefined;
  /** Known once the briefs are read, which every command does before it asks. */
  private missingBriefs: boolean | undefined;

  constructor(setup: EngineSetup) {
    this.root = setup.root;
    this.config = setup.config;
    this.configFile = setup.configFile;
    this.fs = setup.fs;
    this.git = setup.git;
    this.plugins = setup.plugins;
  }

  /**
   * Finds the configuration, the root it defines and the repository around it,
   * and reads every brief. The root is the directory holding the
   * configuration; without one it is the working tree's top, or `cwd`.
   */
  static async open(options: OpenOptions = {}): Promise<BriefEngine> {
    // Named as git names them, so the root and the work tree compare.
    const cwd = await canonicalPath(resolve(options.cwd ?? process.cwd()));
    const explicit = options.config === undefined ? undefined : await canonicalPath(resolve(cwd, options.config));
    // Each name looked for, so that an answer can say which were not there.
    const looked: string[] = [];
    const configPath =
      options.noConfig === true
        ? undefined
        : (explicit ??
          (await locateConfig(cwd, (path) => {
            looked.push(path);
            return exists(path);
          })));
    // Asking git costs a process; without git there is nothing to ask, and
    // with a root a configuration file names nothing to ask it where the
    // caller reads no git.
    const asksGit = options.git !== null && (configPath === undefined || options.needsGit !== false);
    const toplevel = asksGit ? await NodeGit.toplevel(cwd) : null;
    const root = configPath === undefined ? (toplevel ?? cwd) : dirname(configPath);
    const reads: Reads = { files: new Map(), directories: new Map() };
    // Each is named as not there, and the one found again by its read below.
    // Wherever an answer is kept, each was looked for in the root itself, so
    // its path from there is its name.
    for (const path of looked) reads.files.set(relative(root, path), null);
    let config = DEFAULT_CONFIG;
    if (configPath !== undefined) {
      // Only a file is read. A named pipe under the configuration's name was
      // read without end, by every command; and a directory, found or named
      // with --config, ended the run on Node's EISDIR. Each is a
      // configuration that does not load, and no defect to report a stack for.
      const text = await new NodeFileSystem(root, reads).read(basename(configPath)).catch((error: unknown) => {
        throw error instanceof NotAFileError ? new ConfigError(relative(cwd, configPath), [`is ${error.what}, not a configuration file`]) : error;
      });
      if (text === null) throw new EngineError('not-found', `${configPath} does not exist`);
      config = parseConfig(text, relative(cwd, configPath));
    }
    // Outside the work tree is its parent or a path through it, "..", "../x":
    // a directory inside it may itself be named "..drafts".
    const fromTop = toplevel === null ? null : relative(toplevel, root);
    const inTree = fromTop !== null && fromTop !== '..' && !fromTop.startsWith(`..${sep}`);
    const engine = new BriefEngine({
      root,
      config,
      // The root is the configuration's directory, so its path from there is its name.
      configFile: configPath === undefined ? null : basename(configPath),
      fs: options.fs ?? new NodeFileSystem(root, reads),
      git: options.git === undefined ? (inTree ? new NodeGit(root) : null) : options.git,
    });
    // Named whole only where each input is read from the directory the run
    // started in, so that a reader finds it by the path named: the engine
    // reads through its own disk, the root is that directory, and a
    // configuration file there names it, or neither a configuration nor git
    // was asked. A configuration not found was looked for above the root as
    // well, and a root git names is decided by what git reads to find the
    // top of a work tree, which no list here names.
    const whole = options.fs === undefined && !asksGit && root === cwd && (configPath !== undefined || options.noConfig === true);
    engine.reading = { reads, whole };
    await engine.load();
    return engine;
  }

  get corpus(): Corpus {
    if (this.loaded === undefined) throw new Error('the engine has not loaded its briefs; call load() first');
    return this.loaded;
  }

  /** Reads every brief again, as after an archival. */
  async load(): Promise<Corpus> {
    const files: SourceFile[] = [];
    const leftOut = briefNames(this.config);
    const read = async (directory: string, phase: Phase): Promise<boolean> => {
      const dir = normalisePath(directory);
      const names = await this.fs.list(dir);
      if (names === null) return false;
      for (const name of names) {
        if (leftOut(name) !== null) continue;
        const path = dir === '' ? name : `${dir}/${name}`;
        // The listing named it a file, so the read does not ask again.
        const text = await this.fs.read(path, true);
        // A file listed a moment ago and gone now was removed under the run; there is nothing to read.
        if (text !== null) files.push({ path, text, phase });
      }
      return true;
    };
    this.missingBriefs = !(await read(this.config.briefs, 'live'));
    await read(this.config.archive, 'archived');
    this.loaded = buildCorpus(files, this.config);
    return this.loaded;
  }

  /**
   * Refuses to report on a briefs directory that does not exist. A check over
   * nothing looks exactly like a clean one, and the likelier cause is a
   * configuration pointing at the wrong place.
   */
  requireBriefs(): void {
    if (this.missingBriefs) {
      throw new EngineError('not-found', `${normalisePath(this.config.briefs)}/ does not exist; run "spec-brief init", or set "briefs" in the configuration`);
    }
  }

  /** The plugins the configuration names, loaded once. */
  async loadedPlugins(): Promise<readonly Plugin[]> {
    if (this.reading !== undefined) this.reading.whole = false;
    this.plugins ??= await loadPlugins(this.config.plugins, this.root);
    return this.plugins;
  }

  /** The one brief a reference names: an id, a file name or a path. */
  find(reference: string): Brief {
    const found = findBriefs(this.corpus, reference);
    if (found.length === 0) throw new EngineError('not-found', `no brief is named "${reference}"`);
    if (found.length > 1) {
      throw new EngineError('ambiguous', `"${reference}" names ${found.length} briefs: ${found.map((b) => b.file).join(', ')}`);
    }
    return found[0] as Brief;
  }

  /** The files git sees, or every file when there is no git; `null` when neither can be read. */
  async repoFiles(): Promise<string[] | null> {
    if (this.reading !== undefined) this.reading.whole = false;
    try {
      return this.git === null ? await this.fs.walk() : await this.git.files();
    } catch {
      return null;
    }
  }

  async lint(references: readonly string[] = []): Promise<Finding[]> {
    const only = references.length === 0 ? undefined : references.map((r) => this.find(r));
    return this.lintWith(await this.documents(), only);
  }

  private async lintWith(documents: ReadonlyMap<string, string | null>, only?: readonly Brief[]): Promise<Finding[]> {
    return lint(this.corpus, { plugins: await this.loadedPlugins(), repoFiles: await this.repoFiles(), documents, ...(only ? { only } : {}) });
  }

  /**
   * Every document the live briefs name in `raises` and `awaits`, read:
   * `null` for one that is not a file, a directory as much as nothing at all
   * (ADR-0012).
   */
  async documents(): Promise<Map<string, string | null>> {
    const out = new Map<string, string | null>();
    for (const path of documentsNamed(this.corpus.briefs)) {
      try {
        out.set(path, await this.fs.read(path));
      } catch (error) {
        if (!(error instanceof NotAFileError)) throw error;
        out.set(path, null);
      }
    }
    return out;
  }

  async collisions(options: CollisionOptions = {}): Promise<{ report: CollisionReport; findings: Finding[] }> {
    const report = collisions(this.corpus, { repoFiles: await this.repoFiles(), ...options });
    return { report, findings: collisionFindings(this.corpus, report) };
  }

  async schedule(options: ScheduleOptions = {}): Promise<{ schedule: Schedule; findings: Finding[] }> {
    const computed = schedule(this.corpus, { repoFiles: await this.repoFiles(), ...options });
    return { schedule: computed, findings: scheduleFindings(this.corpus, computed) };
  }

  /**
   * Writes each brief's proposed wave into its front matter, every other line
   * as it was, as one transaction. Refused, with nothing written, when the
   * dependencies form a cycle or a front matter cannot be edited.
   */
  async writeWaves(computed: Schedule): Promise<{ written: string[]; refused: Finding[] }> {
    const plan = planWaves(computed);
    if (computed.cycles.length > 0 || plan.refused.length > 0) return { written: [], refused: [...plan.refused] };
    await applyPlan(this.fs, plan.ops);
    await this.load();
    return { written: plan.ops.map((op) => op.path), refused: [] };
  }

  /**
   * Every input of an answer made of the briefs and the configuration alone,
   * as `list` gives one, read since the engine was opened (ADR-0002, amended
   * 2026-10-19).
   */
  inputs(): Inputs {
    const reading = this.reading;
    if (reading?.whole !== true) return { keep: false, files: [], directories: [], git: null };
    // Paths are unique, so no two compare equal.
    const byPath = (a: { readonly path: string }, b: { readonly path: string }): number => (a.path < b.path ? -1 : 1);
    return {
      keep: true,
      files: [...reading.reads.files].map(([path, sha256]) => ({ path, sha256 })).sort(byPath),
      // The root is "." where a briefs directory is the root itself. One that
      // was not there, an archive not yet made, is named with no entries: one
      // made with a brief in it changes what `list --archived` answers.
      directories: [...reading.reads.directories]
        .map(([path, entries]) => ({ path: path === '' ? '.' : path, entries: entries === null ? null : [...entries].sort() }))
        .sort(byPath),
      git: null,
    };
  }

  /** Live briefs that can run now: every dependency archived, and neither a draft nor deferred. */
  ready(): Brief[] {
    return this.corpus.live.filter((b) => isReady(this.corpus, b));
  }

  /** The live dependencies holding a brief back. */
  waitingOn(brief: Brief): string[] {
    return pendingDependencies(this.corpus, brief);
  }

  async planArchive(reference: string, options: ArchiveOptions = {}): Promise<Plan> {
    const brief = this.find(reference);
    const date = options.date ?? today();
    const refused = dateRefusal(date);
    if (refused !== null) throw new EngineError('invalid', refused);
    if (options.noGit === true && (options.commit !== undefined || options.base !== undefined)) {
      throw new EngineError('invalid', 'a commit or a base needs git; drop --no-git, or drop --commit and --base');
    }
    const git = options.noGit === true ? null : this.git;
    const base = options.base ?? this.config.archiving.base ?? undefined;
    const documents = await this.documents();
    // Read once, for the lint and for the literals of the scope compared.
    const repoFiles = await this.repoFiles();
    const findings = await lint(this.corpus, { plugins: await this.loadedPlugins(), repoFiles, documents });

    let commit: CommitInfo | undefined;
    let changes: FileChange[] | undefined;
    let unmeasured: Unmeasured | undefined;
    let dirty: string[] | undefined;
    let pr: PullRequest | undefined;
    let before: ArchiveRequest['before'];
    let others: ArchiveRequest['others'];
    if (git !== null) {
      const revision = options.commit ?? (base === undefined ? undefined : 'HEAD');
      if (revision !== undefined) {
        commit = (await git.commit(revision)) ?? undefined;
        if (commit === undefined) throw new EngineError('not-found', `"${revision}" names no commit`);
        let from: string | null = null;
        if (base !== undefined) {
          from = await git.mergeBase(base, commit.sha);
          // No merge base: a base with a history of its own is diffed from
          // directly, and one that names nothing is a typo to report, not a
          // diff for git to fail.
          if (from === null) {
            if ((await git.commit(base)) === null) {
              throw new EngineError('not-found', `the base "${base}" names no commit; check --base and "archiving.base"`);
            }
            from = base;
          }
        }
        // A commit that is its own merge base with the base branch is already
        // in it: the diff is empty whatever the round changed, and an empty
        // diff would pass every scope check without measuring one.
        if (from === commit.sha) unmeasured = { reason: 'merged', base: base as string, commit: commit.sha };
        else {
          changes = await git.changes(from, commit.sha);
          // The brief as the round found it, where the changes are measured
          // from: the merge base, or the commit's parent, as `changes` reads it.
          const revision = from ?? `${commit.sha}^`;
          if (git.fileAt !== undefined) {
            const fileAt = git.fileAt.bind(git);
            before = { revision, text: await fileAt(revision, brief.file) };
            // The other live briefs the round changed, as it found them; the
            // planner decides which of them hold a scope that was promised.
            const touched = new Set(changes.map((c) => c.path));
            const changed = this.corpus.live.filter((b) => b !== brief && touched.has(b.file));
            others = await Promise.all(changed.map(async (b) => ({ file: b.file, text: await fileAt(revision, b.file) })));
          }
        }
      }
      // With neither a commit nor a base, nothing was read, and the planner
      // says so itself of a request that brings no changes and no reason.
      dirty = await git.dirty();
    } else {
      unmeasured = { reason: 'git' };
    }
    if (options.pr !== undefined) {
      pr = { number: options.pr, url: git === null ? null : pullRequestUrl(await git.remoteUrl('origin'), options.pr) };
    }
    const plan = planArchive(this.corpus, brief, {
      date,
      summary: options.summary,
      pr,
      commit,
      changes,
      unmeasured,
      dirty,
      allowDirty: options.allowDirty,
      strict: options.strict,
      findings,
      documents,
      before,
      others,
      repoFiles,
    });
    return this.waive(plan, base ?? null, commit?.sha ?? null, options.strict === true);
  }

  /**
   * Asks each plugin with a `waive` hook which of a plan's refusals, and of
   * its warnings a plugin may lift, its own check lifts, and turns those into
   * notes. Asked only when the plan has one: a hook may read git and verify
   * signatures, and a plan with nothing to waive has no question for it. The
   * refusals are handed as `findings`, as they always were, and the warnings
   * apart, so a hook that reads `findings` still reads refusals alone. A hook that throws, or
   * answers in the wrong shape, stops the run as a plugin that fails to load
   * does: an archival decided without the check it asked for is not one to
   * trust.
   *
   * A hook is handed a frozen copy of the refusals, and its waivers are
   * matched against the plan's own. Handed the plan's list, a hook could drop
   * a refusal from it, or relabel an open task as a protected file and waive
   * that, and so lift what only spec-brief may; writing to the copy throws,
   * which stops the run like any failing hook.
   */
  private async waive(plan: Plan, base: string | null, commit: string | null, strict: boolean): Promise<Plan> {
    const warnings = plan.warnings.filter((f) => f.rule === 'scope-changed');
    if (warnings.length === 0 && !plan.blocking.some((f) => WAIVABLE.includes(f.rule))) return plan;
    const context = frozenCopy({
      root: this.root,
      brief: { id: plan.brief.id, file: plan.brief.file, text: plan.brief.text },
      findings: plan.blocking,
      warnings,
      base,
      commit,
    });
    const waivers: { plugin: string; waiver: Waiver }[] = [];
    for (const plugin of await this.loadedPlugins()) {
      if (plugin.waive === undefined) continue;
      let answer: unknown;
      try {
        answer = await plugin.waive(context);
      } catch (error) {
        throw new ConfigError(`plugin "${plugin.name}"`, [`"waive" failed: ${error instanceof Error ? error.message : String(error)}`]);
      }
      for (const waiver of asWaivers(answer, plugin.name)) waivers.push({ plugin: plugin.name, waiver });
    }
    return applyWaivers(plan, waivers, strict);
  }

  planUnarchive(reference: string, options: UnarchiveRequest = {}): Plan {
    return planUnarchive(this.corpus, this.find(reference), options);
  }

  /** Executes a plan and reads the briefs again. A refused plan is never applied. */
  async apply(plan: Plan): Promise<void> {
    if (plan.blocking.length > 0) {
      throw new EngineError('refused', `${plan.action} of ${plan.brief.file} is refused: ${(plan.blocking[0] as Finding).message}`);
    }
    if (plan.done) return;
    await applyPlan(this.fs, plan.ops);
    await this.load();
  }

  /** Scaffolds a brief and writes it; the file is new, or nothing is written. */
  async create(options: NewOptions): Promise<Created> {
    const title = options.title.trim();
    if (title === '') throw new EngineError('invalid', 'a brief needs a title');
    const slugs = this.config.id.style === 'slug';
    // A slug is never allocated: the title is made one, word for word, and
    // the caller shows it to the writer to keep or replace.
    const idFrom: IdSource = options.id !== undefined ? 'option' : slugs ? 'title' : 'next';
    const id = options.id ?? (slugs ? slugify(title, SLUG_MAX_LENGTH) : nextId(this.corpus));
    if (id === null) throw new EngineError('invalid', 'the ids here are not numbers, so there is no next one; pass --id');
    if (slugs && !isSlug(id)) throw new EngineError('invalid', notASlug(id, idFrom === 'title' ? title : null));
    // A slug holds no whitespace or slash, and a separator it can hold is
    // refused where the id is read from the name; read from the front
    // matter, the separator does not touch it.
    if (!slugs && (/[\s/\\]/.test(id) || id.includes(this.config.id.separator))) {
      throw new EngineError('invalid', `"${shown(id)}" cannot be an id: no whitespace, slashes or "${this.config.id.separator}"`);
    }
    if (findBriefs(this.corpus, id).some((b) => b.id !== null)) throw new EngineError('exists', `the id "${shown(id)}" is taken`);
    // The id asked about has no file yet; what it pairs with are briefs.
    const mine = { id, file: null };
    const clash = idPrefixes<{ readonly id: string | null; readonly file: string | null }>([...this.corpus.briefs, mine]).get(mine)?.[0];
    if (clash !== undefined) {
      // The other is a brief, paired by its id, so it has an id and a file.
      const { message, whole } = idPrefixProblem(id, { id: clash.other.id!, file: clash.other.file! }, clash);
      throw new EngineError('exists', `${message}: a branch named for "${whole}" would name that brief to spec-harness; pass another id with --id`);
    }
    if (options.type !== undefined && typeSections(this.config, options.type) === undefined) {
      const names = Object.keys(this.config.types);
      throw new EngineError('invalid', `"${options.type}" is not a brief type here; use one of ${names.join(', ') || '(none)'}`);
    }
    const date = options.date ?? today();
    const undated = dateRefusal(date);
    if (undated !== null) throw new EngineError('invalid', undated);
    const named = this.config.template;
    const template =
      named === null
        ? null
        : await this.fs.read(named).catch((error: unknown) => {
            // A named pipe was read without end, and a directory or a socket
            // ended the run on Node's error and a stack: each is a template
            // the configuration names wrongly, and said so in a line.
            throw error instanceof NotAFileError ? new EngineError('invalid', `the template ${named} is ${error.what}; point "template" at a file, or set it to null`) : error;
          });
    if (this.config.template !== null && template === null) {
      throw new EngineError('not-found', `the template ${this.config.template} does not exist`);
    }
    // A scope given for a template with nowhere to put it would be dropped
    // without a word, and the brief written as if none had been asked for.
    for (const field of ['affectedFiles', 'protectedFiles'] satisfies (keyof NewOptions)[]) {
      if (template !== null && options[field] !== undefined && !templateHoles(template).includes(field)) {
        throw new EngineError('invalid', `the template ${String(named)} has no {${field}} for the patterns given; write "${field}: {${field}}" in its front matter`);
      }
    }
    const content = renderNewBrief(
      this.config,
      { id, title, date, type: options.type, wave: options.wave, dependsOn: options.dependsOn, affectedFiles: options.affectedFiles, protectedFiles: options.protectedFiles },
      template,
    );
    const dir = normalisePath(this.config.briefs);
    const name = fileNameFor(this.config, id, title);
    const file = `${dir}/${name}`;
    // The name holds the whole --id, and the title made a slug: a refusal
    // shows it as it shows an id, with the directory whole.
    const said = `${dir}/${shown(name)}`;
    if (await this.fs.exists(file)) throw new EngineError('exists', `${said} already exists`);
    // Written where no command reads it, a brief would be lost without a
    // word: the default "[0-9]*.md" matches no slug's name.
    const leftOut = briefNames(this.config)(name);
    if (leftOut !== null) throw new EngineError('invalid', `${said} would be no brief: ${leftOut}`);
    await this.fs.write(file, content);
    await this.load();
    return { file, content, id, idFrom };
  }
}
