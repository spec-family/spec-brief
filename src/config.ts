/**
 * Configuration: what it may say, what it says when it says nothing, and how a
 * file becomes a `Config`.
 *
 * Every repository that already keeps briefs keeps them its own way - where
 * they live, what the sections are called, which word means "done" - so the
 * conventions are data here rather than code. The defaults describe a brief
 * with the four parts every round needs: an intent, a negative scope, what the
 * round is not empowered to touch, and the invariants that prove it is done.
 *
 * A configuration that does not load stops the run. A typo that silently
 * falls back to defaults produces a clean-looking report about the wrong
 * rules, which is worse than no report.
 */

import { dirname, join } from 'node:path';

import { parseGlob } from './glob.js';
import { normalisePath } from './links.js';
import { literal } from './literal.js';
import { statusWord } from './references.js';
import { type Schema, toJsonSchema, validate } from './schema.js';
import { inWords, templateHoles } from './text.js';
import type { SeveritySetting } from './types.js';
import { isSlug } from './vendor/spec-core/records/index.js';

export interface SectionRule {
  readonly name: string;
  readonly aliases: readonly string[];
  /** Literal text the section must contain, compared exactly. */
  readonly mustContain: readonly string[];
  /** The section must hold at least one task item. */
  readonly checklist: boolean;
  readonly optional: boolean;
  /**
   * What the section must answer. A new brief carries it as a comment under
   * the heading, a finding that the section is missing or unwritten carries it
   * as its hint, and `list` and `lint` report it, so a tool that helps write a
   * brief can ask for each section without knowing its name in advance.
   */
  readonly hint?: string | undefined;
}

export interface PluginReference {
  readonly module: string;
  readonly options: unknown;
}

export interface Config {
  /** Directory of live briefs, relative to the root. */
  readonly briefs: string;
  /** Directory of archived briefs, relative to the root. */
  readonly archive: string;
  /** Glob a file name must match to be a brief. */
  readonly files: string;
  /** File-name globs that are never briefs, such as an index. */
  readonly exclude: readonly string[];
  /** A template for `new`, relative to the root; `null` builds one from `sections`. */
  readonly template: string | null;
  readonly id: {
    readonly source: 'filename' | 'frontmatter';
    readonly separator: string;
    readonly digits: number;
    /** What `new` makes an id of: the next free number, or a slug of the title (docs/records/2026-12-13-a-brief-id-can-be-a-slug.md). */
    readonly style: 'number' | 'slug';
  };
  readonly status: {
    readonly field: string | null;
    readonly draft: string | null;
    readonly active: string;
    /** The word for work put off until an event its `trigger` names; `null` when a repository has none. */
    readonly deferred: string | null;
    readonly archived: string;
  };
  readonly sections: readonly SectionRule[];
  readonly sectionOrder: boolean;
  readonly types: Readonly<Record<string, readonly SectionRule[]>>;
  readonly placeholders: readonly string[];
  readonly fields: readonly string[];
  readonly archiving: {
    readonly tasks: 'all' | readonly string[];
    readonly dispositions: readonly string[];
    readonly banner: readonly string[];
    readonly rewriteLinks: boolean;
    readonly freeze: boolean;
    readonly base: string | null;
  };
  /** The labels claims are written with, and whether each says the work is done (ADR-0012). */
  readonly claims: {
    readonly labels: Readonly<Record<string, ClaimMeaning>>;
  };
  /** The register statuses that settle a row a brief awaits, compared without case (ADR-0012). */
  readonly registers: {
    readonly settled: readonly string[];
  };
  readonly rules: Readonly<Record<string, SeveritySetting>>;
  readonly plugins: readonly PluginReference[];
}

/** What a claim's label says of its work. */
export type ClaimMeaning = 'done' | 'open';

export const CONFIG_FILES: readonly string[] = ['.spec-brief.json', 'spec-brief.json'];

/** The holes a banner line may use. */
export const BANNER_PLACEHOLDERS: readonly string[] = [
  'date',
  'summary',
  'pr',
  'commit',
  'diffstat',
  'links',
  'id',
  'title',
  'author',
];

