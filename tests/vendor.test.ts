import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import stryker from '../stryker.config.mjs';
import vitestConfig from '../vitest.config.js';

/**
 * The copy of spec-core under src/vendor/ is spec-core's, byte for byte
 * (spec-core ADR-0001). An edit made here instead of there would drift from
 * every other tool's copy, so each file is hashed again and compared with the
 * record the copy was made with. To change a vendored file, change spec-core
 * and run its `node scripts/vendor.mjs --into <this repository>`.
 */

const ROOT = 'src/vendor/spec-core';

interface VendorRecord {
  readonly source: string;
  readonly commit: string | null;
  readonly modules: Readonly<Record<string, { readonly files: Readonly<Record<string, string>> }>>;
}

const record = JSON.parse(readFileSync(`${ROOT}/VENDOR.json`, 'utf8')) as VendorRecord;

const sha256 = (path: string): string => `sha256-${createHash('sha256').update(readFileSync(path)).digest('hex')}`;

describe('the vendored spec-core', () => {
  it('names the commit it was copied from', () => {
    expect(record.source).toBe('https://github.com/spec-family/spec-core');
    expect(record.commit).toMatch(/^[0-9a-f]{40}$/);
  });

  it('holds the modules spec-brief uses, and the ones they import', () => {
    expect(Object.keys(record.modules).sort()).toEqual(['color', 'markdown', 'path', 'pattern', 'records', 'report', 'text']);
  });

  for (const [module, { files }] of Object.entries(record.modules)) {
    it(`${module}: every file is the one that was copied`, () => {
      const edited = Object.entries(files).filter(([name, hash]) => sha256(`${ROOT}/${module}/${name}`) !== hash);
      expect(edited.map(([name]) => name)).toEqual([]);
    });

    it(`${module}: holds no file the record does not name`, () => {
      const present = readdirSync(`${ROOT}/${module}`).sort();
      expect(present).toEqual(Object.keys(files).sort());
    });
  }

  it("ships spec-core's licence with the compiled copies", () => {
    // The package carries dist/vendor/spec-core/**, spec-core's code under MIT,
    // so its notice goes in the tarball beside them.
    expect(readFileSync(`${ROOT}/LICENSE`, 'utf8')).toMatch(/^MIT License\n/);
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { files: string[] };
    expect(pkg.files).toContain(`${ROOT}/LICENSE`);
    expect(readdirSync(ROOT).sort()).toEqual(['LICENSE', 'README.md', 'VENDOR.json', ...Object.keys(record.modules)].sort());
  });

  it('is measured in spec-core, not in this repository', () => {
    // Its mutation sweep and its oracle are spec-core's; counted here, the copy
    // would pad or dilute a score about code this repository owns.
    expect(stryker.mutate).toContain('!src/vendor/**');
    expect(vitestConfig.test?.coverage?.exclude).toContain('src/vendor/**');
  });
});

/**
 * The mutation gate's scripts are spec-core's too, copied apart from the
 * sources (spec-core's ADR-0010): a re-vendor of one does not move the other,
 * and nothing of them is built into the package. The workflow that runs them
 * is spec-core's at the same commit, which tests/mutation-gate.test.ts holds.
 */
describe("the vendored mutation gate's scripts", () => {
  const SCRIPTS = 'scripts/vendor/spec-core';
  const scripts = JSON.parse(readFileSync(`${SCRIPTS}/VENDOR.json`, 'utf8')) as VendorRecord;

  it('name the commit they were copied from, and hold the one module', () => {
    expect(scripts.source).toBe('https://github.com/spec-family/spec-core');
    expect(scripts.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(Object.keys(scripts.modules)).toEqual(['mutation']);
    expect(readdirSync(SCRIPTS).sort()).toEqual(['LICENSE', 'README.md', 'VENDOR.json', 'mutation']);
  });

  it('are each the file that was copied, and no other', () => {
    const files = scripts.modules['mutation']?.files ?? {};
    expect(Object.keys(files).length).toBeGreaterThan(0);
    expect(Object.entries(files).filter(([name, hash]) => sha256(`${SCRIPTS}/mutation/${name}`) !== hash).map(([name]) => name)).toEqual([]);
    expect(readdirSync(`${SCRIPTS}/mutation`).sort()).toEqual(Object.keys(files).sort());
  });

  it('are not shipped, mutated or covered here', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { files: string[] };
    expect(pkg.files.filter((entry) => entry.startsWith('scripts/'))).toEqual([]);
    expect(stryker.mutate?.every((pattern) => pattern?.startsWith('src/') === true || pattern?.startsWith('!src/') === true)).toBe(true);
  });
});
