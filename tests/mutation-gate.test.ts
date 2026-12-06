/**
 * What the mutation gate reads, and when it runs: the Stryker configuration
 * held to the sources, and the workflows to spec-core's (spec-core's
 * ADR-0010; ADR-0009, amended 2026-12-06).
 *
 * Until 2026-10-14 a pull request ran no sweep, and one file that defines a
 * value was in no sweep's list under a comment that called it re-exports
 * (ADR-0009, amended 2026-10-14). No run says so: a run says what it read,
 * and nothing of what it was never handed or never started for. So the
 * arrangement is held here. A source of which Stryker makes a mutant is in
 * the list, every pull request runs the mutants of the lines it changes,
 * every mutant runs weekly and before a release, and the workflow those
 * runs call is the one the vendored scripts came with.
 *
 * This file reads the disk and loads Stryker's instrumenter, and in a
 * mutation run's sandbox the sources it would read are Stryker's copies: it
 * is not in the mutation suite.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { configProblems, readBaseline } from '../scripts/vendor/spec-core/mutation/lib.mjs';
import { matchGlob, parseGlob } from '../src/glob.js';
import stryker from '../stryker.config.mjs';
import vitestMutation from '../vitest.mutation.config.js';
import { instrumenter } from './instrumenter.js';
import { under, written } from './workflows.js';

const ROOT = join(import.meta.dirname, '..');
const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');

/** Whether a `mutate` list holds a file: a pattern names it, and none written after a `!` does. */
function holds(patterns: readonly string[], file: string): boolean {
  const names = (pattern: string): boolean => {
    const parsed = parseGlob(pattern);
    return parsed.ok && matchGlob(parsed.glob, file);
  };
  return patterns.some((pattern) => !pattern.startsWith('!') && names(pattern)) && !patterns.some((pattern) => pattern.startsWith('!') && names(pattern.slice(1)));
}

const mutated = (stryker.mutate ?? []).filter((pattern) => pattern !== undefined);

/** This repository's own sources, at any depth. The vendored spec-core is mutated in spec-core (tests/vendor.test.ts). */
const sources = readdirSync(join(ROOT, 'src'), { recursive: true, encoding: 'utf8' })
  .map((name) => `src/${name.replaceAll('\\', '/')}`)
  .filter((file) => file.endsWith('.ts') && !file.startsWith('src/vendor/'))
  .sort();

/**
 * The files a list leaves out of which Stryker would have made a mutant,
 * each with how many: what a run by that list never reads.
 */
async function unread(patterns: readonly string[], files: readonly string[]): Promise<string[]> {
  const instrument = await instrumenter();
  const found: string[] = [];
  for (const file of files.filter((name) => !holds(patterns, name))) {
    const made = (await instrument(file, read(file))).length;
    if (made > 0) found.push(`${file}: ${made} mutant(s) that no run makes`);
  }
  return found;
}

/** spec-core's workflow, pinned by the commit the vendored scripts were copied from. */
const VENDORED = (JSON.parse(read('scripts/vendor/spec-core/VENDOR.json')) as { commit: string }).commit;
const CALL = `uses: spec-family/spec-core/.github/workflows/mutation.yml@${VENDORED}`;

