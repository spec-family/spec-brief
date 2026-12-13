import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  CONFIG_SCHEMA,
  ConfigError,
  configJsonSchema,
  DEFAULT_CONFIG,
  initialConfig,
  locateConfig,
  parseConfig,
  resolveConfig,
} from '../src/config.js';
import { closest, type Schema, toJsonSchema, validate } from '../src/schema.js';

function problems(raw: unknown): readonly string[] {
  try {
    resolveConfig(raw);
    return [];
  } catch (error) {
    if (error instanceof ConfigError) return error.problems;
    throw error;
  }
}

describe('the schema language', () => {
  it('names the path and what was expected', () => {
    const schema: Schema = {
      type: 'object',
      required: ['name'],
      properties: {
        name: { type: 'string', minLength: 1 },
        count: { type: 'integer', minimum: 1, maximum: 3 },
        tags: { type: 'array', items: { type: 'string', enum: ['a', 'b'] } },
        extra: { type: 'map', values: { type: 'boolean' } },
        either: { type: 'anyOf', options: [{ type: 'string' }, { type: 'array', items: { type: 'integer' } }] },
        maybe: { type: 'string', nullable: true },
        free: { type: 'any' },
      },
    };
    expect(validate(schema, 3)).toEqual(['the configuration must be an object']);
    expect(validate(schema, [])).toEqual(['the configuration must be an object']);
    expect(validate(schema, null)).toEqual(['the configuration must be an object']);
    expect(validate(schema, {})).toEqual(['"name" is required']);
    expect(validate(schema, { name: '' })).toEqual(['"name" must not be empty']);
    expect(validate(schema, { name: 'x', count: 1.5 })).toEqual(['"count" must be an integer']);
    expect(validate(schema, { name: 'x', count: 0 })).toEqual(['"count" must be at least 1']);
    expect(validate(schema, { name: 'x', count: 4 })).toEqual(['"count" must be at most 3']);
    expect(validate(schema, { name: 'x', count: '2' })).toEqual(['"count" must be an integer']);
    expect(validate(schema, { name: 'x', tags: ['a', 'c'] })).toEqual(['"tags[1]" must be one of "a", "b", not "c"']);
    expect(validate(schema, { name: 'x', extra: { on: 'yes' } })).toEqual(['"extra.on" must be true or false']);
    expect(validate(schema, { name: 'x', either: true })).toEqual(['"either" must be a string or a list']);
    expect(validate(schema, { name: 'x', either: [1, 'two'] })).toEqual(['"either[1]" must be an integer']);
    expect(validate(schema, { name: 'x', either: 'ok', maybe: null, free: { any: 1 } })).toEqual([]);
    expect(validate(schema, { name: 'x', maybe: 1 })).toEqual(['"maybe" must be a string or null']);
    expect(validate(schema, { name: 'x', nmae: 1 })).toEqual(['"nmae" is not a known key; did you mean "name"?']);
    expect(validate(schema, { name: 'x', zzzzzz: 1 })).toEqual(['"zzzzzz" is not a known key']);
  });

  it('tries every option of the same kind before reporting the first one', () => {
    const schema: Schema = {
      type: 'anyOf',
      options: [
        { type: 'object', required: ['a'], properties: { a: { type: 'string' } } },
        { type: 'object', required: ['b'], properties: { b: { type: 'string' } } },
      ],
    };
    expect(validate(schema, { b: 'x' })).toEqual([]);
    expect(validate(schema, { aa: 'x' })).toEqual(['"aa" is not a known key; did you mean "a"?', '"a" is required']);
    // "c" keeps nothing of "a", and is no misspelling of it.
    expect(validate(schema, { c: 'x' })).toEqual(['"c" is not a known key', '"a" is required']);
    expect(validate({ type: 'anyOf', options: [] }, 1)).toEqual(['the configuration must be ']);
  });

  it('names every option when the value is of no option\'s kind, an integer among them', () => {
    const schema: Schema = { type: 'anyOf', options: [{ type: 'string' }, { type: 'integer' }] };
    expect(validate(schema, true)).toEqual(['the configuration must be a string or an integer']);
    // Of an option's kind, the value is held to that option.
    expect(validate(schema, 1.5)).toEqual(['the configuration must be an integer']);
    expect(validate(schema, 2)).toEqual([]);
  });

  it('lets a nullable string be null, whatever else is asked of a string', () => {
    expect(validate({ type: 'string', nullable: true, minLength: 1 }, null)).toEqual([]);
    expect(validate({ type: 'string', nullable: true, enum: ['a'] }, null)).toEqual([]);
    expect(validate({ type: 'string', nullable: true, minLength: 1 }, '')).toEqual(['the configuration must not be empty']);
  });

  it('suggests only near misses', () => {
    expect(closest('satus', ['status', 'wave'])).toBe('status');
    expect(closest('dependson', ['dependsOn'])).toBe('dependsOn');
    expect(closest('abc', ['xyz'])).toBeUndefined();
    // A short word is allowed two edits, not three.
    expect(closest('fiel', ['fields'])).toBe('fields');
    expect(closest('fie', ['fields'])).toBeUndefined();
    // A word two edits from a key of two letters, keeping none of them, is
    // no misspelling of it: "狀態" was told "did you mean "id"?".
    expect(closest('狀態', ['id', 'wave'])).toBeUndefined();
    expect(closest('by', ['id'])).toBeUndefined();
    // One that keeps a character is, however short.
    expect(closest('ib', ['id'])).toBe('id');
    expect(closest('i', ['id'])).toBe('id');
  });

  it('renders JSON Schema with descriptions, nullability and closed objects', () => {
    expect(toJsonSchema({ type: 'string', nullable: true, enum: ['a'], minLength: 1, description: 'd' })).toEqual({
      description: 'd',
      type: ['string', 'null'],
      enum: ['a', null],
      minLength: 1,
    });
    expect(toJsonSchema({ type: 'integer', minimum: 1, maximum: 2 })).toEqual({ type: 'integer', minimum: 1, maximum: 2 });
    expect(toJsonSchema({ type: 'object', properties: { a: { type: 'boolean' } }, required: ['a'] })).toEqual({
      type: 'object',
      properties: { a: { type: 'boolean' } },
      additionalProperties: false,
      required: ['a'],
    });
    expect(toJsonSchema({ type: 'object', properties: {}, required: [] })).toEqual({ type: 'object', properties: {}, additionalProperties: false });
    expect(toJsonSchema({ type: 'map', values: { type: 'any' } })).toEqual({ type: 'object', additionalProperties: {} });
    expect(toJsonSchema({ type: 'anyOf', options: [{ type: 'string' }] })).toEqual({ anyOf: [{ type: 'string' }] });
    expect(toJsonSchema({ type: 'array', items: { type: 'string' } })).toEqual({ type: 'array', items: { type: 'string' } });
  });

  it('renders no key for what a schema does not say', () => {
    // A key that holds nothing is still a key to a reader that lists them, and JSON Schema has no word for it.
    expect(toJsonSchema({ type: 'string' })).toStrictEqual({ type: 'string' });
    expect(toJsonSchema({ type: 'integer' })).toStrictEqual({ type: 'integer' });
    expect(toJsonSchema({ type: 'integer', maximum: 3 })).toStrictEqual({ type: 'integer', maximum: 3 });
    expect(toJsonSchema({ type: 'integer', minimum: 0 })).toStrictEqual({ type: 'integer', minimum: 0 });
  });
});