export const SCHEMA_URL = 'https://raw.githubusercontent.com/spec-family/spec-brief/main/schema.json';

/**
 * The `$schema` `init` writes, the path the README recommends: the schema of
 * the version installed, which is the one that loads the file. `SCHEMA_URL`
 * follows main, and would flag a key the installed version accepts, or pass
 * one it refuses, as soon as the two differ.
 */
export const SCHEMA_PATH = './node_modules/@spec-family/spec-brief/schema.json';

/**
 * A severity as configuration may write it. `warn` and `info` are the words
 * spec-graph's configuration uses, and each tool refused the other's, so a
 * repository that configures both wrote two vocabularies; each is read as the
 * word spec-brief reports (spec-core ADR-0005, the family contract, D8).
 */
const SEVERITY: Schema = { type: 'string', enum: ['off', 'note', 'info', 'warning', 'warn', 'error'] };

/** A severity as configuration wrote it, read as the word spec-brief reports. */
function severityNamed(written: string): SeveritySetting {
  if (written === 'warn') return 'warning';
  if (written === 'info') return 'note';
  // The schema has refused every other word.
  return written as SeveritySetting;
}
const STRINGS: Schema = { type: 'array', items: { type: 'string', minLength: 1 } };

const SECTION: Schema = {
  type: 'anyOf',
  description: 'A section name, or a section with aliases and content rules.',
  options: [
    { type: 'string', minLength: 1 },
    {
      type: 'object',
      required: ['name'],
      properties: {
        name: { type: 'string', minLength: 1, description: 'The heading text, compared without case or punctuation.' },
        aliases: { ...STRINGS, description: 'Other headings that fill this section.' },
        mustContain: { ...STRINGS, description: 'Literal text the section must contain.' },
        checklist: { type: 'boolean', description: 'The section must hold at least one "- [ ]" task item.' },
        optional: { type: 'boolean', description: 'Checked when present, not required.' },
        hint: {
          type: 'string',
          minLength: 1,
          description: 'What the section must answer: a comment under the heading in a new brief, and the hint of a finding that it is missing or unwritten.',
        },
      },
    },
  ],
};

