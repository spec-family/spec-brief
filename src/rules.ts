/**
 * The built-in rules. Each is a pure function of one brief and the corpus
 * around it, and returns what it found with 1-based lines.
 *
 * Structure is checked on live briefs only. An archived brief is a frozen
 * record of the tree before a round, and holding it to today's schema would
 * ask somebody to edit what must not be edited; the rules that do reach the
 * archive are about identity and the freeze itself.
 */

import { BUILT_IN_FIELDS, type Brief, knownFields, lineOfField } from './brief.js';
import { type Config, type SectionRule, statusWords, typeSections } from './config.js';
import { type Corpus, cycleSubject, dependencyCycles, duplicateIds, idKey, idPrefixes, type IdPrefix, resolveDependency } from './corpus.js';
import { findEntry, keyName } from './frontmatter.js';
import { integrityOf } from './integrity.js';
import { literal } from './literal.js';
import { type Glob, hasExtension, held, isGlobSyntax, matchesAny, matchGlob, parseGlob, readingIn, treeOf, WITNESS_BUDGET, writtenAlternatives } from './glob.js';
import { hasContent, type Section } from './markdown.js';
import { closest } from './schema.js';
import { contradictions, patternsOf, scopeOf, type ScopePattern } from './scope.js';
import { claimLabel, lookUp, type Reference, type ReferenceField, rowStatus, statusWord } from './references.js';
import { inWords, labelMatches, shown } from './text.js';
import { namesAnEvent } from './trigger.js';
import type { Severity, SeveritySetting } from './types.js';

export interface RuleResult {
  /** 1-based. */
  readonly line: number;
  readonly message: string;
  readonly hint?: string | undefined;
  /** Lower than the rule's severity for this one finding, as a draft's unwritten sections are. */
  readonly severity?: Severity | undefined;
  /** What the finding is about, where the rule can report more than one thing in a brief: a finding's `subject`. */
  readonly subject?: string | undefined;
}

export interface RuleContext {
  readonly brief: Brief;
  readonly corpus: Corpus;
  readonly config: Config;
  /** The files git sees, or every file without git; `null` when unknown. A rule that needs them stays quiet without them. */
  readonly repoFiles: readonly string[] | null;
  /**
   * The documents the live briefs name, by repository path, `null` for one
   * that is not a file there; a rule says nothing of one it was not given.
   */
  readonly documents: ReadonlyMap<string, string | null>;
  /** Analyses computed once per run and shared by every brief. */
  readonly shared: SharedAnalysis;
  /** A plugin's options from the configuration. */
  readonly options?: unknown;
}

/** What a rule is called, how loud it is by default, and what it checks. */
export interface RuleInfo {
  readonly id: string;
  readonly severity: SeveritySetting;
  readonly description: string;
}

export interface Rule extends RuleInfo {
  check(context: RuleContext): readonly RuleResult[] | Promise<readonly RuleResult[]>;
}

export interface SharedAnalysis {
  readonly cycles: readonly (readonly Brief[])[];
  readonly duplicates: ReadonlyMap<string, readonly Brief[]>;
  /** Each brief whose id is another's cut where a branch's id can end, or is cut to one, with those others. */
  readonly prefixes: ReadonlyMap<Brief, readonly IdPrefix<Brief>[]>;
}

export function analyse(corpus: Corpus): SharedAnalysis {
  return { cycles: dependencyCycles(corpus), duplicates: duplicateIds(corpus), prefixes: idPrefixes(corpus.briefs) };
}

/**
 * What `id-prefix` says of an id beside another's, and `new` of an id it
 * refuses for it: which is the cut, the character the longer is cut before,
 * and the whole id, which a branch is named for and which names the other.
 * Each id is shown as `shown` cuts it: one declared in front matter has
 * no bound. A character other than a hyphen is quoted as JSON quotes it, so
 * that a quote or a tab cannot pass for the message's own.
 */
export function idPrefixProblem(
  id: string,
  other: { readonly id: string; readonly file: string },
  cut: { readonly otherIsCut: boolean; readonly before: string },
): { readonly message: string; readonly whole: string; readonly before: string } {
  const [mine, theirs] = [shown(id), shown(other.id)];
  const before = cut.before === '-' ? 'a hyphen' : JSON.stringify(cut.before);
  return cut.otherIsCut
    ? { message: `the id "${mine}" cut before ${before} is "${theirs}", ${other.file}'s id`, whole: mine, before }
    : { message: `the id "${mine}" is "${theirs}", ${other.file}'s id, cut before ${before}`, whole: theirs, before };
}

const at = (line0: number): number => line0 + 1;

/** The sections a brief must carry: the configured ones, then its type's. */
export function sectionRules(brief: Brief, config: Config): SectionRule[] {
  const typed = brief.type === null ? [] : (typeSections(config, brief.type) ?? []);
  return [...config.sections, ...typed];
}

/** The headings that fill a section rule. */
export function sectionsFilling(brief: Brief, rule: SectionRule): Section[] {
  const names = [rule.name, ...rule.aliases];
  return brief.sections.filter((s) => names.some((name) => labelMatches(s.heading.text, name)));
}

/** A section's own lines that carry content: comments dropped, sub-headings not counted. */
function contentLines(brief: Brief, section: Section): number[] {
  const headingLines = new Set(brief.scan.headings.map((h) => h.line));
  const lines: number[] = [];
  for (let i = section.heading.line + 1; i < section.end; i += 1) {
    if (!headingLines.has(i) && hasContent(brief.scan.prose[i] as string)) lines.push(i);
  }
  return lines;
}

