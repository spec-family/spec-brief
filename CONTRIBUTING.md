# Contributing

## Getting started

```bash
npm ci
npm test          # vitest
npm run lint      # tsc --noEmit, strict
npm run build     # emits dist/
npm run selfcheck # spec-brief lints its own briefs
```

Node 22 or later. There are no runtime dependencies and no build step for the
tests: Vitest reads `src/` directly.

npm 10, 11 and 12 install the same tree from the lockfile and run the same
suite. `npm ci` leaves the lockfile as it is under each of them; npm 10's
`npm install` writes it back without the `libc` fields npm 11 and 12 keep, so
a change to the lockfile is made with npm 11 or later.

## The pipeline

```text
files -> brief.ts -> corpus.ts -> rules.ts / collisions.ts / schedule.ts / archive.ts -> report.ts
         one file    all files    findings, the matrix, the waves, a plan                 render
```

| Module | Responsibility |
| --- | --- |
| `text.ts` | Lines, line endings, section-name normalisation, slugs, templates. |
| `literal.ts` | A table's literal types without `as const`, under which no mutant is made. |
| `frontmatter.ts` | spec-core's front-matter reader over a brief's lines: the flat YAML subset, one key edited without touching the rest, and which blocks can be written into. |
| `markdown.ts` | spec-core's scanner in spec-brief's dialect: ATX headings and sections outside block quotes, GFM task boxes, the link destinations archival rewrites. |
| `glob.ts` | Scope patterns over spec-core's `path` dialect: spec-brief's refusals, reading a literal from the tree, where each brace alternative is written, the 0.1 library functions. |
| `scope.ts` | A brief's writable scope, affected less protected; where two scopes meet; patterns the protections cover. |
| `vendor/spec-core/` | spec-core's `pattern` and `markdown` modules, with the `path` and `text` modules they import, copied by its `scripts/vendor.mjs` and verified by hash, with spec-core's `LICENSE`, which the package ships. Never edited here. |
| `links.ts` | Relative paths, and rewriting links when a file moves. |
| `schema.ts` | A small schema language that validates and renders JSON Schema. |
| `config.ts` | What configuration may say, the defaults, and loading. |
| `brief.ts` | One brief: id, status, fields, sections, tasks, banner. |
| `corpus.ts` | Every brief; finding one; dependencies, readiness, cycles. |
| `rules.ts` | The built-in rules. |
| `lint.ts` | Running rules and plugins with configured severities. |
| `collisions.ts` | The collision matrix. |
| `schedule.ts` | Waves by precedence-constrained greedy colouring, the reason for each, and the writes `--write` makes. |
| `trigger.ts` | Whether a deferral's trigger names an event or only a time. |
| `references.ts` | The claims a brief raises and the register rows it awaits, read as `path#name` from the documents named, by spec-core's readings. |
| `integrity.ts` | The freeze hash. |
| `archive.ts` | Planning archival and its reverse. |
| `apply.ts` | Executing a plan as a transaction. |
| `scaffold.ts` | New briefs and the next id. |
| `report.ts` | Pretty, JSON, SARIF, GitHub and GitLab output. |
| `fs.ts`, `git.ts`, `plugins.ts` | The edges: the disk, git, and loading plugins. |
| `engine.ts` | The pieces composed over a real or an in-memory repository. |
| `cli.ts` | Arguments, dispatch, exit codes. |

## Adding a rule

Add it to `RULES` in `src/rules.ts` with an id, a default severity and a
description, add a row to the table between the markers in
`docs/reference/rules.md` and its id to the README's "Checks" table (a test
checks all three agree), and add a test for the case that fires and the
case that must not.

## A pull request and the mutation gate

Every pull request runs the mutants of the lines it adds or changes, on its
merge into main, from the merge base: the `mutation` job in `ci.yml`, which
`all green` requires (spec-core's
[rules for the mutation gate](https://github.com/spec-family/spec-core/blob/main/docs/rules/mutation-gate.md);
[ADR-0009](docs/adr/0009-mutation-testing.md), amended 2026-12-06). It runs
in CI and not on a workstation, and it costs in proportion to the change: a
plan, one start of Stryker, and the shards the mutants need. A pull request
that changes no mutated line still starts Stryker once, so an update of
Stryker or vitest that breaks it fails its own pull request.

It fails on a mutant of a changed line that no test detects (Survived or
NoCoverage) and nothing explains, and on a Timeout of Stryker's clock. A
Timeout of Stryker's hit counter, a mutant that looped, is caught. The
job's summary names each mutant that failed it, by file, line, mutator and
replacement. Answer each one in the pull request:

- kill it, with a test the pull request adds;
- or, where no test can tell it from the code, explain it beside its line,
  one mutant at a time, as
  ``// mutation-equivalent next-line <Mutator> `<original>` -> `<replacement>`: <reason>``.
  The mutant still runs, and a test that kills it later fails the run
  until the comment goes. A `// Stryker disable next-line <Mutator>: <reason>`
  is only for a mutant that cannot run: one mutator, directly above its line.

Every mutant runs weekly, and before each release, against
`mutation-baseline.json`, the record of the undetected mutants known when it
was written, each by file, mutator, text and replacement. A run with one
undetected and not in the record is red; the run's `mutation-report`
artifact has `summary.json`, `survivors.txt` and `baseline.next.json`, the
record it makes. A pull request kills, explains or records each new one; a
mutant gone from the record goes from the next.

A source added under `src/` is mutated without anything being written. A
file left out of the list fails `tests/mutation-gate.test.ts` unless
Stryker makes no mutant of it.

## Releasing

Versions are published by CI from a tag, never from a workstation
([ADR-0010](docs/adr/0010-releases-are-published-by-ci.md)).

1. On a branch, set the version and give it notes:
   `npm version <x.y.z> --no-git-tag-version`, then move the changelog's
   `## Unreleased` entries under `## <x.y.z>`. The unit suite fails until the
   changelog has a section for the version.
2. Merge to main.
3. Tag the merge commit and push the tag:

   ```bash
   git tag -a v<x.y.z> -m "spec-brief <x.y.z>"
   git push origin v<x.y.z>
   ```

The release workflow waits for main's CI of the tagged commit and runs every
mutant of it, and packs nothing until that CI has passed and no undetected
mutant is missing from `mutation-baseline.json`. Where main's run of the
commit failed on a runner or was cancelled, re-run that run (Actions, CI,
the run, Re-run jobs) and then the release's `ci` job. A tag pushed before
main's run of its commit is listed waits ten minutes for it. Then it packs, stages the version on npm
with provenance and makes the GitHub release. Then a maintainer releases it
with a second factor: `npm stage list @spec-family/spec-brief`, `npm stage view <id>`,
`npm stage approve <id>`. A prerelease (`0.3.0-rc.1`) goes out under the `next`
dist-tag. To try the workflow without publishing, run it by hand from main
(Actions, Release, Run workflow): it does everything but the signing, the
upload and the GitHub release. That rehearsal can try another npm than the one
the release pins, without moving the pin: name one exact version in its
`npm_version` input, as in
`gh workflow run release.yml --ref main -f npm_version=12.2.0`. A tag stages
with the pin whatever was rehearsed, and ADR-0010 says what a rehearsal does
and does not show.

The first time, a maintainer adds the trusted publisher on npmjs.com, as
ADR-0010 describes.

## Commits

Conventional Commits, with a body that says why. Never commit on `main`
directly once the repository takes pull requests.