describe('resolving a configuration', () => {
  it('is the defaults for an empty object', () => {
    expect(resolveConfig({})).toEqual(DEFAULT_CONFIG);
  });

  it('merges objects one level deep and replaces lists and types', () => {
    const config = resolveConfig({
      status: { active: 'proposed', draft: null },
      sections: ['Mission', { name: 'Deliverables', checklist: true, aliases: ['Tasks'], mustContain: ['x'], optional: true }],
      types: { spike: { sections: ['Findings'] }, bare: {} },
      rules: { title: 'off' },
      plugins: ['./p.js', { module: 'q', options: { level: 2 } }],
    });
    expect(config.status).toEqual({ field: 'status', draft: null, active: 'proposed', deferred: 'deferred', archived: 'archived' });
    expect(config.sections).toEqual([
      { name: 'Mission', aliases: [], mustContain: [], checklist: false, optional: false },
      { name: 'Deliverables', aliases: ['Tasks'], mustContain: ['x'], checklist: true, optional: true },
    ]);
    expect(Object.keys(config.types)).toEqual(['spike', 'bare']);
    expect(config.types['bare']).toEqual([]);
    expect(config.rules).toEqual({ title: 'off' });
    expect(config.plugins).toEqual([
      { module: './p.js', options: undefined },
      { module: 'q', options: { level: 2 } },
    ]);
    expect(config.archiving.banner).toEqual(DEFAULT_CONFIG.archiving.banner);
  });

  it('puts the archive under a configured briefs directory unless told otherwise', () => {
    expect(resolveConfig({ briefs: 'specs' }).archive).toBe('specs/archive');
    expect(resolveConfig({ briefs: 'specs', archive: 'done' }).archive).toBe('done');
    expect(resolveConfig({ template: null }).template).toBeNull();
    expect(resolveConfig({ template: 't.md' }).template).toBe('t.md');
  });

  it('refuses relationships the schema cannot express', () => {
    expect(problems({ briefs: 'b', archive: './b/' })).toEqual(['"briefs" and "archive" must be different directories']);
    expect(problems({ briefs: 'b', archive: 'b\\' })).toEqual(['"briefs" and "archive" must be different directories']);
    expect(problems({ status: { active: 'Done', archived: 'done' } })).toEqual(['the status words must differ: "Done" is the word for active and archived; give one of them another word']);
    // A 0.1 configuration that spelt its drafts "deferred" meets the new status's default word.
    expect(problems({ status: { draft: 'deferred' } })).toEqual([
      'the status words must differ: "deferred" is the word for draft and deferred; give one of them another word, or set "status.deferred" to null where no work is deferred',
    ]);
    expect(problems({ status: { draft: 'deferred', deferred: null } })).toEqual([]);
    expect(problems({ status: { draft: 'x', active: 'X', archived: 'x' } })).toEqual(['the status words must differ: "x" is the word for draft, active and archived; give all but one another word']);
    expect(problems({ files: '[' })).toEqual(['"files" pattern "[": a "[" is never closed']);
    expect(problems({ exclude: ['ok.md', '{'] })).toEqual(['"exclude" pattern "{": a "{" is never closed']);
    // "./" inside braces read as every name, so every file in the directory was a brief, or none was.
    expect(problems({ files: '{./,*.md}' })).toEqual(['"files" pattern "{./,*.md}": the braces expand to "./", which names no path']);
    expect(problems({ exclude: ['{./,draft-*.md}'] })).toEqual(['"exclude" pattern "{./,draft-*.md}": the braces expand to "./", which names no path']);
    // "{/README.md,*.md}" read "/README.md" as "README.md"; spec-core roots it
    // at the filesystem's root now, and "README.md" would have stopped
    // matching with nothing said.
    expect(problems({ files: '{/README.md,*.md}' })).toEqual([
      '"files" pattern "{/README.md,*.md}": a pattern is relative to the repository root, and the braces expand to "/README.md", which starts with "/"',
    ]);
    expect(problems({ exclude: ['{draft-*.md,/x.md}'] })).toEqual([
      '"exclude" pattern "{draft-*.md,/x.md}": a pattern is relative to the repository root, and the braces expand to "/x.md", which starts with "/"',
    ]);
    expect(problems({ files: '/*.md' })).toEqual(['"files" pattern "/*.md": a pattern is relative to the repository root and cannot start with "/"']);
    // A leading "./" takes the slashes after it along: ".//*.md" is "*.md",
    // where it was refused as "/*.md" is, and the run exited 2.
    expect(problems({ files: './/*.md', exclude: ['./{/README.md,x.md}'] })).toEqual([]);
    expect(problems({ files: '{brief,x}{/,-}*.md' })).toEqual([]);
    expect(problems({ archiving: { banner: ['{date} {sumary}'] } })).toEqual([
      expect.stringContaining('"archiving.banner" uses {sumary}; the placeholders are {date}'),
    ]);
  });

  it('reads id.style, "number" unless it says "slug", and nothing else', () => {
    expect(resolveConfig({}).id.style).toBe('number');
    expect(resolveConfig({ id: { style: 'slug' } }).id).toEqual({ source: 'filename', separator: '_', digits: 3, style: 'slug' });
    expect(resolveConfig({ id: { style: 'number', separator: '-' } }).id).toEqual({ source: 'filename', separator: '-', digits: 3, style: 'number' });
    expect(problems({ id: { style: 'serial' } })).toEqual([expect.stringContaining('"serial"')]);
  });

  it('refuses a slug style whose separator a slug can hold, and says why and what to write', () => {
    // Under "-", rotate-tokens.md would be the brief "rotate": an id is read
    // from a file name up to its first separator.
    const refusal = (separator: string, held: string): string =>
      `"id.separator" is "${separator}", and "${held}" can stand in a slug: under "id.style": "slug" an id is read from a file name up to its first separator, so a slug could be cut short, as "-" cuts rotate-tokens.md to "rotate"; use "_", the default, or a separator with no letter a-z, digit or hyphen in it`;
    for (const [separator, held] of [['-', '-'], ['a', 'a'], ['z', 'z'], ['0', '0'], ['9', '9'], ['x_', 'x'], ['_x', 'x'], ['.-', '-'], ['--', '-']] as const) {
      expect(problems({ id: { style: 'slug', separator } }), separator).toEqual([refusal(separator, held)]);
    }
    // A separator no slug holds a character of is one a slug style may have.
    for (const separator of ['_', '.', '~', '+', '__', '._', 'A', 'Z', '#']) {
      expect(problems({ id: { style: 'slug', separator } }), separator).toEqual([]);
    }
    // The number style keeps every separator it had, and ids read from the
    // front matter are cut at none.
    expect(problems({ id: { separator: '-' } })).toEqual([]);
    expect(problems({ id: { style: 'slug', source: 'frontmatter', separator: '-' } })).toEqual([]);
  });

  it('refuses a misspelt key rather than ignoring it', () => {
    expect(problems({ archving: {} })).toEqual(['"archving" is not a known key; did you mean "archiving"?']);
    expect(problems({ rules: { title: 'loud' } })).toEqual(['"rules.title" must be one of "off", "note", "info", "warning", "warn", "error", not "loud"']);
  });

  it('parses text, with a byte-order mark, and names the file on failure', () => {
    expect(parseConfig(`${String.fromCharCode(0xfeff)}{"briefs": "x"}`, 'c.json').briefs).toBe('x');
    expect(() => parseConfig('{', 'c.json')).toThrow(/^c\.json: is not valid JSON/);
    expect(() => parseConfig('{"briefs": 1}', 'c.json')).toThrow('c.json: "briefs" must be a string');
  });

  it('says in one line what is not JSON, whatever the text holds', () => {
    // The parser quotes the text it stopped at, in words of its own that a
    // test cannot hold: each is asked of the parser, and compared.
    const parser = (text: string): string => {
      try {
        JSON.parse(text);
      } catch (error) {
        return (error as Error).message;
      }
      throw new Error(`${JSON.stringify(text)} is JSON`);
    };
    const said = (text: string): string => {
      try {
        parseConfig(text, 'c.json');
      } catch (error) {
        return (error as Error).message;
      }
      throw new Error(`${JSON.stringify(text)} is a configuration`);
    };
    // A line break quoted from the file made the refusal two lines.
    expect(parser('a file\n')).toContain('\n');
    expect(said('a file\n')).toBe(`c.json: is not valid JSON (${parser('a file\n').split('\n').join('\\u000a')})`);
    // Each control character is written as its escape, four digits wide: the ends of both ranges, and an escape sequence's first.
    for (const [character, escape] of [
      ['\u0000', '\\u0000'],
      ['\u001b', '\\u001b'],
      ['\u001f', '\\u001f'],
      ['\u007f', '\\u007f'],
      ['\u009f', '\\u009f'],
    ] as const) {
      expect(parser(`${character}x`), escape).toContain(character);
      expect(said(`${character}x`), escape).toBe(`c.json: is not valid JSON (${parser(`${character}x`).split(character).join(escape)})`);
    }
    // What a person can read is left as the parser wrote it: the characters beside each range.
    for (const character of ['~', '\u00a0', '\u00e9']) {
      expect(parser(`${character}x`), character).toContain(character);
      expect(said(`${character}x`), character).toBe(`c.json: is not valid JSON (${parser(`${character}x`)})`);
    }
    expect(said(' x')).toBe(`c.json: is not valid JSON (${parser(' x')})`);
  });
});