/** Whether `text` is the placeholder `word`, alone or with the stops that end a sentence: `TBD`, `TBD.`, `TBD?!`. */
function onlyPlaceholder(text: string, word: string): boolean {
  return text.startsWith(word) && /^[.!?;\u2026]*$/.test(text.slice(word.length));
}

function isPlaceholder(line: string, placeholders: readonly string[]): boolean {
  // A box is one where the item's text starts; the space after it goes with the trim.
  const text = line
    .replace(/^\s*(?:[-*+]|\d{1,9}[.)])\s+/, '')
    .replace(/^\[[ xX]\]/, '')
    .replace(/[*_]/g, '')
    .trim();
  if (text === '') return true;
  const lower = text.toLowerCase();
  return placeholders.some((p) => {
    const word = p.toLowerCase();
    // A space, a colon or an em dash, after a stop or not, introduces a note on
    // the placeholder: `TBD: ask the vendor`, `TBD. Ask the vendor.`, `TBD - later`.
    // A stop or a hyphen that goes on into a word, `TODO.md`, `TODO-driven`,
    // is part of that word. An em dash joins no words, so none is made across it.
    return lower.startsWith(word) && /^[.!?;\u2026\-]*(?:$|[\s:\u2014])/.test(lower.slice(word.length));
  });
}

/** Completeness findings on a draft are reminders, not failures. */
function leniency(brief: Brief): Severity | undefined {
  return brief.status === 'draft' ? 'warning' : undefined;
}

function live(check: (context: RuleContext) => RuleResult[]): (context: RuleContext) => RuleResult[] {
  return (context) => (context.brief.phase === 'live' ? check(context) : []);
}

const SCOPE_FIELDS = literal(['affectedFiles', 'protectedFiles']);

/** What the encoding rule found: a problem with the file as a whole, or a line. */
export interface EncodingProblem {
  /** 0-based. */
  readonly line: number;
  /** Nothing of the file was read as written: every other finding on it is noise. */
  readonly whole: boolean;
  readonly message: string;
  readonly hint: string;
}

/**
 * Text spec-brief cannot read as it was meant: UTF-16, which decoded as
 * UTF-8 has a NUL beside every ASCII character, and lines ended by a carriage
 * return alone. Either leaves the front matter unread, and the brief was
 * reported as missing every section and its status, which sent the reader to
 * fix what was never wrong. A lone CR among LF lines leaves the file read,
 * but joins two of its lines into one: in the front matter, a field vanishes
 * into the value before it.
 */
export function encodingProblems(brief: Brief): EncodingProblem[] {
  if (brief.text.includes('\u0000')) {
    return [
      {
        line: 0,
        whole: true,
        message: 'holds NUL characters, as UTF-16 text does; spec-brief reads UTF-8, so nothing in the brief was read',
        hint: 'save the brief as UTF-8; Windows PowerShell 5.1 writes UTF-16 with ">" and Out-File unless told -Encoding utf8',
      },
    ];
  }
  if (!brief.text.includes('\r')) return [];
  if (!brief.text.includes('\n')) {
    return [
      {
        line: 0,
        whole: true,
        message: 'ends its lines with a carriage return (CR) alone, which spec-brief does not read as a line break, so the brief was read as one line',
        hint: 'save the brief with LF or CRLF line endings',
      },
    ];
  }
  // A CR before an LF ended its line, and the lines were split there.
  const lines = brief.lines.flatMap((line, i) => (line.includes('\r') ? [i] : []));
  if (lines.length === 0) return [];
  const first = lines[0]!;
  const more = lines.length - 1;
  return [
    {
      line: first,
      whole: false,
      message: `holds a carriage return (CR) with no line feed after it, which spec-brief reads as a space, not a line break${more === 0 ? '' : `; ${more} more line(s) do too`}`,
      hint: 'end every line with LF or CRLF',
    },
  ];
}

/**
 * The front-matter key a reading rule's finding is about, as spec-brief or
 * the configuration spells it, or `null` for the file or the block as a
 * whole: the text, a block never closed, TOML, a line that is no key.
 */
export function problemField(rule: string, brief: Brief, config: Config, result: RuleResult): string | null {
  // Both rules name what they are about by the field first: `field` by the
  // field alone, `glob` by the field, a colon and the pattern.
  if (rule === 'field' || rule === 'glob') return result.subject!.split(':')[0]!;
  if (rule !== 'front-matter') return null;
  // A front-matter finding is of a block, so there is one.
  const entry = brief.frontMatter!.entries.find((e) => e.line === result.line - 1);
  if (entry === undefined) return null;
  const names = [...BUILT_IN_FIELDS, ...config.fields];
  if (config.status.field !== null) names.push(config.status.field);
  return names.find((name) => keyName(name) === entry.name) ?? entry.key;
}

/** Whether a 0-based line is in the front matter, or where a block would have opened. */
export function inFrontMatter(brief: Brief, line: number): boolean {
  const block = brief.frontMatter;
  return line === 0 || (block !== null && (block.close === -1 || line <= block.close));
}

const quoted =(items: readonly string[]): string => inWords(items.map((item) => `"${item}"`));

/** Alternatives, each quoted: `"decided" or "done"`. */
const either = (items: readonly string[]): string => items.map((item) => `"${item}"`).join(' or ');