describe('what the gate mutates', () => {
  it('is every source Stryker makes a mutant of: a file the list leaves out has none', async () => {
    expect(sources).toEqual(expect.arrayContaining(['src/cli.ts', 'src/index.ts', 'src/literal.ts', 'src/types.ts']));
    expect(await unread(mutated, sources)).toEqual([]);
  });

  it('is found short by a list that leaves out a file with a value, as index.ts was left, and not by one that leaves out types alone', async () => {
    // The list as it stood: index.ts was called re-exports, and holds `definePlugin`.
    const short = await unread([...mutated, '!src/index.ts'], sources);
    expect(short).toHaveLength(1);
    expect(short[0]).toMatch(/^src\/index\.ts: [1-9]\d* mutant\(s\) that no run makes$/);
    // A file of types is no finding wherever it is left out, and a file a list holds is not asked about.
    expect(await unread(['src/**/*.ts', '!src/types.ts'], ['src/types.ts'])).toEqual([]);
    expect(await unread(['src/**/*.ts'], ['src/index.ts'])).toEqual([]);
  });

  it('takes a source added later, at the top or under a directory of its own, and not the vendored spec-core', () => {
    for (const later of ['src/later.ts', 'src/later/part.ts']) expect(holds(mutated, later), later).toBe(true);
    expect(holds(mutated, 'src/vendor/spec-core/pattern/glob.ts')).toBe(false);
  });

  it("holds nothing the family's plan refuses: no exclusion of a mutator, no ignorer, no incremental file and no break", () => {
    // The plan refuses these too, on the pull request that adds one; here
    // `npm test` says so before a push.
    expect(configProblems(stryker as Record<string, unknown>)).toEqual([]);
    expect(configProblems({ ...stryker, thresholds: { break: 97 } } as Record<string, unknown>)).toHaveLength(1);
  });

  it('keeps this file out of the mutation suite, where it would read the sources as Stryker wrote them', () => {
    expect(vitestMutation.test?.exclude).toContain('tests/mutation-gate.test.ts');
  });
});

describe('when the gate runs', () => {
  const ci = under(written(read('.github/workflows/ci.yml')), 'jobs');
  const lines = written(read('.github/workflows/mutation.yml'));
  const weekly = under(lines, 'jobs');
  const release = under(written(read('.github/workflows/release.yml')), 'jobs');

  it("is every pull request, on the lines it changes from its merge base, through spec-core's workflow at the vendored scripts' commit", () => {
    expect(VENDORED).toMatch(/^[0-9a-f]{40}$/);
    expect(under(ci, 'mutation')).toEqual([
      "if: github.event_name == 'pull_request'",
      CALL,
      'with:',
      '  scope: diff',
      '  base: origin/${{ github.base_ref }}',
      '  gate: true',
    ]);
    // Required through the one check the ruleset names; on a push to main the
    // job is skipped, which that check passes.
    expect(under(ci, 'all-green')).toContain('needs: [test, coverage, mutation]');
  });

  it('is every mutant weekly and before a release, set beside the record of those known, and on no push', () => {
    expect(under(lines, 'on')).toEqual(['schedule:', "  - cron: '0 3 * * 1'", 'workflow_dispatch:', 'workflow_call:']);
    expect(under(weekly, 'full')).toEqual([CALL, 'with:', '  scope: full', '  baseline: mutation-baseline.json', '  gate-baseline: true']);
    // The record parses as the report reads it.
    expect(readBaseline(JSON.parse(read('mutation-baseline.json')))).toBeInstanceOf(Map);
    // The release packs nothing the run has not passed.
    expect(under(release, 'sweep')).toEqual(['uses: ./.github/workflows/mutation.yml', 'permissions:', '  contents: read']);
    expect(under(release, 'pack')[0]).toBe('needs: [ci, sweep]');
    expect(under(release, 'publish')[0]).toBe('needs: pack');
    expect(under(release, 'github-release')[0]).toBe('needs: [pack, publish]');
  });

  it('calls spec-core at the one commit everywhere, which Dependabot leaves to a re-vendor', () => {
    const calls = ['ci.yml', 'mutation.yml', 'release.yml'].flatMap((name) =>
      written(read(`.github/workflows/${name}`)).flatMap((line) => (/spec-family\/spec-core/.test(line) ? [`${name}: ${line.trim()}`] : [])),
    );
    expect(calls).toEqual([`ci.yml: ${CALL}`, `mutation.yml: ${CALL}`]);
    const actions = under(written(read('.github/dependabot.yml')), 'updates').join('\n');
    expect(actions).toContain("- dependency-name: 'spec-family/spec-core*'");
  });

  it('has no other run of Stryker: no script or workflow starts one but through the vendored configuration', () => {
    const scripts = (JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts;
    expect(Object.entries(scripts).filter(([, script]) => /\bstryker\b/.test(script))).toEqual([['test:mutation', 'stryker run']]);
    for (const name of ['ci.yml', 'mutation.yml', 'release.yml']) expect(read(`.github/workflows/${name}`), name).not.toMatch(/stryker run/);
  });
});