export const CONFIG_SCHEMA: Schema = {
  type: 'object',
  properties: {
    $schema: { type: 'string' },
    briefs: { type: 'string', minLength: 1, description: 'Directory of live briefs, relative to this file.' },
    archive: { type: 'string', minLength: 1, description: 'Directory of archived briefs, relative to this file.' },
    files: { type: 'string', minLength: 1, description: 'Glob a file name must match to be a brief.' },
    exclude: { ...STRINGS, description: 'File-name globs that are never briefs.' },
    template: { type: 'string', nullable: true, description: 'Template file for "new"; null builds one from the sections.' },
    id: {
      type: 'object',
      properties: {
        source: { type: 'string', enum: ['filename', 'frontmatter'], description: 'Where a brief id comes from.' },
        separator: { type: 'string', minLength: 1, description: 'Separates the id from the slug in a file name.' },
        digits: { type: 'integer', minimum: 1, maximum: 12, description: 'Width of an allocated numeric id.' },
        style: {
          type: 'string',
          enum: ['number', 'slug'],
          description: 'What "new" makes an id of: "number", the next free one, or "slug", words of a-z and 0-9 joined by hyphens, such as rotate-tokens.',
        },
      },
    },
    status: {
      type: 'object',
      properties: {
        field: { type: 'string', nullable: true, description: 'Front-matter key holding the status; null uses location only.' },
        draft: { type: 'string', nullable: true, description: 'The word for a brief still being written, or null.' },
        active: { type: 'string', minLength: 1, description: 'The word for a live brief.' },
        deferred: {
          type: 'string',
          nullable: true,
          description: 'The word for a live brief put off until the event its "trigger" names, or null. A deferred brief is never ready and runs in no wave.',
        },
        archived: { type: 'string', minLength: 1, description: 'The word for an archived brief.' },
      },
    },
    sections: { type: 'array', items: SECTION, description: 'Sections every live brief carries.' },
    sectionOrder: { type: 'boolean', description: 'Sections must appear in the order listed.' },
    types: {
      type: 'map',
      description: 'Brief types, each with the sections it adds.',
      values: { type: 'object', properties: { sections: { type: 'array', items: SECTION } } },
    },
    placeholders: { ...STRINGS, description: 'Words that mark a section as unwritten.' },
    fields: { ...STRINGS, description: 'Front-matter keys this repository uses beyond the built-in ones.' },
    archiving: {
      type: 'object',
      properties: {
        tasks: {
          type: 'anyOf',
          description: '"all", or the sections whose task items must be closed before archiving.',
          options: [{ type: 'string', enum: ['all'] }, STRINGS],
        },
        dispositions: { ...STRINGS, description: 'Text under an open box that closes it without a tick.' },
        banner: {
          type: 'array',
          items: { type: 'string' },
          description: 'Lines of the frozen banner; a line with an empty {placeholder} is left out, and an empty line separates paragraphs.',
        },
        rewriteLinks: { type: 'boolean', description: 'Rewrite relative links so they resolve from the new directory.' },
        freeze: { type: 'boolean', description: 'Record a content hash so later edits are caught.' },
        base: { type: 'string', nullable: true, description: 'Branch the diff is measured from, such as "main".' },
      },
    },
    claims: {
      type: 'object',
      properties: {
        labels: {
          type: 'map',
          values: { type: 'string', enum: ['done', 'open'] },
          description: 'Each label a claim is written with, as spec-guard and spec-graph read them, and whether it says the work is "done" or still "open": a brief archives once each claim it raises carries a "done" label.',
        },
      },
    },
    registers: {
      type: 'object',
      properties: {
        settled: { ...STRINGS, description: 'The register statuses that settle a row, such as "decided" and "done": a live brief waits on no row it awaits whose status is another.' },
      },
    },
    rules: { type: 'map', values: SEVERITY, description: 'Severity per rule id.' },
    plugins: {
      type: 'array',
      description: 'Modules that contribute rules.',
      items: {
        type: 'anyOf',
        options: [
          { type: 'string', minLength: 1 },
          {
            type: 'object',
            required: ['module'],
            properties: { module: { type: 'string', minLength: 1 }, options: { type: 'any' } },
          },
        ],
      },
    },
  },
};

function section(name: string, extra: Partial<Omit<SectionRule, 'name'>> = {}): SectionRule {
  return { name, aliases: [], mustContain: [], checklist: false, optional: false, ...extra };
}

export const DEFAULT_CONFIG: Config = {
  briefs: 'briefs',
  archive: 'briefs/archive',
  files: '[0-9]*.md',
  exclude: [],
  template: null,
  id: { source: 'filename', separator: '_', digits: 3, style: 'number' },
  status: { field: 'status', draft: 'draft', active: 'active', deferred: 'deferred', archived: 'archived' },
  sections: [
    section('Intent', {
      aliases: ["Commander's Intent", 'Mission', 'Objective'],
      hint: 'The state of the tree when this round is done, and why it matters. One paragraph.',
    }),
    section('Negative Scope', {
      aliases: ['Out of Scope', 'Non-Goals', 'Not in Scope', 'What this round is NOT', 'What this brief does NOT do'],
      hint: 'What this round must not do, even where it would look helpful.',
    }),
    section('Not Empowered', {
      aliases: ['Non-Empowerment', 'Non-Empowerment List'],
      optional: true,
      hint: 'Files, interfaces and decisions this round may not change.',
    }),
    section('Invariants', {
      aliases: ['Invariant Checklist', 'Definition of Done'],
      checklist: true,
      hint: 'Checks that must hold before the round is called done, each one a task item.',
    }),
  ],
  sectionOrder: false,
  types: {
    feature: [section('Acceptance Criteria', { checklist: true, hint: 'What a reviewer checks to accept the result, each one a task item.' })],
    defect: [
      section('The Defect, Measured', {
        aliases: ['Reproduction'],
        hint: 'How to reproduce the defect, and the measurement that shows it.',
      }),
    ],
    refactor: [],
    chore: [],
  },
  placeholders: ['TBD', 'TBA', 'TODO', 'FIXME', 'XXX', '???', '...', '\u2026'],
  fields: [],
  archiving: {
    tasks: 'all',
    dispositions: ['**Delegated', '**Accepted debt', '**Rejected'],
    banner: [
      '**Archived {date}.**',
      '{summary}',
      'Merged in pull request {pr}.',
      'Recorded at commit `{commit}`: {diffstat}.',
      '{links}',
      'The body below describes the tree before execution and is not maintained.',
    ],
    rewriteLinks: true,
    freeze: true,
    base: null,
  },
  claims: { labels: {} },
  registers: { settled: [] },
  rules: {},
  plugins: [],
};