/**
 * The entries of `raises` or `awaits` that name a document read, each with
 * its text. An entry that is not `path#name`, that leaves the repository or
 * that names no file is reported into `found` instead; one whose document
 * was not read is passed over, since nothing can be said of it.
 */
function documentsOf(brief: Brief, field: ReferenceField, documents: ReadonlyMap<string, string | null>, found: RuleResult[]): { written: string; reference: Reference; text: string }[] {
  const line = at(lineOfField(brief, field));
  const out: { written: string; reference: Reference; text: string }[] = [];
  for (const written of brief[field]) {
    const named = lookUp(written, documents);
    if (named === null) continue;
    if (named.kind === 'unwritten') {
      found.push({ line, message: `"${written}" in ${field} is not a document and a name`, subject: written, hint: 'write it "path#name", the path from the repository root, such as "spec/refunds.md#refund-limit"' });
    } else if (named.kind === 'outside') {
      found.push({ line, message: `"${written}" in ${field} names a document outside the repository`, subject: written, hint: 'name a document by its path from the repository root' });
    } else if (named.kind === 'missing') {
      found.push({ line, message: `"${written}" in ${field} names ${named.reference.path}, which is not a file here`, subject: written, severity: leniency(brief), hint: 'check the path, written from the repository root' });
    } else {
      out.push({ written, reference: named.reference, text: named.text });
    }
  }
  return out;
}

/**
 * The paths a pattern names with no glob syntax that the tree does not hold
 * and whose names carry no extension. The tree reads each as a file, and the
 * spelling cannot say whether a directory was meant.
 */
export function unheldLiterals(glob: Glob, files: readonly string[]): string[] {
  const tree = treeOf(files);
  return glob.literals
    .map((literal) => literal.path)
    .filter((path) => held(tree, path) === null && !hasExtension(path.slice(path.lastIndexOf('/') + 1)));
}

/**
 * What to write for a directory where a pattern names paths the tree reads as
 * files, built from the pattern as written, as spec-core builds its own
 * advice: the pattern with a `/` ending each alternative that names one, since
 * a trailing `/` inside braces says directory as it does alone, or each such
 * alternative in an entry of its own (ADR-0005, amended 2026-09-29). Where
 * more of the pattern follows braces, `{a,b}/new`, no `/` written inside them
 * ends one alternative alone, so an entry of its own is the advice; and an
 * alternative the reader refuses as an entry, one opening with `!`, is left as
 * written. The reader trims every list item, so the pattern is as meant.
 */
function directoryAdvice(pattern: string, paths: readonly string[]): string {
  const alternatives = writtenAlternatives(pattern) ?? [];
  const named = alternatives.filter(({ written }) => {
    const parsed = parseGlob(written);
    return parsed.ok && parsed.glob.literals.some((literal) => paths.includes(literal.path));
  });
  const entries = (named.length === 0 ? paths : named.map(({ written }) => written)).map((entry) => `${entry}/`);
  const one = entries.length === 1;
  const kind = one ? 'a directory' : 'directories';
  const own = one ? 'an entry of its own' : 'entries of their own';
  if (named.length === 0) return `write ${quoted(entries)} for ${kind}, in ${own}`;
  if (alternatives.length === 1) return `write ${quoted(entries)} for ${kind}`;
  let slashed = '';
  let from = 0;
  for (const { end } of named) {
    slashed += `${pattern.slice(from, end)}/`;
    from = end;
  }
  return `write "${slashed}${pattern.slice(from)}" for ${kind}, or ${quoted(entries)} in ${own}`;
}

/** The parts of a pattern between its commas, outside braces, trimmed; one part where it has no such comma. */
function commaParts(pattern: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (const [i, ch] of pattern.split('').entries()) {
    if (ch === '{') depth += 1;
    else if (ch === '}' && depth > 0) depth -= 1;
    else if (ch === ',' && depth === 0) {
      parts.push(pattern.slice(from, i).trim());
      from = i + 1;
    }
  }
  return [...parts, pattern.slice(from).trim()];
}

/** How a scope pattern that matches nothing was probably meant, as `glob-mistyped` reports it. */
export type Mistyping = { readonly files: readonly string[] } | { readonly parts: readonly string[] };

/**
 * Whether a pattern that matches no file of the tree was mistyped: it
 * matches files when case is ignored, as `src/Loans.js` matches
 * `src/loans.js`, or it holds a comma outside braces, as a list written as
 * one value does: `protectedFiles: "src/a.ts, src/b.ts"`. Either way it
 * scopes nothing, and in `protectedFiles` that protects nothing. A pattern
 * that matches a file is never mistyped: it was written as the tree spells
 * it, whatever else the tree holds.
 */
export function mistyping(pattern: string, glob: Glob, files: readonly string[]): Mistyping | null {
  if (matchesAny(glob, files)) return null;
  const lowered = parseGlob(pattern.toLowerCase(), { literal: 'either' });
  if (lowered.ok) {
    const matched = files.filter((file) => matchGlob(lowered.glob, file.toLowerCase()));
    if (matched.length > 0) return { files: matched };
  }
  const parts = commaParts(pattern);
  return parts.length > 1 ? { parts } : null;
}

/** The patterns of a field that match nothing and were mistyped, each with how. */
function mistyped(brief: Brief, field: (typeof SCOPE_FIELDS)[number], files: readonly string[]): { readonly pattern: string; readonly how: Mistyping }[] {
  return patternsOf(brief[field], readingIn(files)).flatMap(({ pattern, glob }) => {
    const how = mistyping(pattern, glob, files);
    return how === null ? [] : [{ pattern, how }];
  });
}

