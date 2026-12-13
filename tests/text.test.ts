import { describe, expect, it } from 'vitest';

import {
  canonicalText,
  fillTemplate,
  joinLines,
  labelMatches,
  lineEnding,
  normaliseLabel,
  shown,
  slugify,
  splitLines,
  stripBom,
  templateHoles,
} from '../src/text.js';

describe('lines', () => {
  it('splits on LF and CRLF, and a final newline adds no line', () => {
    expect(splitLines('a\nb\r\nc\n')).toEqual(['a', 'b', 'c']);
    expect(splitLines('a')).toEqual(['a']);
    expect(splitLines('')).toEqual(['']);
    expect(splitLines('\n')).toEqual(['']);
    expect(splitLines('a\n\n')).toEqual(['a', '']);
  });

  it('keeps the line ending a file already uses', () => {
    expect(lineEnding('a\r\nb')).toBe('\r\n');
    expect(lineEnding('a\nb\r\n')).toBe('\n');
    expect(lineEnding('no newline')).toBe('\n');
    expect(lineEnding('\nfirst line empty')).toBe('\n');
  });

  it('joins with a final newline, and nothing for no lines', () => {
    expect(joinLines(['a', 'b'], '\r\n')).toBe('a\r\nb\r\n');
    expect(joinLines([], '\n')).toBe('');
  });

  it('treats a byte-order mark and CRLF as storage, not content', () => {
    const bom = String.fromCharCode(0xfeff);
    expect(stripBom(`${bom}x`)).toBe('x');
    expect(stripBom('x')).toBe('x');
    expect(canonicalText(`${bom}a\r\nb\r\n`)).toBe('a\nb\n');
  });
});

describe('section names', () => {
  it('compare equal across typography, numbering, emphasis, colons and case', () => {
    const curly = `Commander${String.fromCharCode(0x2019)}s Intent`;
    expect(normaliseLabel(`2. **${curly}:**`)).toBe("commander's intent");
    expect(normaliseLabel('  Not   `empowered`  ')).toBe('not empowered');
    expect(normaliseLabel('1.2) Report')).toBe('report');
    expect(normaliseLabel(`${String.fromCharCode(0x201c)}Quoted${String.fromCharCode(0x201d)}`)).toBe('"quoted"');
    // A number of several parts, each of several digits, and any run of spaces after it.
    expect(normaliseLabel('2.10 Report')).toBe('report');
    expect(normaliseLabel('12.3.45.   Report')).toBe('report');
    // A number with no name after it is the name.
    expect(normaliseLabel('2026')).toBe('2026');
  });

  it('matches a name followed by a separator and a qualifier, and nothing longer', () => {
    expect(labelMatches('Invariants (must hold)', 'Invariants')).toBe(true);
    expect(labelMatches(`Deliverables ${String.fromCharCode(0x2014)} round two`, 'Deliverables')).toBe(true);
    expect(labelMatches(`Deliverables ${String.fromCharCode(0x2013)} two`, 'Deliverables')).toBe(true);
    expect(labelMatches('Mission: the short version', 'Mission')).toBe(true);
    expect(labelMatches('Report - final', 'Report')).toBe(true);
    // Runs of spaces are one space before the heading is compared.
    expect(labelMatches('Report   -   final', 'Report')).toBe(true);
    expect(labelMatches('Reporting', 'Report')).toBe(false);
    expect(labelMatches('Report-final', 'Report')).toBe(false);
    expect(labelMatches('Missionary', 'Mission')).toBe(false);
    expect(labelMatches('Report', 'Reporting')).toBe(false);
    expect(labelMatches('Anything', '')).toBe(false);
    expect(labelMatches('Anything', '**')).toBe(false);
  });
});

describe('slugify', () => {
  it('keeps ASCII letters and digits and folds diacritics', () => {
    expect(slugify('Two injections: F-46!')).toBe('two-injections-f-46');
    expect(slugify(`Caf${String.fromCharCode(0xe9)} au lait`)).toBe('cafe-au-lait');
    expect(slugify('---')).toBe('');
    // A run of anything else is one hyphen, and none opens or closes the slug.
    expect(slugify('  ((Split))  it!!  ')).toBe('split-it');
  });

  it('cuts a long title at a word break', () => {
    expect(slugify('alpha beta gamma', 12)).toBe('alpha-beta');
    expect(slugify('alphabetagamma', 5)).toBe('alpha');
    expect(slugify('abc def', 7)).toBe('abc-def');
  });
});

describe('templates', () => {
  it('fills known holes and leaves unknown ones as written', () => {
    expect(fillTemplate('{a} and {b}', { a: 'x' })).toBe('x and {b}');
    expect(fillTemplate('{a}{a}', { a: '1' })).toBe('11');
  });

  it('lists the holes a line uses', () => {
    expect(templateHoles('**Archived {date}** in {pr}.')).toEqual(['date', 'pr']);
    expect(templateHoles('none here, {not a hole}')).toEqual([]);
  });
});

describe('shown', () => {
  it('repeats a text of 80 characters or fewer whole, and of a longer one the first 80 and an ellipsis, counting characters, not halves of one', () => {
    const ellipsis = String.fromCharCode(0x2026);
    expect(shown('')).toBe('');
    expect(shown('a'.repeat(80))).toBe('a'.repeat(80));
    expect(shown('a'.repeat(81))).toBe(`${'a'.repeat(80)}${ellipsis}`);
    const face = String.fromCodePoint(0x1f600);
    expect(shown(face.repeat(80))).toBe(face.repeat(80));
    expect(shown(face.repeat(81))).toBe(`${face.repeat(80)}${ellipsis}`);
  });
});