describe('finding the file', () => {
  const at = (files: readonly string[]) => (path: string): Promise<boolean> => Promise.resolve(files.includes(path));

  it('walks up to the nearest configuration', async () => {
    const found = await locateConfig(join('/r', 'a', 'b'), at([join('/r', '.spec-brief.json')]));
    expect(found).toBe(join('/r', '.spec-brief.json'));
    expect(await locateConfig(join('/r', 'a'), at([join('/r', 'a', 'spec-brief.json')]))).toBe(join('/r', 'a', 'spec-brief.json'));
    expect(await locateConfig(join('/r', 'a'), at([]))).toBeUndefined();
  });

  it('refuses a directory holding both names, naming it and them', async () => {
    const both = locateConfig('/r', at([join('/r', '.spec-brief.json'), join('/r', 'spec-brief.json')]));
    await expect(both).rejects.toHaveProperty('message', '/r: holds both .spec-brief.json and spec-brief.json; keep one');
  });
});

describe('what is published', () => {
  it('schema.json is the schema the loader validates against', () => {
    const published = JSON.parse(readFileSync('schema.json', 'utf8')) as unknown;
    expect(published).toEqual(configJsonSchema());
  });

  it('reads warn and info, the words spec-graph configures, as warning and note', () => {
    const config = resolveConfig({ rules: { title: 'warn', placeholder: 'info', 'glob-matches-nothing': 'warning', 'unknown-field': 'note', glob: 'off', status: 'error' } });
    expect(config.rules).toEqual({ title: 'warning', placeholder: 'note', 'glob-matches-nothing': 'warning', 'unknown-field': 'note', glob: 'off', status: 'error' });
    expect(() => resolveConfig({ rules: { title: 'loud' } })).toThrow('must be one of "off", "note", "info", "warning", "warn", "error", not "loud"');
  });

  it('the configuration init writes loads, and means the defaults', () => {
    const written = initialConfig('briefs', 'briefs/archive');
    const config = resolveConfig(written);
    expect(config).toEqual(DEFAULT_CONFIG);
  });

  it('init leaves out the default id style, a key 0.16 refuses, so that a file it writes still loads there', () => {
    // 0.16's "id" takes these three keys and no other.
    expect(initialConfig('briefs', 'briefs/archive')['id']).toEqual({ source: 'filename', separator: '_', digits: 3 });
    expect(resolveConfig(initialConfig('briefs', 'briefs/archive')).id.style).toBe('number');
  });

  it('every configuration key has a description', () => {
    const undocumented: string[] = [];
    const visit = (schema: Schema, path: string): void => {
      if (schema.type === 'object') {
        for (const [key, value] of Object.entries(schema.properties)) {
          if (key !== '$schema' && value.description === undefined && value.type !== 'object') undocumented.push(`${path}${key}`);
          visit(value, `${path}${key}.`);
        }
      }
    };
    visit(CONFIG_SCHEMA, '');
    expect(undocumented.filter((p) => !p.startsWith('plugins') && !p.includes('.sections'))).toEqual([]);
  });
});