/**
 * Affected patterns a brief's own protections cover entirely: one error for
 * all of them, and a warning for those the search could not decide.
 */
export function scopeContradiction(brief: Brief, repoFiles: readonly string[] | null, budget: number = WITNESS_BUDGET): RuleResult[] {
  const { covered, undecided } = contradictions(scopeOf(brief, readingIn(repoFiles)), budget);
  const line = at(lineOfField(brief, 'protectedFiles'));
  const results: RuleResult[] = [];
  if (covered.length > 0) {
    const one = covered.length === 1;
    results.push({
      line,
      message: `${quoted(covered)} in affectedFiles ${one ? 'is' : 'are'} entirely protected, so nothing of ${one ? 'it' : 'them'} is writable`,
      hint: `drop ${one ? 'it' : 'them'} from affectedFiles, or narrow protectedFiles so that some of ${one ? 'it' : 'each'} is writable`,
      subject: 'covered',
    });
  }
  if (undecided.length > 0) {
    results.push({
      line,
      message: `whether ${quoted(undecided)} in affectedFiles ${undecided.length === 1 ? 'is' : 'are'} entirely protected is undecided: the search met its budget`,
      hint: 'simplify the patterns until the question can be answered',
      severity: 'warning',
      subject: 'undecided',
    });
  }
  return results;
}

