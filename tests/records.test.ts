/**
 * spec-core's record names, as spec-brief reads them: its conformance vector
 * through spec-brief's own reading, and where a name is a brief's id and
 * where it is not.
 *
 * spec-brief reads one thing the vector holds, the id a file's name gives.
 * It is compared with spec-core's grammar, not with spec-core's reading of
 * the stem: whether the id is a slug against whether the stem is one, and
 * the id against the stem where both are. A brief's id names no family and
 * takes no number from a title, so `readStem`'s numbered reading and
 * `recordNameOfFile` answer a question spec-brief does not ask:
 * `oauth2-login.md` is the brief `oauth2-login`, where spec-graph reads the
 * file as OAUTH-2 (docs/records/2026-12-13-a-brief-id-can-be-a-slug.md).
 */

import { describe, expect, it } from 'vitest';

import { idFromName, parseBrief } from '../src/brief.js';
import { type Config, resolveConfig } from '../src/config.js';
import { fileNameFor } from '../src/scaffold.js';
import { isSlug, parseRecordName, readStem } from '../src/vendor/spec-core/records/index.js';
import { RECORD_VECTOR } from '../src/vendor/spec-core/records/vector.js';

type Disagreement = { readonly separator: string; readonly table: string; readonly key: string; readonly aspect: string };

/**
 * The separators under which each exception the vector lists for spec-brief
 * is met, as its reason names them, by table, key and aspect. The vector
 * keys an exception by four parts and no separator; spec-brief reads each
 * row under several, and an exception excuses its row under these alone.
 */
const MET_UNDER: Readonly<Record<string, readonly string[]>> = {
  'stem docs/records/use-postgres.draft.md file-name-id': ['.'],
};

/**
 * Each disagreement once, in one order, so that neither the order the glue
 * meets them in nor the order the vector lists them in decides the
 * comparison.
 */
const sorted = (found: readonly Disagreement[]): Disagreement[] =>
  [...new Map(found.map((d) => [JSON.stringify(d), d])).entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, d]) => d);

/** The slug style under a separator, or null where the configuration refuses that separator. */
function slugStyle(separator: string, source: 'filename' | 'frontmatter' = 'filename'): Config | null {
  try {
    return resolveConfig({ files: '*.md', id: { style: 'slug', separator, source } });
  } catch {
    return null;
  }
}

const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
/** A path's name less its last extension, as spec-core takes a stem; every path of the vector has one. */
const stemOf = (path: string): string => nameOf(path).slice(0, nameOf(path).lastIndexOf('.'));

/** The id spec-brief reads from a brief at a path, with no front matter. */
const idAt = (path: string, config: Config): string | null => parseBrief(path, '# T\n', config, 'live').id;

/**
 * The separators the vector is read under: the default and `.`, and every
 * other character of its stems that the slug style takes for one. A
 * character it refuses is a slug's, and the witnesses below say why.
 */
function separators(): string[] {
  const characters = new Set(['_', '.']);
  for (const { path } of RECORD_VECTOR.stem) for (const character of nameOf(path)) characters.add(character);
  return [...characters].filter((character) => slugStyle(character) !== null).sort();
}