/**
 * What a section, a plugin and a configuration hold once `CONFIG_SCHEMA` has
 * passed them. Each is cast once, on the name its keys are read from: a key
 * read under an `as` of its own is a key no mutant is made of, and no test
 * was held to its being read at all (ADR-0009, amended 2026-10-12).
 */
interface RawSection {
  readonly name: string;
  readonly aliases?: string[];
  readonly mustContain?: string[];
  readonly checklist?: boolean;
  readonly optional?: boolean;
  readonly hint?: string;
}

interface RawPlugin {
  readonly module: string;
  readonly options?: unknown;
}

interface RawConfig {
  /** The objects that merge over their defaults are read by a name held in a variable. */
  readonly [key: string]: unknown;
  readonly briefs?: string;
  readonly archive?: string;
  readonly files?: string;
  readonly exclude?: string[];
  readonly template?: string | null;
  readonly sections?: unknown[];
  readonly sectionOrder?: boolean;
  readonly types?: Record<string, { readonly sections?: unknown[] }>;
  readonly placeholders?: string[];
  readonly fields?: string[];
  readonly rules?: Record<string, SeveritySetting>;
  readonly plugins?: unknown[];
}

function sectionFrom(raw: unknown): SectionRule {
  if (typeof raw === 'string') return section(raw);
  const r = raw as RawSection;
  return section(r['name'], {
    aliases: r['aliases'] ?? [],
    mustContain: r['mustContain'] ?? [],
    checklist: r['checklist'] ?? false,
    optional: r['optional'] ?? false,
    hint: r['hint'],
  });
}

function pluginFrom(raw: unknown): PluginReference {
  if (typeof raw === 'string') return { module: raw, options: undefined };
  const r = raw as RawPlugin;
  return { module: r['module'], options: r['options'] };
}

export class ConfigError extends Error {
  readonly problems: readonly string[];

  constructor(file: string, problems: readonly string[]) {
    super(`${file}: ${problems.join('; ')}`);
    this.name = 'ConfigError';
    this.problems = problems;
  }
}

/**
 * Builds a configuration from parsed JSON. Objects merge one level deep over
 * the defaults; lists and `types` replace them, because a repository that
 * names its own sections means those sections and not the defaults as well.
 */
export function resolveConfig(raw: unknown, file = 'configuration'): Config {
  const problems = validate(CONFIG_SCHEMA, raw);
  if (problems.length > 0) throw new ConfigError(file, problems);
  const r = raw as RawConfig;
  const d = DEFAULT_CONFIG;
  const merged = <T extends object>(key: string, base: T): T => ({ ...base, ...((r[key] as Partial<T>) ?? {}) });
  const archiving = merged('archiving', d.archiving);
  const config: Config = {
    briefs: r['briefs'] ?? d.briefs,
    archive: r['archive'] ?? (r['briefs'] === undefined ? d.archive : `${r['briefs']}/archive`),
    files: r['files'] ?? d.files,
    exclude: r['exclude'] ?? d.exclude,
    template: r['template'] === undefined ? d.template : r['template'],
    id: merged('id', d.id),
    status: merged('status', d.status),
    sections: r['sections'] === undefined ? d.sections : r['sections'].map(sectionFrom),
    sectionOrder: r['sectionOrder'] ?? d.sectionOrder,
    types:
      r['types'] === undefined
        ? d.types
        : Object.fromEntries(
            Object.entries(r['types']).map(([name, type]) => [
              name,
              (type['sections'] ?? []).map(sectionFrom),
            ]),
          ),
    placeholders: r['placeholders'] ?? d.placeholders,
    fields: r['fields'] ?? d.fields,
    archiving,
    claims: merged('claims', d.claims),
    registers: merged('registers', d.registers),
    rules: { ...d.rules, ...Object.fromEntries(Object.entries(r['rules'] ?? {}).map(([id, written]) => [id, severityNamed(written)])) },
    plugins: (r['plugins'] ?? []).map(pluginFrom),
  };
  const semantic = checkConfig(config);
  if (semantic.length > 0) throw new ConfigError(file, semantic);
  return config;
}