export const RULES: readonly Rule[] = [
  {
    id: 'encoding',
    severity: 'error',
    description: 'A brief is UTF-8 text with lines ended by LF or CRLF.',
    // A line with a lone CR is still read, so it is a warning: the rule is
    // new, and a brief that passed before it keeps passing. A brief none of
    // which was read failed before it on every section it seemed to lack.
    check: ({ brief }) =>
      encodingProblems(brief).map(
        (p): RuleResult => ({ line: at(p.line), message: p.message, hint: p.hint, severity: p.whole ? undefined : 'warning' }),
      ),
  },
  {
    id: 'front-matter',
    severity: 'error',
    description: 'Front matter parses, with no duplicate keys and no YAML beyond the supported subset.',
    check: ({ brief }) =>
      (brief.frontMatter?.problems ?? []).map((p) => ({
        line: at(p.line),
        message: p.message,
        hint: 'front matter is flat "key: value" lines, with lists as [a, b] or "- item" lines',
      })),
  },
  {
    id: 'field',
    severity: 'error',
    description: 'Fields spec-brief reads hold values of the right shape.',
    check: ({ brief }) => brief.problems.map((p) => ({ line: at(p.line), message: p.message, subject: p.field })),
  },
  {
    id: 'unknown-field',
    severity: 'warning',
    description: 'Front-matter keys are ones spec-brief or the configuration knows.',
    check: ({ brief, config }) => {
      const known = knownFields(config);
      return (brief.frontMatter?.entries ?? [])
        .filter((entry) => !known.has(entry.name))
        .map((entry) => {
          const guess = closest(entry.key, BUILT_IN_FIELDS);
          return {
            line: at(entry.line),
            message: `"${entry.key}" is not a key spec-brief knows`,
            subject: entry.key,
            hint:
              guess === undefined
                ? `if the repository uses it, list it under "fields" in the configuration`
                : `did you mean "${guess}"? If not, list "${entry.key}" under "fields" in the configuration`,
          };
        });
    },
  },
  {
    id: 'status',
    severity: 'error',
    description: 'The status agrees with where the brief lives.',
    check: ({ brief, config }) => {
      const field = config.status.field;
      if (field === null) return [];
      const line = at(lineOfField(brief, field));
      const expected = brief.phase === 'archived' ? config.status.archived : config.status.active;
      if (brief.statusWord === null) {
        return [
          {
            line,
            message: `declares no "${field}"`,
            hint: `add "${field}: ${expected}" to the front matter`,
          },
        ];
      }
      if (brief.status === null) {
        const words = statusWords(config);
        return [
          {
            line,
            message: `"${brief.statusWord}" is not a status here`,
            hint: `use one of ${words.map((w) => `"${w}"`).join(', ')}`,
          },
        ];
      }
      if (brief.phase === 'live' && brief.status === 'archived') {
        return [
          {
            line,
            message: `is marked "${brief.statusWord}" but lives in ${config.briefs}/`,
            hint: `run "spec-brief archive ${brief.id ?? brief.name}", which moves it and writes its banner`,
          },
        ];
      }
      if (brief.phase === 'archived' && brief.status !== 'archived') {
        return [
          {
            line,
            message: `lives in ${config.archive}/ but is marked "${brief.statusWord}"`,
            hint: `run "spec-brief unarchive ${brief.id ?? brief.name}" to reopen it, or set "${field}: ${config.status.archived}"`,
          },
        ];
      }
      return [];
    },
  },
  {
    id: 'id',
    severity: 'error',
    description: 'Every brief has an id with no whitespace or slashes in it.',
    check: ({ brief, config }) => {
      if (brief.id === null) {
        return [
          {
            line: 1,
            message: config.id.source === 'frontmatter' ? 'declares no "id"' : 'has no id in its file name',
            hint: config.id.source === 'frontmatter' ? 'add "id: <id>" to the front matter' : undefined,
          },
        ];
      }
      if (/[\s/\\]/.test(brief.id)) return [{ line: 1, message: `the id "${brief.id}" contains whitespace or a slash` }];
      return [];
    },
  },
  {
    id: 'duplicate-id',
    severity: 'error',
    description: 'No two briefs share an id, live or archived.',
    check: ({ brief, shared, config }) => {
      // No group is keyed by a missing id, so this check is for the type alone.
      if (brief.id === null) return [];
      const group = shared.duplicates.get(idKey(brief.id));
      if (group === undefined || group[0] === brief) return [];
      return [
        {
          line: 1,
          message: `the id "${brief.id}" is also ${(group[0] as Brief).file}'s`,
          // A slug is not allocated, so there is no next one to give.
          hint: config.id.style === 'slug' ? 'give this brief a slug no other brief has' : 'ids are allocated once and never reused; give this brief the next free one',
        },
      ];
    },
  },
  {
    id: 'id-prefix',
    severity: 'error',
    description: 'No brief id is another cut where spec-harness ends an id it reads from a branch, live or archived: a branch named for "rotate-tokens" or "rotate.v2" names "rotate" too.',
    // Reported on both briefs: neither id is the newer by its shape, since a
    // slug holds no number to say which came first.
    check: ({ brief, shared }) =>
      (shared.prefixes.get(brief) ?? []).map((cut) => {
        // A brief is paired by its id, so both have one.
        const { message, whole, before } = idPrefixProblem(brief.id!, { id: cut.other.id!, file: cut.other.file }, cut);
        return {
          line: 1,
          message,
          hint: `a branch named for "${whole}" names the other brief to spec-harness, beside its own or in its place; give one of the two an id that is not the other cut before ${before}`,
          subject: cut.other.file,
        };
      }),
  },
  {
    id: 'title',
    severity: 'warning',
    description: 'A brief has a title: a "title" field or a level-one heading.',
    check: live(({ brief }) =>
      brief.title === null ? [{ line: at(brief.bodyStart), message: 'has no title', hint: 'start the body with "# <title>"' }] : [],
    ),
  },
  {
    id: 'unknown-type',
    severity: 'error',
    description: 'A declared type is one the configuration defines.',
    check: live(({ brief, config }) => {
      if (brief.type === null || typeSections(config, brief.type) !== undefined) return [];
      const names = Object.keys(config.types);
      return [
        {
          line: at(lineOfField(brief, 'type')),
          message: `"${brief.type}" is not a brief type here`,
          hint: names.length === 0 ? 'the configuration defines no types' : `use one of ${names.map((n) => `"${n}"`).join(', ')}`,
        },
      ];
    }),
  },
  {
    id: 'missing-section',
    severity: 'error',
    description: 'Every required section is present.',
    check: live(({ brief, config }) =>
      sectionRules(brief, config)
        .filter((rule) => !rule.optional && sectionsFilling(brief, rule).length === 0)
        .map((rule) => {
          const heading =
            rule.aliases.length === 0
              ? `add a "## ${rule.name}" heading`
              : `add a "## ${rule.name}" heading (also accepted: ${rule.aliases.map((a) => `"${a}"`).join(', ')})`;
          return {
            line: at(brief.bodyStart),
            message: `has no "${rule.name}" section`,
            subject: rule.name,
            hint: rule.hint === undefined ? heading : `${heading}. ${rule.hint}`,
          };
        }),
    ),
  },
  {
    id: 'duplicate-section',
    severity: 'warning',
    description: 'A section appears once.',
    check: live(({ brief, config }) =>
      sectionRules(brief, config).flatMap((rule) =>
        sectionsFilling(brief, rule)
          .slice(1)
          .map((s) => ({ line: at(s.heading.line), message: `a second "${rule.name}" section`, hint: 'merge the two', subject: rule.name })),
      ),
    ),
  },
  {
    id: 'empty-section',
    severity: 'error',
    description: 'A section carries content; a comment alone is not content.',
    check: live(({ brief, config }) =>
      sectionRules(brief, config).flatMap((rule) =>
        sectionsFilling(brief, rule)
          .slice(0, 1)
          .filter((s) => contentLines(brief, s).length === 0)
          .map((s) => ({
            line: at(s.heading.line),
            message: `the "${rule.name}" section is empty`,
            subject: rule.name,
            hint: rule.hint ?? 'write it; a comment alone is not content',
            severity: leniency(brief),
          })),
      ),
    ),
  },
  {
    id: 'placeholder',
    severity: 'error',
    description: 'A section says something: not only "TBD", "TODO" or an empty box.',
    check: live(({ brief, config }) =>
      sectionRules(brief, config).flatMap((rule) =>
        sectionsFilling(brief, rule)
          .slice(0, 1)
          .filter((s) => {
            const lines = contentLines(brief, s);
            return lines.length > 0 && lines.every((i) => isPlaceholder(brief.scan.prose[i] as string, config.placeholders));
          })
          .map((s) => ({
            line: at(s.heading.line),
            message: `the "${rule.name}" section holds only a placeholder`,
            subject: rule.name,
            hint: rule.hint ?? 'replace the placeholder with what the section must say',
            severity: leniency(brief),
          })),
      ),
    ),
  },
  {
    id: 'missing-checklist',
    severity: 'error',
    description: 'A checklist section holds at least one task item.',
    check: live(({ brief, config }) =>
      sectionRules(brief, config)
        .filter((rule) => rule.checklist)
        .flatMap((rule) =>
          sectionsFilling(brief, rule)
            .slice(0, 1)
            // Neither bound is a task's line: one is this heading, the other the next or the end of the brief.
            .filter((s) => !brief.tasks.some((t) => t.line > s.heading.line && t.line < s.end))
            .map((s) => ({
              line: at(s.heading.line),
              message: `the "${rule.name}" section has no "- [ ]" items`,
              subject: rule.name,
              hint: 'write each check as a task item, so it has a state that can be closed',
              severity: leniency(brief),
            })),
        ),
    ),
  },
  {
    id: 'must-contain',
    severity: 'error',
    description: 'A section contains the text the configuration requires of it.',
    check: live(({ brief, config }) =>
      sectionRules(brief, config).flatMap((rule) => {
        const section = sectionsFilling(brief, rule)[0];
        if (section === undefined) return [];
        const body = brief.scan.prose.slice(section.heading.line + 1, section.end).join('\n');
        return rule.mustContain
          .filter((text) => !body.includes(text))
          .map((text) => ({ line: at(section.heading.line), message: `the "${rule.name}" section must contain "${text}"`, subject: `${rule.name}: "${text}"` }));
      }),
    ),
  },
  {
    id: 'section-order',
    severity: 'error',
    description: 'Sections appear in the configured order, when the configuration asks for one.',
    check: live(({ brief, config }) => {
      if (!config.sectionOrder) return [];
      const placed = sectionRules(brief, config)
        .map((rule) => ({ rule, section: sectionsFilling(brief, rule)[0] }))
        .filter((p): p is { rule: SectionRule; section: Section } => p.section !== undefined);
      for (let i = 1; i < placed.length; i += 1) {
        const before = placed[i - 1]!;
        const current = placed[i] as { rule: SectionRule; section: Section };
        if (current.section.heading.line < before.section.heading.line) {
          return [
            {
              line: at(current.section.heading.line),
              message: `"${current.rule.name}" comes before "${before.rule.name}"`,
              hint: `the order is ${sectionRules(brief, config)
                .map((r) => r.name)
                .join(', ')}`,
            },
          ];
        }
      }
      return [];
    }),
  },
  {
    id: 'dependency',
    severity: 'error',
    description: 'Every dependency names another brief that exists.',
    check: live(({ brief, corpus }) =>
      brief.dependsOn.flatMap((dependency) => {
        const line = at(lineOfField(brief, 'dependsOn'));
        // A missing id is the key of no dependency, so the null check is for the type alone.
        if (brief.id !== null && idKey(dependency) === idKey(brief.id)) {
          return [{ line, message: 'depends on itself', subject: dependency }];
        }
        if (resolveDependency(corpus, dependency) === undefined) {
          return [{ line, message: `depends on "${dependency}", which is not a brief here`, subject: dependency }];
        }
        return [];
      }),
    ),
  },
  {
    id: 'dependency-cycle',
    severity: 'error',
    description: 'Dependencies between live briefs form no cycle.',
    check: live(({ brief, shared }) =>
      shared.cycles
        .filter((cycle) => cycle[0] === brief)
        .map((cycle) => ({
          line: at(lineOfField(brief, 'dependsOn')),
          message: `dependencies form a cycle: ${cycle.map((b) => b.id ?? b.name).join(' -> ')}`,
          subject: cycleSubject(cycle),
          hint: 'a cycle can never become ready; remove the dependency that is not real',
        })),
    ),
  },
  {
    id: 'wave-order',
    severity: 'error',
    description: 'A dependency that is still live runs in an earlier wave.',
    check: live(({ brief, corpus }) => {
      const wave = brief.wave;
      if (wave === null) return [];
      return brief.dependsOn.flatMap((dependency) => {
        const target = resolveDependency(corpus, dependency);
        // A self-dependency is reported once, by the dependency rule.
        if (target === undefined || target === brief || target.phase !== 'live' || target.wave === null || target.wave < wave) return [];
        return [
          {
            line: at(lineOfField(brief, 'dependsOn')),
            message: `depends on ${target.id ?? target.name}, which is in wave ${target.wave}, not before wave ${wave}`,
            subject: target.id ?? target.name,
            hint: `move this brief to a wave after ${target.wave}, or ${target.id ?? target.name} to one before ${wave}`,
          },
        ];
      });
    }),
  },
  {
    id: 'deferral-trigger',
    severity: 'error',
    description: 'A deferred brief names in "trigger" the observable event that brings it back, not a date.',
    check: live(({ brief, config }) => {
      // A trigger of the wrong shape is the field rule's finding.
      if (brief.status !== 'deferred' || brief.problems.some((p) => p.field === 'trigger')) return [];
      const example = 'such as "when the second tenant signs" or "when p95 exceeds 200 ms"';
      const trigger = brief.trigger?.trim() ?? '';
      if (trigger === '') {
        const declared = findEntry(brief.frontMatter, 'trigger') !== undefined;
        return [
          {
            line: at(lineOfField(brief, declared ? 'trigger' : (config.status.field as string))),
            message: 'is deferred and names no "trigger"',
            hint: `add "trigger: <the event that brings it back>", ${example}`,
          },
        ];
      }
      const line = at(lineOfField(brief, 'trigger'));
      const hint = `name what must happen before the work resumes, ${example}`;
      // A note after a placeholder is the event itself: `TBD: when the vendor answers`.
      if (config.placeholders.some((p) => onlyPlaceholder(trigger.toLowerCase(), p.toLowerCase()))) {
        return [{ line, message: `the trigger "${trigger}" is a placeholder, not an event`, hint }];
      }
      if (!namesAnEvent(trigger)) {
        return [{ line, message: `the trigger "${trigger}" is a date or a time, not an event`, hint: `${hint}; a date arrives whether or not the reason for the work has` }];
      }
      return [];
    }),
  },
  {
    id: 'raises',
    severity: 'error',
    description: 'Each claim a live brief raises is a claim in a document that exists, named by its @spec-item id.',
    check: live(({ brief, config, documents }) => {
      if (brief.raises.length === 0) return [];
      const line = at(lineOfField(brief, 'raises'));
      const labels = Object.keys(config.claims.labels);
      if (labels.length === 0) {
        return [
          {
            line,
            message: 'raises claims, and no claim labels are configured',
            hint: 'set "claims.labels" to the labels claims are written with, each "done" or "open", such as { "Implemented": "done", "Specified": "open" }',
          },
        ];
      }
      const found: RuleResult[] = [];
      for (const { written, reference, text } of documentsOf(brief, 'raises', documents, found)) {
        if (claimLabel(text, reference.name, labels) !== null) continue;
        found.push({
          line,
          message: `raises "${written}", and ${reference.path} has no claim named "${reference.name}"`,
          subject: written,
          severity: leniency(brief),
          hint: `write <!-- @spec-item id="${reference.name}" --> above the claim, a list item that opens with ${either(labels)} as code`,
        });
      }
      return found;
    }),
  },
  {
    id: 'awaits',
    severity: 'error',
    description: 'Each register row a live brief awaits exists, and is settled once the round has started.',
    check: live(({ brief, config, documents }) => {
      if (brief.awaits.length === 0) return [];
      const line = at(lineOfField(brief, 'awaits'));
      const settled = config.registers.settled;
      if (settled.length === 0) {
        return [
          {
            line,
            message: 'awaits register rows, and no settled statuses are configured',
            hint: 'set "registers.settled" to the statuses that settle a row, such as ["decided", "done"]',
          },
        ];
      }
      const words = settled.map((status) => status.toLowerCase());
      // A round that has not started may still wait: a draft, or deferred work.
      const waiting = brief.status === 'draft' || brief.status === 'deferred' ? 'warning' : undefined;
      const found: RuleResult[] = [];
      for (const { written, reference, text } of documentsOf(brief, 'awaits', documents, found)) {
        const status = rowStatus(text, reference.name);
        if (status === null) {
          found.push({
            line,
            message: `awaits "${written}", and ${reference.path} has no register row keyed "${reference.name}"`,
            subject: written,
            severity: leniency(brief),
            hint: 'a register is a table with a key column, such as "ID" or "Key", and a status column after it',
          });
          continue;
        }
        const word = statusWord(status);
        if (words.includes(word)) continue;
        found.push({
          line,
          message: word === '' ? `awaits "${written}", which has no status` : `awaits "${written}", which is "${word}"`,
          subject: written,
          severity: waiting,
          hint: `the round starts once the row is ${either(settled)}: settle it first, or keep this brief a draft until it is`,
        });
      }
      return found;
    }),
  },
  {
    id: 'glob',
    severity: 'error',
    description: 'Every scope pattern is a glob spec-brief can read.',
    check: live(({ brief }) =>
      SCOPE_FIELDS.flatMap((field) =>
        brief[field].flatMap((pattern) => {
          const parsed = parseGlob(pattern);
          if (parsed.ok) return [];
          return [
            {
              line: at(lineOfField(brief, field)),
              message: `"${pattern}" in ${field}: ${parsed.error}`,
              subject: `${field}: ${pattern}`,
              hint: 'a scope is a glob relative to the repository root: "src/auth/", "src/**/*.ts", "docs/{a,b}.md"',
            },
          ];
        }),
      ),
    ),
  },
  {
    id: 'scope-contradiction',
    severity: 'error',
    description: 'Something of every affected pattern is writable: no pattern lies wholly inside protectedFiles.',
    check: live(({ brief, repoFiles }) => scopeContradiction(brief, repoFiles)),
  },
  {
    id: 'empty-scope',
    severity: 'error',
    description: 'An active brief names the files its round writes.',
    check: live(({ brief }) => {
      // The field written and left empty, as `new` writes it to be filled: a
      // repository that writes no scopes at all is not told so on every
      // brief. A draft or deferred brief is not run yet, and a field that
      // could not be read is the field rule's finding.
      if (brief.status !== 'active' || findEntry(brief.frontMatter, 'affectedFiles') === undefined) return [];
      if (brief.affectedFiles.length > 0 || brief.problems.some((p) => p.field === 'affectedFiles')) return [];
      return [
        {
          line: at(lineOfField(brief, 'affectedFiles')),
          message: 'names no affectedFiles, so nothing bounds what its round writes, and no check can place it beside another brief',
          hint: 'list the files the round writes, as globs from the repository root: affectedFiles: [src/auth/**]',
        },
      ];
    }),
  },
  {
    id: 'glob-mistyped',
    severity: 'error',
    description: 'A scope pattern that matches nothing is not one that would match a file with its case ignored, nor a list written as one value.',
    check: live(({ brief, repoFiles }) => {
      if (repoFiles === null) return [];
      return SCOPE_FIELDS.flatMap((field) =>
        mistyped(brief, field, repoFiles).map(({ pattern, how }) => {
          const effect = field === 'protectedFiles' ? 'protects nothing' : 'puts nothing in the scope';
          const common = { line: at(lineOfField(brief, field)), subject: `${field}: ${pattern}` };
          if ('files' in how) {
            const shown = inWords(how.files.slice(0, 3)) + (how.files.length > 3 ? ` and ${how.files.length - 3} more` : '');
            return {
              ...common,
              message: `"${pattern}" in ${field} matches no file in the tree, and with its case ignored matches ${shown}`,
              hint: `write it as the tree spells it: git, Linux and every check compare paths by case, so as written it ${effect}`,
            };
          }
          return {
            ...common,
            message: `"${pattern}" in ${field} is one pattern with a comma in it, and matches no file in the tree`,
            hint: `write a list, one pattern to an item: ${field}: [${how.parts.join(', ')}]; as written it ${effect}`,
          };
        }),
      );
    }),
  },
  {
    id: 'glob-matches-nothing',
    severity: 'note',
    description: 'A scope pattern matches at least one file in the tree.',
    check: live(({ brief, repoFiles }) => {
      if (repoFiles === null) return [];
      const reading = readingIn(repoFiles);
      return SCOPE_FIELDS.flatMap((field) =>
        patternsOf(brief[field], reading)
          // A literal the tree does not hold is literal-read-as-file's finding,
          // and a pattern mistyped is glob-mistyped's.
          .filter((p) => unheldLiterals(p.glob, repoFiles).length === 0 && !matchesAny(p.glob, repoFiles) && mistyping(p.pattern, p.glob, repoFiles) === null)
          .map((p) => ({
            line: at(lineOfField(brief, field)),
            message: `"${p.pattern}" in ${field} matches no file in the tree`,
            subject: `${field}: ${p.pattern}`,
            hint: 'expected when the round creates it; otherwise check the spelling',
          })),
      );
    }),
  },
  {
    id: 'literal-read-as-file',
    severity: 'note',
    description: 'A path with no glob syntax that the tree does not hold, and whose name has no extension, says whether it is a directory.',
    check: live(({ brief, repoFiles }) => {
      if (repoFiles === null) return [];
      const reading = readingIn(repoFiles);
      return SCOPE_FIELDS.flatMap((field) =>
        patternsOf(brief[field], reading).flatMap(({ pattern, glob }: ScopePattern) => {
          const paths = unheldLiterals(glob, repoFiles);
          // A literal the tree holds in another case was mistyped, not meant for a directory.
          if (paths.length === 0 || mistyping(pattern, glob, repoFiles) !== null) return [];
          const line = at(lineOfField(brief, field));
          const hint = directoryAdvice(pattern, paths);
          const subject = `${field}: ${pattern}`;
          if (!isGlobSyntax(pattern)) {
            return [{ line, message: `"${pattern}" in ${field} is not in the tree and is read as a file`, hint, subject }];
          }
          return [
            {
              line,
              message: `"${pattern}" in ${field} names ${inWords(paths)}, which ${paths.length === 1 ? 'is' : 'are'} not in the tree and ${paths.length === 1 ? 'is' : 'are'} read as ${paths.length === 1 ? 'a file' : 'files'}`,
              hint,
              subject,
            },
          ];
        }),
      );
    }),
  },
  {
    id: 'archive-freeze',
    severity: 'error',
    description: 'An archived brief has not changed since it was archived.',
    check: ({ brief }) => {
      if (brief.phase !== 'archived' || brief.integrity === null) return [];
      if (integrityOf(brief.text) === brief.integrity) return [];
      return [
        {
          line: at(lineOfField(brief, 'integrity')),
          message: 'has changed since it was archived',
          hint: 'an archived brief is frozen: restore it from git, or unarchive it to reopen the round',
        },
      ];
    },
  },
];

