# AGENTS.md

Working agreements for this repository. Short on purpose: the ADRs in
`docs/adr/` carry the reasoning, `CONTRIBUTING.md` carries the map, and
spec-core's rules on
[how a tool runs](https://github.com/spec-family/spec-core/blob/main/docs/rules/tool-runs.md),
[what it writes](https://github.com/spec-family/spec-core/blob/main/docs/rules/tool-output.md),
[documents and their status](https://github.com/spec-family/spec-core/blob/main/docs/rules/document-status.md) and
[names, documents and releases](https://github.com/spec-family/spec-core/blob/main/docs/rules/tool-releases.md)
are the contract every spec-* tool keeps.

## Invariants

These are not preferences. Breaking one is a decision that needs an ADR.

- **Zero runtime dependencies.** `dependencies` is empty and every import in
  `src/` is relative or `node:`. `tests/source.test.ts` holds both
  ([ADR-0001](docs/adr/0001-no-runtime-dependencies.md)).
- **The brief is the record.** No status file, no manifest, no generated
  index committed to the tree, no git writes
  ([ADR-0002](docs/adr/0002-the-brief-is-the-record.md),
  [ADR-0004](docs/adr/0004-archival-is-a-planned-transaction.md)).
- **I/O stays at the edges.** `cli.ts`, `engine.ts`, `fs.ts`, `git.ts` and
  `plugins.ts` meet the disk, git or the process. Everything else is a pure
  function of its arguments. `tests/source.test.ts` holds that list.
- **Nothing takes longer than its input.** No user-supplied pattern compiles
  to a `RegExp`; globs run on spec-core's automata, and a question about two
  scopes has a budget and answers `undecided` at it, which is reported, never
  resolved by a guess ([ADR-0005](docs/adr/0005-scopes-collide-by-intersection.md)).
  Every loop ends by construction.
- **`src/vendor/` is spec-core's.** Never edited here: change spec-core and
  run its `scripts/vendor.mjs --into`. `tests/vendor.test.ts` holds every file
  to its hash, and neither coverage nor mutation counts it.
- **A run that cannot be trusted exits 2.** A configuration that does not
  load, an unknown key or rule, a briefs directory that does not exist. Never
  fall back to defaults and report clean.
- **Native ESM, TypeScript 7, Node >= 22.** `strict`,
  `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, no `any`.
- **LF line endings, no control characters.** Held by a test. Write escapes
  for anything invisible; the files are read by people and by diff tools.
- **Releases come from a tag, through CI.** Never `npm publish` from a
  workstation; the release workflow stages it with provenance, and a
  maintainer approves it with a second factor
  ([ADR-0010](docs/adr/0010-releases-are-published-by-ci.md)).

## Verification

All of these pass before anything is called done.

```bash
npm run lint            # tsc --noEmit
npm test                # vitest
npm run build
npm run selfcheck       # spec-brief lints this repository's own briefs
```

Mutation testing is not in that list, and is not run on a workstation. It
is the family's gate (spec-core's
[rules for the mutation gate](https://github.com/spec-family/spec-core/blob/main/docs/rules/mutation-gate.md);
[ADR-0009](docs/adr/0009-mutation-testing.md), amended 2026-12-06): the
`mutation` job in `ci.yml` runs, on every pull request, the mutants of the
lines it changes, and fails on one that no test detects and no comment
explains, and on a Timeout of Stryker's clock.
A stop on time alone is no verdict yet: the shard reruns it alone, with
every limit four times wider (`MUTATION_LIMIT_FACTOR`, which
`vitest.mutation.config.ts` multiplies its bounds by), and the rerun's
result is the mutant's (spec-core's
[stops-on-time-are-rerun](https://github.com/spec-family/spec-core/blob/main/docs/rules/mutation-gate.md#stops-on-time-are-rerun)).
spec-core's workflow runs the job,
pinned at the commit the scripts under `scripts/vendor/spec-core/` came
from; `tests/mutation-gate.test.ts` holds the two together, and a re-vendor
moves both. Every mutant runs weekly and before each release
(`mutation.yml`), against `mutation-baseline.json`, the record of the
undetected mutants known; one not in it turns the run red. An equivalent
mutant is explained beside its line, one at a time, with
`// mutation-equivalent next-line <Mutator> ...: <reason>`, which still
runs; a `Stryker disable` is only for a mutant that cannot run, and names
one mutator and a reason. `CONTRIBUTING.md` says what a pull request
answers for. ADR-0009 also says why a unit test must not read the disk or
spawn a process: under per-test coverage, one that does is run for every
mutant it reaches. A mutant's test files run the quickest first
(`vitest.mutation.config.ts`), and a static mutant that survives runs them
all: `tests/mutation-order.test.ts` holds the order, and `npm test` does not
run in it. The mutation suite's own test bound sits under Stryker's clock, so
a test left waiting fails, a kill, before the clock calls a Timeout.

The coverage floors in `vitest.config.ts` sit below the last measurement.
They move up with the measurement and never down to make a change pass. The
mutation score is reported and holds nothing: `thresholds.break` is `null`,
and the gate's plan refuses another.

Nothing a mutator reads stands under a TypeScript `as`: Stryker makes no
mutant there, `as const` included, so a score says nothing of it. Put the
cast on a name, or write `!`, `satisfies`, an annotation, or `literal` from
`src/literal.ts` for a table's literal types.
`tests/mutation-unmeasured.test.ts` fails a source that has such a place,
and the weekly mutation run reads its merged report for one
(`scripts/mutation-unmeasured.mjs`; ADR-0009, amended 2026-10-12).

A mutation run counts a test that failed, and a test file that did not load has
none: a mutant under which a module throws as it loads is killed only by a
test of a file that still loads. `tests/literal.test.ts` imports `literal`
and nothing else under `src/` for that reason, which `tests/source.test.ts`
holds, and `tests/catalogue.test.ts` imports the CLI inside a test
(ADR-0009, amended 2026-10-12).

Vitest is on 5 here since 2026-11-09, when Stryker 10.1's runner read its
test names and both sweeps of the change read as main's; ADR-0009 has the
measurement. Vitest 5's cache keeps a failure from a narrowed run, so the
order keeps its own record of the file that failed last, by a reporter,
`lastRun`, named in the mutation suite. It has no `onInit`: vitest 5 calls
that at the start of every run, and it would empty the record before each
sort.

Run a tool through `npm run <script>` or `npx --no-install <tool>`, never a
bare `npx <name>`: before `npm ci` that fetches whatever the registry has
under the name. `.npmrc` has npm stop there instead, and `tests/npm.test.ts`
holds both. One of the family's own tools takes its package's full name
(spec-core's
[full-package-names](https://github.com/spec-family/spec-core/blob/main/docs/rules/tool-releases.md#full-package-names)).

Every job names the image it runs on, never a `-latest` label, which GitHub
moves: the suite's matrix runs Ubuntu 24.04 and 26.04, and coverage, the
mutation runs and the release stay on `ubuntu-24.04`, where their numbers were
measured. `tests/runner-images.test.ts` fails a label that names no image
and a gate that leaves its own. spec-core's
[runner-images-named](https://github.com/spec-family/spec-core/blob/main/docs/rules/tests-and-toolchain.md#runner-images-named)
has the labels, and
[image-moves-on-purpose](https://github.com/spec-family/spec-core/blob/main/docs/rules/tests-and-toolchain.md#image-moves-on-purpose)
the steps that move one in the matrix.

## Design rules

- **False positives cost more than misses.** When the evidence is ambiguous,
  stay quiet or lower the severity. A collision report that cries wolf is
  switched off.
- **One defect is one finding.** A protected file changed is reported as
  protected, not again as out of scope; a self-dependency by `dependency`, not
  again by `dependency-cycle`.
- **A finding names the place to fix and the next action.** Every refusal has
  a hint.
- **Prefer configuration to code** for anything two repositories do
  differently ([ADR-0003](docs/adr/0003-conventions-are-configuration.md)).

## Testing

New behaviour needs a test that fails without it, and a heuristic needs a test
for the case that must not match. Assert decisions, not shapes. A test that
writes to disk writes under the system temporary directory, in a path named
for its process (`tests/helpers.ts`), because Stryker runs a file in several
workers at once. Parsing code is checked against something outside itself: the
glob intersection against brute-force enumeration, the archival against its
own reverse.

## Prose

Comments explain why, never what. No exclamation marks, no hedging. The same
for diagnostics and commit bodies.
