// @ts-check
/**
 * Mutation testing configuration.
 *
 * Coverage says a line ran. Mutation testing says an assertion pins its
 * behaviour down, which is the property that matters for the parts of this
 * tool that decide things: whether two globs can meet, whether a box is
 * dispositioned, whether a transaction rolls back, whether a finding is an
 * error or a note.
 *
 * @type {import('@stryker-mutator/api/core').PartialStrykerOptions}
 */
export default {
  packageManager: 'npm',
  testRunner: 'vitest',
  vitest: { configFile: 'vitest.mutation.config.ts', related: false },

  // Only the tests that reached a mutated line run for it.
  coverageAnalysis: 'perTest',

  // types.ts is type-only: Stryker makes no mutant of it, and a test holds
  // that of every file left out here (tests/mutation-gate.test.ts).
  // index.ts is re-exports and one function, `definePlugin`, whose body is
  // its one mutant; it was left out as re-exports alone until 2026-10-14.
  // cli.ts is mutated with the rest: the CLI tests drive main() in process.
  // The vendored spec-core is mutated in spec-core, where its oracle is.
  mutate: ['src/**/*.ts', '!src/types.ts', '!src/vendor/**'],

  // Stryker's sandbox rewrites a tsconfig that reaches outside the project,
  // and the rewriter calls a TypeScript API that TypeScript 7's native
  // compiler does not expose. Ours reaches nowhere, so a file that does not
  // exist makes the step a no-op. The same workaround as the sibling tools.
  tsconfigFile: 'tsconfig.stryker-noop.json',

  // Only the mutated sources get "// @ts-nocheck"; the tests stay as written.
  // Nor does the vendored spec-core: a file that gets it no longer has the hash
  // tests/vendor.test.ts checks, and the first hosted full sweep (run
  // 36312377428) failed its initial test run on exactly that.
  disableTypeChecks: 'src/*.ts',

  reporters: ['html', 'json', 'clear-text', 'progress'],
  htmlReporter: { fileName: 'reports/mutation/index.html' },
  jsonReporter: { fileName: 'reports/mutation/mutation.json' },
  clearTextReporter: { allowColor: false, maxTestsToLog: 0, reportScoreTable: true },

  // A hung mutant is a real detection when Stryker's hit counter ends it, and
  // not when this clock does (spec-core's ADR-0010): a loop that no longer
  // ends passes its own switch until the hit limit ends the run, a count that
  // is the same on any runner. This is what a mutant is allowed over its
  // tests' own time before the clock calls it hung. Of the full sweep's 39 to
  // 41 timeouts under the old sweeps five or six were this clock's. A shorter
  // clock costs verdicts: at three seconds the core sweep scored mutants that
  // survive, and mutants a test kills, as timed out (ADR-0009, amended
  // 2026-10-11).
  timeoutMS: 20000,
  // No concurrency here: the family's workflow runs four mutants at once, one
  // to each of the hosted runner's four cores (`--concurrency 4`). A fixed
  // eight on that runner once slowed every mutant enough that 85 of the
  // workstation's survivors timed out there, when a timeout counted as a kill.
  // The initial run is the whole suite in one process. Its git tests spawn
  // git dozens of times, which is seconds on a host that scans every process.
  dryRunTimeoutMinutes: 30,

  // The score is reported and never a gate: a pull request fails on a mutant
  // of a line it changed that is undetected and unexplained, and the weekly
  // run on one new against mutation-baseline.json (spec-core's ADR-0010;
  // ADR-0009, amended 2026-12-06). The family's plan refuses a `break`.
  thresholds: { high: 99, low: 97, break: null },
};