describe("spec-core's conformance vector", () => {
  it('reads the id of each file name it lists as a slug where spec-core reads the stem as one, apart from the exceptions it lists for spec-brief', () => {
    const under = separators();
    // The stems hold characters a slug cannot, each read as a separator too.
    expect(under).toEqual(expect.arrayContaining(['.', '_', 'A', 'T', 'U']));
    const disagree: Disagreement[] = [];
    for (const separator of under) {
      const config = slugStyle(separator)!;
      for (const { path } of RECORD_VECTOR.stem) {
        const id = idAt(path, config);
        const stem = stemOf(path);
        // Grammar against grammar: the id a slug, and the stem itself, exactly where the stem is one.
        const brief = id !== null && isSlug(id) ? id : null;
        const core = isSlug(stem) ? stem : null;
        if (brief !== core) disagree.push({ separator, table: 'stem', key: path, aspect: 'file-name-id' });
      }
    }
    const exceptions = RECORD_VECTOR.exception.filter((e) => e.tool === 'spec-brief').map(({ table, key, aspect }) => `${table} ${key} ${aspect}`);
    // Each exception listed is given its separators here, and none is given them that is not listed.
    expect(exceptions.sort()).toEqual(Object.keys(MET_UNDER).sort());
    const listed = exceptions.flatMap((exception) => {
      const [table, key, aspect] = exception.split(' ') as [string, string, string];
      return MET_UNDER[exception]!.map((separator) => ({ separator, table, key, aspect }));
    });
    expect(sorted(disagree)).toEqual(sorted(listed));
    // The table is read, not passed over: it holds a slug, a dated name and the row excused.
    expect(RECORD_VECTOR.stem.map((row) => row.path)).toEqual(expect.arrayContaining(['docs/records/x-y.md', 'docs/records/2026-11-11-vendor-the-checks.md', 'docs/records/use-postgres.draft.md']));
  });

  it("names a whole slug that spec-core reads as a number by the slug: spec-brief's id is no record name of spec-core's", () => {
    // Compared with readStem or recordNameOfFile, these rows would disagree
    // under every separator; spec-brief reads no family and no title, so the
    // slug is the brief's id, and harness reads it from a branch the same.
    const numbered = RECORD_VECTOR.stem.filter(({ path }) => isSlug(stemOf(path)) && readStem(stemOf(path)).kind === 'numbered');
    expect(numbered.map((row) => row.path)).toEqual(expect.arrayContaining(['docs/records/oauth2-login.md', 'docs/records/adr-0007.md', 'docs/records/http2-push.md']));
    for (const { path, named } of numbered) {
      expect(named, path).toBeNull();
      expect(idAt(path, slugStyle('_')!), path).toBe(stemOf(path));
    }
  });

  it('writes the name of each slug it lists as a file that reads back as that slug, under every separator the slug style takes', () => {
    const slugs = RECORD_VECTOR.stem.map(({ path }) => stemOf(path)).filter((stem) => isSlug(stem));
    expect(slugs.length).toBeGreaterThan(10);
    const wrong: string[] = [];
    for (const separator of [...separators(), '~', '__']) {
      for (const source of ['filename', 'frontmatter'] as const) {
        const config = slugStyle(separator, source)!;
        for (const slug of slugs) {
          const file = `briefs/${fileNameFor(config, slug, 'A title of other words')}`;
          const text = source === 'frontmatter' ? `---\nid: ${slug}\n---\n# T\n` : '# T\n';
          if (file !== `briefs/${slug}.md` || parseBrief(file, text, config, 'live').id !== slug) wrong.push(`${separator} ${source} ${slug}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it('would cut a slug short under each separator the slug style refuses: a hyphen, a letter, a digit', () => {
    expect(idFromName('use-postgres.md', '-')).toBe('use');
    expect(idFromName('use-postgres.md', 'o')).toBe('use-p');
    expect(idFromName('oauth2-login.md', '2')).toBe('oauth');
    for (const separator of ['-', 'o', '2']) expect(slugStyle(separator), separator).toBeNull();
  });
});

/**
 * Record names drawn from a sequence seeded with `start`, so that a failure
 * names one that fails again: slugs of two to four words, and dated names,
 * each of a real day, with words of one to seven letters and digits.
 */
function recordNames(start: number): () => string {
  let seed = start;
  const random = (n: number): number => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };
  const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
  const CHARACTERS = `${LETTERS}0123456789`;
  const word = (first: string): string =>
    first.charAt(random(first.length)) + Array.from({ length: random(7) }, () => CHARACTERS.charAt(random(CHARACTERS.length))).join('');
  const words = (least: number): string[] => [word(LETTERS), ...Array.from({ length: least - 1 + random(3) }, () => word(CHARACTERS))];
  return () => {
    if (random(3) > 0) return words(2).join('-');
    const two = (n: number): string => String(n).padStart(2, '0');
    return [`${1000 + random(9000)}-${two(1 + random(12))}-${two(1 + random(28))}`, ...words(1)].join('-');
  };
}

describe('where a record name is a brief id', () => {
  it('is the id where the file name puts one, or the front matter, and nowhere else: not after the separator, in the title or the body', () => {
    const next = recordNames(20261213);
    for (let n = 0; n < 200; n += 1) {
      const [name, other] = [next(), next()];
      // What the generator draws is a record name, a slug or a dated one.
      expect(parseRecordName(name), name).not.toBeNull();
      if (name === other) continue;
      const body = `---\ntitle: ${name}\ndependsOn: [${name}]\n---\n\n# ${name}\n\nSee ${name} and [it](${name}.md).\n`;
      for (const separator of ['_', '.', '~', '__']) {
        const config = slugStyle(separator)!;
        // In the position: before the separator, or the whole name.
        expect(parseBrief(`briefs/${name}.md`, '# T\n', config, 'live').id, name).toBe(name);
        expect(parseBrief(`briefs/${name}${separator}${other}.md`, '# T\n', config, 'live').id, name).toBe(name);
        // Out of it: after the separator, and everywhere in the text.
        expect(parseBrief(`briefs/${other}${separator}${name}.md`, body, config, 'live').id, name).toBe(other);
      }
      const declared = slugStyle('_', 'frontmatter')!;
      expect(parseBrief(`briefs/${other}.md`, `---\nid: ${name}\n---\n# ${other}\n`, declared, 'live').id, name).toBe(name);
      expect(parseBrief(`briefs/${name}.md`, `---\nid: ${other}\ntitle: ${name}\n---\n# ${name}\n`, declared, 'live').id, name).toBe(other);
    }
  });
});