/**
 * The sections a brief type adds, or `undefined` for a type the configuration
 * does not define. Its own keys only: every object answers to `constructor`
 * and `toString`, and a brief may say either.
 */
export function typeSections(config: Config, type: string): readonly SectionRule[] | undefined {
  return Object.hasOwn(config.types, type) ? config.types[type] : undefined;
}

/** The status words a repository uses, in lifecycle order. */
export function statusWords(config: Config): string[] {
  const { draft, active, deferred, archived } = config.status;
  return [draft, active, deferred, archived].filter((w) => w !== null);
}

/**
 * The first character of a separator that a slug can hold, or undefined. An
 * id is read from a file name up to its first separator, so a separator a
 * slug can hold would end a slug's id inside it: `rotate-tokens.md` under
 * "-" is the brief "rotate". Any such character is refused, not only one
 * that does cut a slug, so the question stays one of characters. Each is
 * asked of spec-core's grammar, which holds a slug's characters, between
 * two letters of a slug of two words.
 */
function slugHeld(separator: string): string | undefined {
  return [...separator].find((character) => isSlug(`a${character}a-a`));
}

/** What the schema cannot say: relationships between values. */
function checkConfig(config: Config): string[] {
  const problems: string[] = [];
  const inside = (key: string, path: string): string | null => {
    try {
      return normalisePath(path);
    } catch {
      problems.push(`"${key}" must be a directory inside the repository, not "${path}"`);
      return null;
    }
  };
  const briefs = inside('briefs', config.briefs);
  const archive = inside('archive', config.archive);
  if (briefs !== null && briefs === archive) problems.push('"briefs" and "archive" must be different directories');
  // Named by the statuses that share a word: a 0.1 configuration that spelt
  // another status "deferred" meets the default for the new one here.
  const sharing = new Map<string, { word: string; keys: string[] }>();
  for (const key of literal(['draft', 'active', 'deferred', 'archived'])) {
    const word = config.status[key];
    if (word === null) continue;
    const group = sharing.get(word.toLowerCase()) ?? { word, keys: [] };
    group.keys.push(key);
    sharing.set(word.toLowerCase(), group);
  }
  for (const { word, keys } of sharing.values()) {
    if (keys.length < 2) continue;
    const orNull = keys.includes('deferred') ? ', or set "status.deferred" to null where no work is deferred' : '';
    problems.push(`the status words must differ: "${word}" is the word for ${inWords(keys)}; give ${keys.length === 2 ? 'one of them' : 'all but one'} another word${orNull}`);
  }
  // A pattern that does not parse would match nothing, and a run over no briefs reads as clean.
  for (const [key, pattern] of literal([['files', config.files], ...config.exclude.map((e) => literal(['exclude', e]))])) {
    const parsed = parseGlob(pattern);
    if (!parsed.ok) problems.push(`"${key}" pattern "${pattern}": ${parsed.error}`);
  }
  // An unknown hole is never filled, and a line with an unfilled hole is left
  // out: a misspelt placeholder would silently drop its whole line.
  for (const line of config.archiving.banner) {
    for (const hole of templateHoles(line)) {
      if (!BANNER_PLACEHOLDERS.includes(hole)) {
        problems.push(`"archiving.banner" uses {${hole}}; the placeholders are ${BANNER_PLACEHOLDERS.map((p) => `{${p}}`).join(', ')}`);
      }
    }
  }
  const held = slugHeld(config.id.separator);
  if (config.id.style === 'slug' && config.id.source === 'filename' && held !== undefined) {
    problems.push(
      `"id.separator" is "${config.id.separator}", and "${held}" can stand in a slug: under "id.style": "slug" an id is read from a file name up to its first separator, so a slug could be cut short, as "-" cuts rotate-tokens.md to "rotate"; use "_", the default, or a separator with no letter a-z, digit or hyphen in it`,
    );
  }
  // A row's status is read by the word it opens with, so a status of two
  // words, one with a colon in it or one with a space around it would settle
  // no row.
  for (const status of config.registers.settled) {
    if (statusWord(status) !== status.toLowerCase()) {
      problems.push(`"registers.settled" holds "${status}", which is not one word: a row's status is read by the word it opens with`);
    }
  }
  return problems;
}