/**
 * The rules the wave analyses - `matrix` and `schedule` - report under. They
 * are not run per brief, so they carry no check: they exist so configuration
 * can set their severity and reports can describe them.
 */
export const COLLISION_RULES: readonly RuleInfo[] = [
  { id: 'collision', severity: 'error', description: 'Briefs in one wave do not write the same file.' },
  {
    id: 'collision-undecided',
    severity: 'warning',
    description: 'Whether two briefs in one wave can write the same file is decided within the search budget.',
  },
  {
    id: 'collision-case',
    severity: 'warning',
    description: 'Briefs in one wave do not name one file in two cases, which Windows and macOS hold as one.',
  },
  { id: 'unscoped', severity: 'note', description: 'A brief sharing a wave declares the files it writes.' },
  { id: 'writes-protected', severity: 'error', description: 'A brief in a wave does not write what another brief of the wave protects.' },
  { id: 'shared-directory', severity: 'off', description: 'Briefs in one wave do not write into the same directory.' },
  {
    id: 'wave-schedule',
    severity: 'error',
    description: 'A brief declares a wave that holds: the one the schedule computes, or one lint and matrix accept, which is a note.',
  },
];

/**
 * The rules archival reports under beside its refusals. Like the collision
 * rules they carry no check: the planner raises them, and they exist so
 * configuration can set their severity and reports can describe them.
 */
export const ARCHIVE_RULES: readonly RuleInfo[] = [
  {
    id: 'scope-changed',
    severity: 'error',
    description: "A round leaves its own brief's scope as it started: no pattern dropped from protectedFiles, none added to affectedFiles.",
  },
  {
    id: 'other-scope-changed',
    severity: 'warning',
    description: 'A round leaves the scope of every other active or deferred brief as it found it.',
  },
  {
    id: 'scope-unmeasured',
    severity: 'warning',
    description: 'A brief that declares a scope is archived against the changes its round made.',
  },
  {
    id: 'stale-link',
    severity: 'warning',
    description: 'No live brief is left linking to where a moved brief used to be.',
  },
];