/** Parses the text of a configuration file. */
export function parseConfig(text: string, file: string): Config {
  let raw: unknown;
  try {
    raw = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch (error) {
    // The parser quotes what it could not read. A line break quoted from the
    // file made this refusal two lines, and any other control character was
    // handed to the terminal: each is written as its escape.
    const said = (error as Error).message.replace(/[\u0000-\u001f\u007f-\u009f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
    throw new ConfigError(file, [`is not valid JSON (${said})`]);
  }
  return resolveConfig(raw, file);
}

/**
 * The configuration file for a directory: the nearest one at or above it.
 * `exists` is injected so discovery needs no filesystem of its own.
 */
export async function locateConfig(
  start: string,
  exists: (path: string) => Promise<boolean>,
): Promise<string | undefined> {
  let directory = start;
  // Each pass moves one directory up, and no path is 256 deep: the bound is
  // never met, however it is counted. It is there so that the loop ends by
  // construction.
  for (let depth = 0; depth < 256; depth += 1) {
    const found: string[] = [];
    for (const name of CONFIG_FILES) {
      const candidate = join(directory, name);
      if (await exists(candidate)) found.push(candidate);
    }
    if (found.length > 1) {
      throw new ConfigError(directory, [`holds both ${CONFIG_FILES.join(' and ')}; keep one`]);
    }
    if (found[0] !== undefined) return found[0];
    const parent = dirname(directory);
    // The root is its own parent. Left to the bound, every pass after this one would ask the root again and hear the same.
    if (parent === directory) return undefined;
    directory = parent;
  }
  /* v8 ignore next -- no path is 256 directories deep; the bound exists so the loop ends by construction. */
  return undefined;
}

/** The JSON Schema published as `schema.json`. */
export function configJsonSchema(): Record<string, unknown> {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: SCHEMA_URL,
    title: 'spec-brief configuration',
    ...toJsonSchema(CONFIG_SCHEMA),
  };
}

/** The configuration `init` writes: every default spelled out, so it can be edited rather than looked up. */
export function initialConfig(briefs: string, archive: string): Record<string, unknown> {
  const d = DEFAULT_CONFIG;
  // What the default sections say, and no more: each has a hint, and none
  // requires text. A default that comes to say more fails the test that this
  // file means the defaults.
  const sectionJson = (s: SectionRule): unknown => {
    const out: Record<string, unknown> = { name: s.name };
    if (s.aliases.length > 0) out['aliases'] = s.aliases;
    if (s.checklist) out['checklist'] = true;
    if (s.optional) out['optional'] = true;
    out['hint'] = s.hint;
    return out;
  };
  return {
    $schema: SCHEMA_PATH,
    briefs,
    archive,
    files: d.files,
    exclude: d.exclude,
    template: d.template,
    // The default style is left out: 0.16 refuses a key it does not know,
    // and a file this writes is shared with whoever runs an older release.
    id: { source: d.id.source, separator: d.id.separator, digits: d.id.digits },
    status: d.status,
    sections: d.sections.map(sectionJson),
    sectionOrder: d.sectionOrder,
    types: Object.fromEntries(Object.entries(d.types).map(([k, v]) => [k, { sections: v.map(sectionJson) }])),
    placeholders: d.placeholders,
    fields: d.fields,
    archiving: {
      tasks: d.archiving.tasks,
      dispositions: d.archiving.dispositions,
      banner: d.archiving.banner,
      rewriteLinks: d.archiving.rewriteLinks,
      freeze: d.archiving.freeze,
      base: d.archiving.base,
    },
    claims: d.claims,
    registers: d.registers,
    rules: d.rules,
    plugins: d.plugins,
  };
}
