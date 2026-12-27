# Changelog

Notable changes, newest first. Before 1.0, a minor release (0.2 to 0.3)
carries anything that can turn a passing run red or change what a script
reads - a finding not reported before, a changed exit code, input refused
that was accepted, a flag, key or JSON field removed or renamed a minor
release after that was announced - and new features; a patch release carries
only fixes that report less, crashes, speed and documentation, so `^0.3.0`
takes no release that can turn a run red. A security fix is the exception: it
goes out as a patch of the latest minor even where a run that passed then
fails, and its entry ends with an `Upgrading:` line that says what can now
fail. This is the family's policy, spec-core's
[version-says-what-changes](https://github.com/spec-family/spec-core/blob/main/docs/rules/tool-releases.md#version-says-what-changes)
and [deprecated-before-removed](https://github.com/spec-family/spec-core/blob/main/docs/rules/tool-releases.md#deprecated-before-removed);
releases up to 0.2.7 came before it, and several of their patches changed
what a run reports.

## 0.18.0

`id-prefix` cuts an id where spec-harness ends the id it reads from a
branch, so `rotate` beside `rotate.v2` or `rotate_v2` now fails `lint`, and
`new` and `archive` refuse it. Numeric ids of 16 digits or more compare by
every digit, and a refusal of `new` cuts a long file name. Each entry says
how to upgrade.

### Changed

- **`id-prefix` cuts an id where spec-harness ends the id it reads from
  a branch, and nowhere else.** spec-harness, 0.28.0 and 0.29.0 alike,
  reads a branch's id only as far as the letters, digits and hyphens its
  name opens with, so a branch named for `rotate.v2` or `rotate_v2` is
  read as `rotate`, and was taken for that brief without a word. Two
  such ids are now reported, on both briefs, and `new` refuses one; the
  message names the character the longer id is cut before,
  `cut before "."`, where it said `cut before a hyphen` alone. Its hint
  and `new`'s refusal say the branch names the other brief to
  spec-harness, beside its own or in its place: where the longer holds a
  character spec-harness stops at, it is never read whole. Only an id
  written by hand or passed to `new --id` can hold one; a numbered id,
  or one `new` makes from a title, cannot. Such a pair now fails `lint`,
  and `archive` refuses either brief. A pair cut before a hyphen past
  that run, `rotate.v2` and `rotate.v2-x`, or `über` and `über-x`, whose
  first letter already ends it, is no longer reported, nor refused by
  `new`, since spec-harness reads neither id whole.
  Upgrading: give one of the pair another id, or set
  `"rules": { "id-prefix": "off" }` in `.spec-brief.json`. A script that
  matches `names both briefs, and spec-harness refuses it` in the hint, or
  `would name both` in `new`'s refusal, must match the new text, for the
  pairs reported before too.

### Fixed

- **Two numeric ids of 16 digits or more are compared by every digit.**
  Read as a JavaScript number, `9007199254740993` and `9007199254740992`
  were one id to `duplicate-id`, `id-prefix`, a dependency and
  `--depends-on`, and every number of more than 309 digits was the same
  one. An id of digits is now its digits without leading zeros, as
  spec-harness compares them, in time linear in its length.
  Upgrading: a dependency that named an id of 16 digits or more by a near
  number now finds none; write the id's own digits.
- **A refusal of `new` that names the file it would write shows the name
  cut to 80 characters**, as it shows an id: `would be no brief` printed
  the whole path, whose name holds the whole `--id`, so a megabyte `--id`
  gave a megabyte line. `already exists` is cut the same way, and the
  directory is shown whole.
  Upgrading: nothing to do.

### Development

- The vendored spec-core is at e512206. One comment in `records/vector.ts`
  changed, and no code.
- `tests/mutation-order.test.ts` holds what vitest's cache gave the order
  before it holds the order a worker started with the sandbox's record ran
  in. A Windows runner once ran `short` first there (brief#116), which
  either of two reads would give if it found nothing: vitest's of its cache,
  or the order's of its record, both silent. 61 runs on a Windows
  workstation did not repeat it; the next failure names which read it was.

## 0.17.0

A brief can be named by a slug, `rotate-tokens`, where a repository sets
`"id": { "style": "slug" }`, as dev-method 1.10.0 names its records. Nothing
changes under the default. Seven things a run or a script can see change,
each under Changed with how to upgrade; spec-core's `records` module,
copied at e476c8b, reads every name and date
([the record](https://github.com/spec-family/spec-brief/blob/main/docs/records/2026-12-13-a-brief-id-can-be-a-slug.md)).

### Added

- **`id.style`: `"number"`, the default, or `"slug"`.** Under `"slug"`,
  `new` takes `--id`, or makes a slug of the title, cut at a word to 100
  characters, and allocates no number. It refuses an id spec-core's grammar
  does not call a slug (a single word, upper case, a digit or a date first)
  with the reason, and asks for `--id`. The file is named by the slug
  whole, `briefs/rotate-tokens.md`, and with `source: "frontmatter"` the
  slug is its `id` too. Every brief already there, numbered or not, live or
  archived, reads as it did. The reference's
  [slug ids](docs/reference/configuration.md#slug-ids) has a configuration
  that reads them: `files` must match a slug's name.
  Upgrading: nothing to do. To name new briefs by slugs, set
  `"id": { "style": "slug" }` and `"files": "*.md"`.
- **`new --format json` gives `id` and `idFrom`** beside `file`: the id
  written, and where it came from, `option` (`--id`), `next` (the next free
  number) or `title` (a slug made of the title). `schemaVersion` stays 3: a
  field is added, none changes.
  Upgrading: nothing to do.
- **The library exports `Created` and `IdSource`**, the types of what
  `BriefEngine.create` answers: `file`, `content`, `id` and `idFrom`.
  Upgrading: nothing to do.

### Changed

- **`id-prefix`, an error, on any style: two ids one of which is the other
  cut before a hyphen.** `rotate` beside `rotate-tokens`, live or archived,
  and `012` beside `12-x`, numbers compared by value: a branch named for
  the longer, `brief/rotate-tokens`, names both briefs, and spec-harness
  0.28.0 refuses it. It is reported on both briefs, each naming the other,
  since a slug holds no number to say which is the newer, and `new` refuses
  such an id. An existing pair now fails `lint`: the numbers `new`
  allocates hold no hyphen, so only ids written by hand can be one.
  30 lint rules and 7 collision rules.
  Upgrading: give one of the pair another id, or set
  `"rules": { "id-prefix": "off" }` in `.spec-brief.json`.
- **A configuration with `"style": "slug"` and a separator a slug can hold
  is refused**, exit 2, with `source: "filename"`: an id is read up to the
  first separator, so under `-` the file `rotate-tokens.md` would be the
  brief `rotate`. Any letter a-z, digit or hyphen in `id.separator` is
  refused, and the message names it. No configuration loaded with the key
  before.
  Upgrading: keep the default separator, `_`, or choose one with none of
  those characters.
- **A date is read as spec-core reads one: a day of the calendar written
  `YYYY-MM-DD`, its year from 1000 on.** `new --date`, `archive --date`
  and the engine's `create` and `planArchive` took `0999-12-31` and
  `0000-01-01`, which a round trip through `Date` kept; each is refused now,
  exit 2, with `"0999-12-31" is not a date written YYYY-MM-DD: the year is
  before 1000`. Every other date is taken or refused as it was, and
  `SOURCE_DATE_EPOCH` gives none before 1970. A refusal of a text written
  `YYYY-MM-DD` now names each part that is wrong, the year, the month or
  the day: `"2026-02-30" is not a date written YYYY-MM-DD: 2026-02 has no
  day 30`.
  Upgrading: write a year from 1000 on; a script that matches the refusal
  matches its start.
- **`new` says the slug it made of a title**, on a line after
  `wrote <file>`, for the writer to keep or replace: dev-method makes no
  slug without a word. Only under `"style": "slug"` and without `--id`;
  every other `new` prints what it did.
  Upgrading: a script that reads `new`'s text for the file reads its first
  line, or `--format json`'s `file` and `id`.
- **`new` writes no brief the configuration would not read.** A name
  `files` does not match, or one an `exclude` pattern matches, was written
  and then read by no command; it is refused now, exit 2, naming the key
  and the pattern, and nothing is written. The default `files`,
  `[0-9]*.md`, matches every name with a number `new` allocates, or an
  `--id` that opens with a digit, and no slug's: `new Z --id word` wrote
  `briefs/word_z.md`, which no command read, and is refused now.
  Upgrading: set `files` and `exclude` to match the names `new` writes.
- **`duplicate-id` under the slug style asks for another slug**, where it
  asked for the next free number, which the style does not allocate.
  Upgrading: nothing to do.
- **A refusal of `new` shows an id, a title or a date of more than 80
  characters cut**, its first 80 and an ellipsis, and so does `id-prefix`:
  given a megabyte, each printed a megabyte.
  Upgrading: nothing to do.

### Development

- **The mutation gate's scripts follow spec-core 488c1b4: a stop on time
  alone is rerun before it counts.** After its first pass, each shard of a
  mutation run reruns alone, with every time limit four times wider, the
  mutants Stryker's clock stopped and those an equivalence comment names
  that a test's own time limit killed, and takes each rerun's result; a
  mutant whose rerun does not finish keeps its first.
  `vitest.mutation.config.ts` multiplies its bounds by
  `MUTATION_LIMIT_FACTOR`, which the rerun sets, and the report counts
  kills by their evidence and the stops the rerun overturned (spec-core's
  ADR-0010, 2026-12-12; ADR-0009, amended 2026-12-12). Development
  tooling only: nothing spec-brief decides or reports changed. Upgrading:
  nothing to do.

## 0.16.0

What 0.15.0 warned of now fails a run without `--strict`: `empty-scope`,
`glob-mistyped` and `writes-protected` are errors, `scope-changed` refuses
the archival unless a plugin waives it, and `schedule` reports a cycle
through a deferred brief at the rule's severity, an error by default.
Every JSON document writes `toolVersion` where it wrote `version`, at
`schemaVersion` 3. `matrix` gains `collision-case`, for two briefs of one
wave that name one file in two cases, and `archive` gains
`other-scope-changed`, for a round that changed another brief's scope;
both are warnings. The `sarif`, `github` and `gitlab` formats are written
by spec-core's `report`, and spec-core proves more pairs of patterns apart.
Each breaking entry says how to keep the old behaviour. No exit code
changes meaning, and no JSON field but `version`, which is renamed.

### Breaking

- **`empty-scope`, `glob-mistyped` and `writes-protected` are errors.** They
  were warnings in 0.15.0, which failed a run only under `--strict`: an
  active brief whose `affectedFiles` is written and empty, a scope pattern
  that matches nothing as written and would with its case ignored or is a
  list written as one value, and a brief that may write what another of its
  wave protects now fail `lint` and `matrix` without it. Run over six
  repositories that use spec-brief, none of the three found anything to
  report, so no run there turns red.
  Upgrading: fix what each reports, or keep it a warning with
  `"rules": { "empty-scope": "warning" }` (and the same for the others) in
  `.spec-brief.json`.
- **`scope-changed` is an error, and refuses the archival.** A round that
  dropped a pattern from its own brief's `protectedFiles`, or added one to
  its `affectedFiles`, was archived with a warning; it is now refused, as a
  protected file changed is, unless a plugin waives it by the pattern. A
  plugin's `waive` hook now finds it among `findings`, the refusals, and in
  `warnings` only where the configuration lowers the rule.
  Upgrading: restore the scope the round started with, have the person who
  approved the brief rule on the change (spec-harness `escalate`), or keep it
  a warning with `"rules": { "scope-changed": "warning" }`.
- **`schedule` reports a dependency cycle through a deferred brief at the
  rule's severity**, an error by default, as `lint` does; 0.15.0 lowered it
  to a warning. The cycle's briefs are placed as before.
  Upgrading: remove the dependency that is not real, or set
  `"rules": { "dependency-cycle": "warning" }`.
- **Every JSON document writes `toolVersion`, and no longer `version`;
  `schemaVersion` is 3.** spec-core's ADR-0005 (amended 2026-11-12) gives the
  family one envelope - `tool`, `toolVersion`, `schemaVersion`, `command` -
  where `version` meant the tool's release in two tools and the document's
  version in a third. The round-29 step that wrote both was skipped here, so
  the field is renamed in one release. Nothing else in any document changes.
  spec-harness 0.26.0 already reads `schemaVersion` 3.
  Upgrading: a script that reads `version` from `--format json` reads
  `toolVersion`; one that checks `schemaVersion` accepts 3.

### Added

- **`collision-case`, a warning: two briefs of one wave that name one file
  in two cases.** `src/Loans.js` in one brief and `src/loans.js` in another
  never collided, since scopes compare case-sensitively; Windows and macOS
  hold the two as one file, so a checkout there clashes once both rounds
  land. `matrix` lowers both scopes for a pair that neither collides nor is
  undecided as written, and reports a pair that then meets once, on the
  later brief, marked `C` in the grid and listed under `caseCollisions` in
  each wave of `--format json`. A pattern whose lower case does not parse
  says nothing, and `schedule` moves no brief for it (ADR-0005, amended
  2026-12-06).
  29 lint rules and 7 collision rules.
  Upgrading: write the two names in one case, or set `"collision-case":
  "off"` in `.spec-brief.json`.

- **`other-scope-changed`, a warning: a round that changed another brief's
  scope.** `archive` left every brief out of its scope checks, so a round
  that rewrote another active or deferred brief's `affectedFiles` or
  `protectedFiles` said nothing. Each such change, wider or narrower, is now
  a finding on the brief archived, naming the other brief, the field and the
  pattern; a draft is left out. No plugin waives it, and `--strict` refuses
  it (ADR-0004, amended 2026-12-06).
  Upgrading: restore the other brief's scope, or have its approver rule on
  the change; `"other-scope-changed": "off"` silences it.

### Changed

- **The `sarif`, `github` and `gitlab` formats are written by spec-core's
  `report`, and colour is decided by its `color`,** the module every tool of
  the family moves to. Two things a pipeline can see change. A SARIF log's
  driver gives `semanticVersion` beside `version`. A finding whose message
  ends with a full stop and has a hint was written `message.. hint` in all
  three; it is written `message. hint`. GitLab fingerprints are hashed as
  before, so no issue reopens, and colour answers as before for every
  environment.
- **Two scope patterns are proved apart by spec-core.** Its witness search
  now asks first what each pattern fixes - the directories its matches lie
  under, and how its last name starts and ends - and spec-brief's own copy
  of that question is gone. spec-core reads a pattern's parsed tokens where
  spec-brief read its text, so it proves more pairs apart: an escaped
  character, which spec-brief left to the search, is a literal one of the
  name. A pair the search would have left `collision-undecided` at its
  budget can now be proved apart, never the other way.
- **Lines are numbered in less than half the time.** spec-core's `text`
  finds each line end with the engine's own search, where it read the
  file a character at a time. Every line and column a finding gives is
  the same.
- **The mutation gate's scripts follow spec-core 9eaf687.** A full run
  can hold a worker's crash where a baseline of schemaVersion 2 records
  the mutant as a crash or a Timeout of the clock, and the baseline it
  writes records each entry's kind. `mutation-baseline.json` stays at
  schemaVersion 1, which reads as before, until a full run records it
  again. The vendored Markdown scanner, at spec-core 6d60c9c, changed
  in comments only.
  Development tooling only: nothing spec-brief writes or reports changed.
  Upgrading: nothing to do.
- **The vendored modules follow spec-core 91b3ac4, whose loops end
  under every mutant.** In `markdown/`, `pattern/` and `text/lines.ts`,
  an index a function hands back is taken with `| 0` where a loop reads
  it, and the loops a mutant could keep going are bounded or check before
  each turn that they moved on. spec-core's differentials over its corpus
  found every scan and every match the same, and its benchmark read the
  scan within noise. Development only: nothing spec-brief checks or reports
  changed. Upgrading: nothing to do.

### Development

- **The mutation gate is the family's.** A pull request runs the mutants of
  the lines it changes and fails on one no test detects and no comment
  explains, and on a Timeout of Stryker's clock; every mutant runs weekly
  and before each release against `mutation-baseline.json`. The two sweeps,
  their `break` and the comparison with main's report are gone (spec-core's
  ADR-0010; ADR-0009, amended 2026-12-06). Development only: nothing the
  package ships changes. Upgrading: nothing to do.
- **A release reads main's CI of the commit it stages,** and no longer runs
  every leg again; a push to main no longer ends the CI run of the push
  before it (ADR-0010, amended 2026-12-06). A tag pushed before that run is
  listed waits ten minutes for it, rather than fail. Development only.
- **Three loops end under every mutant.** Tarjan's components took a
  brief off the stack until they met it, the cycle's path walked back
  through a record of where each brief came from, and the schedule found
  the next brief and took it out apart: a mutant that removed the push,
  the record or the removal ran on until Stryker's clock called a
  Timeout. A component is taken with one `splice`, the path is queued with
  each brief, and the schedule takes the brief out as it finds it; the
  three mutants are fast kills and leave `mutation-baseline.json`.
  Development only.

## 0.15.0

A brief that cannot be read whole no longer passes for one that protects
nothing: each row of `list --format json` carries `problems`, which
spec-harness reads to hold a write. `archive` reports a round that
loosened its own brief's scope as `scope-changed`, which a plugin may
waive by the pattern. `lint` gains `encoding`, `empty-scope` and
`glob-mistyped`; `matrix` gains `writes-protected`, for a brief that
writes what another of its wave protects, and takes time that grows with
the pairs of patterns alone. The configuration takes spec-graph's `warn`
and `info`, and `--format human` is `pretty`. The new findings are
warnings, which fail a run only under `--strict`, except `encoding`, an
error in place of the errors such a brief already had; `scope-changed`
and `empty-scope` become errors in round 30. No exit code and no JSON
field changes meaning: `problems` and `protectedWrites` are new.

### Security

- **`list --format json` says which briefs were not read whole.** A field
  whose value could not be read was listed as empty: with
  `protectedFiles: [src/loans.js, docs/**` and the `]` missing, the row read
  `"protectedFiles": []`, the same as a brief that protects nothing, and
  spec-harness, which guards writes by that list, let every write through.
  The same held for a pattern that starts with `/`, a YAML anchor, front
  matter never closed, TOML, a UTF-16 brief and one whose lines end with a
  carriage return alone. Each row now carries `problems`: the rule, the
  field (`null` for the text or the block as a whole), the line and the
  message of each, empty for a brief read whole, whatever the configuration
  sets the rules to. The pretty table names such briefs beneath it. No field
  changes meaning: an unreadable list is still `[]`.
- **`scope-changed`: a round can no longer loosen its own brief unseen.**
  A round that dropped a file from its brief's `protectedFiles` on its own
  branch, then changed the file, was reported as out of scope at most, a
  warning, and `spec-harness audit` passed it. `archive` now compares the
  brief with its copy where the changes are measured from, the merge base
  with `--base` or the commit's parent with `--commit` alone, and reports
  each pattern `protectedFiles` no longer covers and each `affectedFiles`
  gained, naming the pattern and the files it let through. Only the scope
  fields are compared, by what they cover: a tick, a ruling row, the banner
  or a pattern rewritten to say the same is no change. A warning, which
  `--strict` refuses; it becomes an error in round 30. A file whose
  protection was dropped is reported there and not again as out of scope.
- **A plugin may waive `scope-changed`**, by the pattern, as spec-harness
  will for a signed ruling. A `waive` hook is handed the plan's
  `scope-changed` warnings as `warnings`, beside the refusals in
  `findings`, which are as they were, and is asked when there is one.
  `Git` gains an optional `fileAt`; a git without it compares nothing.

### Added

- **`encoding`**, an error: a brief that is UTF-16, or whose lines end with
  a carriage return alone, gets this one finding and no other. It was
  reported as missing its status and every section, which sent the reader
  to fix what was never wrong; such a brief failed lint before and fails it
  now, by its real cause. A lone CR among LF lines, read as a space, which
  in the front matter joins two fields into one, is a warning at the first
  line holding one. With the rule `off`, the other rules speak as before.
- **`empty-scope`**, a warning: an active brief whose `affectedFiles` is
  written and empty, as `new` writes it to be filled, passed `lint` and
  `--strict`, while nothing bounded what its round wrote and `matrix` only
  noted it as unscoped, which `--format github` shows only under
  `--verbose`. A brief that writes no `affectedFiles` at all is not told
  so. It becomes an error in round 30.
- **`glob-mistyped`**, a warning: a scope pattern that matches no file,
  and would with its case ignored (`src/Loans.js` where the tree has
  `src/loans.js`, as after a `git mv` that changed the case), or that holds
  a comma outside braces, a list written as one value. Either protected
  nothing in `protectedFiles` with only a `glob-matches-nothing` note,
  which this replaces for such a pattern.
- **`writes-protected`**, a `matrix` warning: a brief in a wave whose
  `affectedFiles` reach a file another brief of the wave protects, outside
  its own `protectedFiles`. Brief 001 writing `src/domain/refund.ts` beside
  002, which protects `src/domain/**`, was not reported: the two do not
  collide, since 002 does not write the file, and 001 changed what 002 was
  promised would hold. One finding per pair, on the writer, naming each pair
  of patterns and the file, as a collision does; the grid marks it `!`, and
  `--format json` lists `protectedWrites` in each wave. A pair the search
  cannot decide within its budget is said to be undecided.
- **The family's other words are taken.** In the configuration's `rules`,
  `warn` and `info`, which spec-graph's configuration uses, are read as
  `warning` and `note`; `--format human`, spec-graph's and spec-guard's
  name for the text for a terminal, is `pretty`. Each tool refused the
  other's word, so a repository that configured both wrote two
  vocabularies. Findings, JSON and SARIF report the words they did; nothing
  is renamed (D8, additive).
- **`new --affected` and `new --protected`** fill `affectedFiles` and
  `protectedFiles`, globs written with commas between them; a comma inside
  braces is the glob's own. A template takes them at `{affectedFiles}` and
  `{protectedFiles}`; a template with no such place is refused, rather than
  the scope left out.
  29 lint rules and 6 collision rules.

### Changed

- **`protected-file` names the step that is read.** Its hint said to
  record the departure in the brief, which nothing reads; it now says to ask
  the person who approved the brief for a ruling (`spec-harness escalate`),
  which a plugin that verifies rulings lifts the refusal by.
- **`init` writes every default**, `claims`, `registers`, `placeholders`,
  `exclude`, `template`, `sectionOrder`, `fields`, `rules`, `plugins`
  and `archiving.rewriteLinks` and `freeze` among them, as it said it did.
- **A refused archive names the brief once**, and its reasons and warnings
  follow in the order of its lines; the brief's path was printed again
  under the line that named it, and the warnings apart, out of order.
- **`list --ready` with briefs and none ready** says so, and that `list`
  shows what each waits on; it said there were no briefs.
- **A worker of either mutation sweep that Stryker starts after a timeout
  begins with the order's record the others left, as on vitest 4.** The
  record of each test file's last verdict was kept in each worker's memory,
  so a worker started in place of one that timed out began with none.
  Static mutants run last, mostly on such workers. The workers of one sweep
  now share the record through a file in Stryker's sandbox, read once when
  a worker starts and written whole after each run, as spec-core's do
  (ADR-0009, amended 2026-11-12). Development tooling only: nothing
  spec-brief reports changed. Upgrading: nothing to do.

### Fixed

- **`matrix` and `schedule` take time that grows with the pairs of
  patterns, not with the protections as well.** Two briefs of 200 patterns
  in one wave took 17 seconds, and two of 50 names under `**/` more than
  two minutes; two of 3,000 now take under a second. A pair of patterns
  proved to share no path, by the directories each lies under, by how their
  last names start and end, or by a search of the two alone, is not
  searched with every protection of both briefs. Every collision and
  witness reported is as before; a pair the full search could not decide
  and that is proved apart is no longer reported as undecided
  ([ADR-0005](https://github.com/spec-family/spec-brief/blob/main/docs/adr/0005-scopes-collide-by-intersection.md), amended
  2026-11-12).
- **`unscoped` says why a brief whose patterns cannot be read is
  unscoped.** `affectedFiles: [src/../src/loans.js, "!src/loans.js"]` was
  told it declares no `affectedFiles`; it is told none of its patterns can
  be read, names them, and is pointed at `lint`'s `glob` findings, on the
  line of the field.
- **`schedule` reports a cycle through a deferred brief**, which `lint`
  fails as `dependency-cycle` and `schedule` passed without a word. None
  of its briefs can become ready. A warning in `schedule` until round 30,
  so a run that passed before still passes without `--strict`; it places
  every other brief as before.

## 0.14.0

`--format github` annotates a note only under `--verbose`, which is new,
so a pull request no longer carries a notice for each file its round has
yet to create. The copy of spec-core is at 92e46d4, the tests run on
vitest 5, and the package's homepage on npm is the family's site,
https://spec-family.github.io. No exit code and no JSON field changes.

### Changed

- **`--format github` writes a note only under `--verbose`.** A note is
  what a round expects: `glob-matches-nothing` names a file in a brief's
  `affectedFiles` that the round has not created yet, and as a `::notice` it
  stood on every pull request of a repository with an active brief, two on
  each in spec-family/example. `lint`, `matrix` and `schedule` take
  `--verbose`, which annotates notes as before. The `pretty`, `json`,
  `sarif` and `gitlab` formats write every note, with the option or without
  it, a note fails no run, and no exit code changes: a run without the
  option reports less
  ([CI and output formats](docs/reference/formats.md#github)).

- **The vendored spec-core is at 92e46d4**, whose `markdown/links.ts`,
  `markdown/scan.ts` and `text/lines.ts` write out the equivalent mutants a
  clock decided (spec-core #63): loops that end where a `Math.min` reaches
  their bound, the list items a line ends popped in one step, and line
  bounds clamped by `Math.max` and `Math.min`. Each reads every document as
  before.

### Documentation

- **Which words in `registers.settled` spec-graph reads as settled too.**
  In a register spec-graph's configuration names, words of its `statuses`,
  `closes` or not; in one it does not, words its lifecycle table reads as
  `active` or `frozen`. spec-brief checks neither, since the vocabulary is
  spec-graph's (ADR-0012, amended 2026-11-11).

### Development

- **Vitest 5, and the hold on 4 lifted.** `vitest` and
  `@vitest/coverage-v8` go to 5.0.5, the version spec-core runs, and both
  Stryker packages are asked for at `^10.1.1`, whose vitest runner reads
  vitest 5's test names
  ([stryker-js #6210](https://github.com/stryker-mutator/stryker-js/issues/6210)).
  Dependabot may propose a vitest major again, and `tests/source.test.ts`
  no longer fails one. Three tests of the sweeps' order and reporters
  follow vitest 5's own changes. Both sweeps of the change read as main's:
  99.31% over 7,873 mutants in full and 99.36% over 5,641 in the core, the
  same undetected mutants, none survived covered and untested (ADR-0009,
  amended 2026-11-09).
- **The mutation sweeps again run first the test file that failed when the
  worker last ran it, as they did on vitest 4.** Vitest 5's cache keeps a
  failure from a run narrowed by a test name pattern until a run of the
  whole file passes, and shares it between Stryker's workers. The order in
  `vitest.mutation.config.ts` keeps its own record of each file's verdict
  now, by a reporter, `lastRun`, named in both sweeps' suites, as spec-core
  does. The mutants that are not static ran 4.93 tests to a kill in the
  full sweep and 4.70 in the core, inside main's range on vitest 4.

## 0.13.1

The README is a front page, and the reference ships in the package, in
`docs/reference/`, so the copy a project installs describes the release it
runs. Nothing spec-brief checks, prints or exits with changed.

### Documentation

- **The README is a front page**: what spec-brief is, a quick start with
  the output it prints, the commands, exit codes and checks at a glance, a
  minimal configuration, a CI job, the score of main's newest full
  mutation sweep, and links to the reference and to spec-core's guides.
- **The reference ships in the package**, in `docs/reference/`: the brief,
  the commands, options and exit codes, the configuration, the rules, CI
  and the output formats, the library and plugins - everything the README
  held, linked from it relatively, so the copy in `node_modules` describes
  the version installed. The links in this changelog to passages of the
  README point at their pages there.

## 0.13.0

A brief names the claims its round raises and the register rows it waits
on, and spec-brief holds it to both: `lint` to a claim that is there and a
row that is settled once the round has started, `archive` to a claim
whose label says the work is done. A brief that names neither, and a
configuration that sets neither `claims` nor `registers`, is read as
before.

### Added

- **A brief names the claims its round raises and the register rows it
  waits on**, in two front-matter fields, `raises` and `awaits`, each a
  list of `path#name` from the repository root. A claim is the list item a
  `<!-- @spec-item id="..." -->` names, opening with a label
  `claims.labels` configures as `"done"` or `"open"`; a register row is
  the row of a table its key names, settled by a status
  `registers.settled` lists. Two rules hold a live brief to them, error by
  default: `raises`, for a claim that is not there, and `awaits`, for a
  row that is not there or not settled, a warning in a draft or deferred
  work. `archive` refuses a round while a claim it raises carries a label
  that says the work is open (`claim-not-raised`). The evidence of a claim
  is left to spec-guard's `claims`, in the same CI run
  ([ADR-0012](https://github.com/spec-family/spec-brief/blob/main/docs/adr/0012-a-brief-names-the-claims-it-raises.md)).
  26 lint rules and 5 collision rules. A brief that names neither field,
  and a configuration that sets neither key, is read as before.

### Changed

- **The vendored spec-core is at c5e4eff**, which adds the item a
  `@spec-item` names and a register's rows to its `markdown` module.

## 0.12.0

The first release as `@spec-family/spec-brief`, from
`spec-family/spec-brief`: the family moved to a GitHub organization and
an npm scope of its own. What a run decides is as in 0.11.0.

### Changed

- **Published as `@spec-family/spec-brief`, from `spec-family/spec-brief`.**
  The family moved to a GitHub organization and an npm scope of its own,
  and versions go on from 0.11.0 under the new name. `init` writes
  `$schema` as `./node_modules/@spec-family/spec-brief/schema.json`, the
  schema's `$id` is
  `https://raw.githubusercontent.com/spec-family/spec-brief/main/schema.json`,
  and SARIF names `https://github.com/spec-family/spec-brief` (ADR-0010,
  amended 2026-10-26). A configuration whose `$schema` names the old path
  or the old address loads as before: spec-brief reads the key as any
  string. Upgrading: `npm uninstall @descent-vtt/spec-brief` and
  `npm install --save-dev @spec-family/spec-brief`; change every
  `npx --no-install @descent-vtt/spec-brief`, in CI and in scripts, to
  `npx --no-install @spec-family/spec-brief`, an `import` from
  `@descent-vtt/spec-brief` to `@spec-family/spec-brief`, and `$schema` in
  `.spec-brief.json` to `./node_modules/@spec-family/spec-brief/schema.json`,
  since the old path names no file once the old package is uninstalled.

## 0.11.0

A template, a plugin, or what stands where `archive` or `unarchive`
would write a brief is read only where it is a file, or a link to one:
a named pipe there had a run wait without end, and a directory or a
socket ended it on a stack. Each is now refused, exit 2, before it is
opened.

### Changed

- **A template, a plugin, or what stands where a brief would move, is read
  only where it is a file.** A named pipe as the `template`, where
  `archive` or `unarchive` would write the brief, or as a plugin's module or
  the `package.json` its package is found by, had the run wait without end;
  a link to `/dev/null` as the template wrote a brief of no bytes; a
  directory or a socket ended the run on Node's error and a stack. Each is
  now exit 2 with one line before it is opened, nothing written, as a
  configuration has been since 0.10.0. A link is read as what it names
  ([An input that names nothing](docs/reference/options.md#an-input-that-names-nothing);
  ADR-0003, amended 2026-10-24). Upgrading: nothing to change where each is
  a file, or a link to one; a template that is a link to `/dev/null` now
  refuses, so point `template` at a file, or set it to `null`.

## 0.10.0

One value written two ways is taken once in three more cases, each of
which was refused as two values: a drive letter in either case on
Windows, two revisions git says name one commit, and two lists that name
the same briefs. Nothing that ran is refused.

`list --format json` names what its answer was read from, so that another
tool can give the answer again without starting spec-brief. A
configuration that is not a file is refused, exit 2, where a named pipe
under its name was read without end.

### Fixed

- **A drive letter names its volume in either case.** On Windows
  `--root C:\x` beside `--root c:\x`, and two `--config` values the same
  way, were refused as two directories; each is taken once. The rest of a
  path is compared as it resolves, so `C:\x` beside `C:\X` is still two
  ([An option given two values](docs/reference/options.md#an-option-given-two-values);
  [the family contract](https://github.com/spec-family/spec-core/blob/ad26cd8d38673a1e048352ea93a474b0866b6d7a/docs/adr/0005-the-family-contract.md),
  amended 2026-10-19).
- **A revision written two ways is asked of git.** `--commit HEAD` beside
  the hash it names, or `--base main` beside the commit `main` is at, was
  refused as two values. `archive` now asks git once what commit each
  names, and takes two that name one as one. Two that name two commits,
  one git cannot name, and any line with `--no-git`, `--help` or
  `--version`, none of which asks git, are refused as they were
  (ADR-0001, amended 2026-10-19).
- **`--depends-on` is read as the set of ids it names**, each as a brief's
  id is matched: `7,8` beside `8,7`, `7` beside `007` and `7,8` beside
  `7,8,7` are taken once, and the brief is written with the later as
  given. A list that names another brief, or one fewer, is still two
  values.

### Added

- **`list --format json` names its inputs**, in a field `inputs`: each
  file the answer was read from, with the SHA-256 of its bytes; each name a
  configuration was looked for under and was not there, with `null`; each
  directory the briefs were listed from, with the files in it, or `null`
  where there was none, as an archive not yet made; and the version that
  read them. `keep` is `false`, and nothing is listed, wherever that
  cannot be named whole: a run that starts below its configuration's
  directory, and one with no configuration file
  ([`spec-brief list`](docs/reference/commands.md#spec-brief-list); ADR-0002, amended
  2026-10-19). `schemaVersion` stays 2, since a field is added and none
  changes. `list` asks git nothing where a configuration file names the
  root, which is a process fewer.

### Changed

- **A configuration that is not a file is refused.** A named pipe at
  `.spec-brief.json` or `spec-brief.json`, or named by `--config`, was read
  without end by every command; a socket ended the run on `ENXIO` and a
  stack, and `--config /dev/zero` on `RangeError`. Each is now exit 2 with
  one line, `is neither a file nor a directory, not a configuration file`,
  before it is opened, as a directory was already. A link is read as what
  it names ([An input that names nothing](docs/reference/options.md#an-input-that-names-nothing);
  ADR-0003, amended 2026-10-19). Upgrading: nothing to change for a
  configuration that is a file; `--config <(...)`, which a shell hands as a
  pipe, ran in `/dev/fd` and found no briefs, and now says what it was
  handed.

## 0.9.0

An option that takes one value and is given two is refused, exit 2, where
the later was read and the earlier went unread. A line refused for what it
holds is refused with `--help` or `--version` on it, and `--help` beside
`--version` is refused.

### Changed

- **An option that takes one value, given two, is refused.**
  `list --root nowhere --root .` listed `.`, and
  `lint --format json --format pretty` printed `pretty`, each exit 0 with
  the earlier never read. Each is now exit 2 with a line that names both as
  they were written, and writes nothing. Two values are compared as each is
  read, so one value written two ways is taken once: `--root .` beside
  `--root ./`, `--wave 1` beside `--wave 01`
  ([An option given two values](docs/reference/options.md#an-option-given-two-values);
  [the family contract](https://github.com/spec-family/spec-core/blob/ad26cd8d38673a1e048352ea93a474b0866b6d7a/docs/adr/0005-the-family-contract.md),
  amended 2026-10-18). Upgrading: give each option once; a shell alias or
  a script that gives an option, and a line that gives it again to override
  it, now stops there.
- **A wrong line is refused with `--help` or `--version` on it.**
  `init --strict --help`, `lint --color --no-color -h`,
  `list --format sarif --version`, `new T --wave two --help` and every
  other line refused for what it holds printed the help or the version,
  exit 0; only an option, a command or an argument spec-brief does not take,
  and an empty value, were refused there. Each is now refused as it is
  without them, exit 2, and a value refused for what it holds is refused
  before the configuration is read, so a line wrong in both ways names the
  value. What only the tree can refuse, such as a `--root` that is not
  there, is still answered by `--help` and `--version`, and so is a
  command without its argument, `new --help`
  ([The help on a wrong line](docs/reference/options.md#the-help-on-a-wrong-line)).
  Upgrading: take the wrong part off a line that asks for the help or the
  version.
- **`--help` beside `--version` is refused**, in either order and by
  either name. The version was printed and the help went unread, exit 0;
  it is exit 2 and a line that names both. Upgrading: give one of the two.

## 0.8.0

An option is refused, exit 2, where taking it would tell someone what is
not so: `init --strict`, `init --config`, `--color` on a command that
prints none, and `--config` beside `--no-config`. Each ran as the line
without it does. An option that asks a command to leave out what it never
does is still taken. And `FORCE_COLOR=false` turns colour off.

### Changed

- **An option is refused where taking it would tell someone what is not
  so.** `init` with `--config`, `--strict` or `--color`, `new` with
  `--strict` or `--color`, and `list --strict` each ran as the line without
  the option does, exit 0: `init --config team.json` wrote
  `.spec-brief.json`, and `init --strict` set nothing up strictly. Each is
  now exit 2 with a line that names the command, the option and what the
  command reads, and writes nothing. An option that asks a command to
  leave out what it never does is still taken, since it asks for what is
  already so: `--no-color` by every command, and `--no-git` and
  `--no-config` by `init` (ADR-0001,
  [An option a command does not read](docs/reference/options.md#an-option-a-command-does-not-read)).
  Upgrading: drop the option from that command's line; `init` writes
  `.spec-brief.json` and no other file, so a configuration kept under
  another name is renamed after it.
- **`--config` beside `--no-config`, and `--color` beside `--no-color`, are
  refused.** The defaults ran with the file never opened, and colour was
  off whatever `--color` asked, with no word of either; each pair is now
  exit 2 with a line that names both. Upgrading: give one of the two.

### Fixed

- **`FORCE_COLOR=false` turns colour off**, as `FORCE_COLOR=0` does, on a
  terminal too. It forced colour on, into a pipe as well, where Node itself
  and `supports-color` read it as off. Any other value that is not empty
  still forces colour on, and `NO_COLOR`, `--color` and `--no-color` win as
  they did.

## 0.7.0

An input that is set and names nothing is refused, exit 2, by a line that
names it, where it was read as if it had not been given: a
`SOURCE_DATE_EPOCH` that is no date, an option given an empty value, an
argument a command does not take, a `--root` that is no directory, a list
that names no brief or has a place that names none.

### Changed

- **A `SOURCE_DATE_EPOCH` that is set and cannot be read as a date is
  refused, not read as unset.** `new` and `archive` without `--date` took
  `tomorrow`, `1.5`, `-1`, a value with a space beside its digits and an
  empty one for no value at all, wrote the clock's date and exited 0. Each
  now writes nothing and ends with exit 2 and a line that names the variable
  and shows what it holds, and `today()` from the package throws for them
  (ADR-0004, [Today's date](docs/reference/options.md#todays-date)).
  Upgrading: set it to whole seconds in digits alone, as `date +%s` prints
  them, no more than `253402300799` (9999-12-31), or pass `--date`, or leave
  it unset; set and empty is not unset.
- **An option given an empty value is refused by its name, not read as the
  option left out.** `new "T" --id ""` wrote `briefs/_t.md`, a file no
  command reads again; `--root ""` ran in the current directory; `archive
  --summary ""` wrote a banner without the sentence; `init --briefs " "`
  made a directory named with a space. Every option that takes a value now
  ends the run with exit 2 and `--id is "", which is no value` for one that
  is empty or only space, nothing written; the ones refused already say the
  same line (ADR-0001, [An input that names nothing](docs/reference/options.md#an-input-that-names-nothing)).
  Upgrading: where a script may hand an option nothing, leave the option
  out, as `${ID:+--id "$ID"}` does in a shell.
- **`new --depends-on` refuses a list that names no brief, and a place in
  one that names none.** `--depends-on ,` scaffolded a brief with no
  dependency, and `7,8,` or `7,,8` one that depends on 7 and 8, as `"$A,$B"`
  with `$B` unset made one that depends on `$A` alone, each exit 0.
  Upgrading: leave the option out for a brief that depends on nothing, and
  write the list with one comma between each two ids and none at either end.
- **`init`, `list`, `matrix` and `schedule` refuse an argument, which they
  do not take.** `list nonsense` listed every brief, `schedule later
  --write` ran as `schedule --write`, and `init mydir` set up the current
  directory, each exit 0; each is now exit 2 with the argument named and the
  command's usage. Upgrading: drop the argument; `init --root mydir` sets up another
  directory, and `--briefs mydir` names the one for the briefs.
- **A `--root` that is no directory is refused.** Given a file or a path
  that does not exist, the search for a configuration went on from its
  parent: `lint --root tpyo` linted the tree above, and `new --root tpyo`
  wrote into it, exit 0. `init` still makes a root that is not there.
  Upgrading: give `--root` a directory that exists.

### Fixed

- A terminal that says `TERM=dumb` gets no colour, unless `FORCE_COLOR` or
  `--color` asks for it, as the family's other tools have it. It was sent
  the escape sequences it had said it does not read.
- A `SOURCE_DATE_EPOCH` that cannot be read stops only a run that would
  write its date. One of more seconds than any date has ended `lint`,
  `list`, `matrix`, `schedule`, `init` and `unarchive`, and `new` and
  `archive` given `--date`, with exit 2; they now run whatever it holds.
- A `SOURCE_DATE_EPOCH` in the years 10000 to 275760 is refused by name,
  where `new` and `archive` said `"+010000-01" is not a date written
  YYYY-MM-DD`. Exit 2, as before.
- The README says what `SOURCE_DATE_EPOCH` does, and `--help` names it
  beside `--date`.
- A configuration that is a directory, named by `--config` or found as
  `.spec-brief.json`, is said in one line, `adir: is a directory, not a
  configuration file`, where the run ended on `unexpected error: Error:
  EISDIR` and a stack. Exit 2, as before.
- A configuration that is not JSON is refused in one line whatever the file
  holds. A line break the parser quoted from it made the refusal two lines,
  and any other control character reached the terminal as it was; each is
  now written as its escape. Exit 2, as before.

## 0.6.1

Four ways a run ended with `unexpected error:` and a stack for something
that was no defect of spec-brief's. Each is one line now; every exit code is
as it was.

### Fixed

- **A reader that closes the output is answered in one line, not a stack.**
  `spec-brief list | head` could end with `spec-brief: unexpected error:
  Error: EPIPE: broken pipe, write` and a stack once `head` had left; it now
  prints `spec-brief: stdout was closed before all of the output was
  written` on stderr, exit 2 as before
  ([the family contract](https://github.com/spec-family/spec-core/blob/ad26cd8d38673a1e048352ea93a474b0866b6d7a/docs/adr/0005-the-family-contract.md)).
- A `SOURCE_DATE_EPOCH` of more seconds than any date has is named, with
  what to do about it, where the run ended on `RangeError: Invalid time
  value` and a stack. Exit 2, as before.
- `archive` reports what git was not handed or could not do by its message
  alone: `"-x" is not a revision` for a `--commit`, a `--base` or an
  `archiving.base` that would be read as an option, and git's own words
  when its status or its diff fails. Exit 2, as before.
- `init --briefs ../docs` and `--archive` likewise are refused as the
  configuration refuses them, `--briefs must be a directory inside the
  repository`, where the path's error came with a stack. Exit 2, as before.

## 0.6.0

An error spec-brief did not expect before a command started, or where
nothing waited for it, ended the run with exit 1, which reads as findings; it
is exit 2 now, as it was already inside a command.

### Changed

- **An error spec-brief did not expect before a command starts ends the run
  with exit 2, not 1.** A command's own such failure was already
  `spec-brief: unexpected error:` with its stack and exit 2; one from
  `--version`, `--help` or what a run reads first - a `SOURCE_DATE_EPOCH`
  no date can be made of, for one - left the process as Node's uncaught
  error with exit 1, which reads as findings, and so did an error thrown
  where nothing waits for it. Each is now reported the same way, with exit 2
  ([the family contract](https://github.com/spec-family/spec-core/blob/ad26cd8d38673a1e048352ea93a474b0866b6d7a/docs/adr/0005-the-family-contract.md)).
  Upgrading: a script that took exit 1 after such a crash for findings now
  sees 2, "the run could not be trusted"; `main()` from the package resolves
  to 2 where its promise rejected.

## 0.5.1

The README's commands gave `npx` the command's bare name, which on npm is
not this project's package. spec-brief itself is unchanged.

### Security

- Every command in the README gives `npx` the package's full name behind
  `--no-install`, as in `npx --no-install @descent-vtt/spec-brief ...`.
  `spec-brief` without the scope belongs to nobody on npm (2026-10-07), so
  anyone can register it.
  `npx` given a name the project has not installed fetches the package of
  that name and runs it, unasked when no terminal is attached: a fresh
  clone, a worktree before `npm ci`, a CI job with no install step.
  The CI examples install first, and [Names](README.md#names) says whose the
  names are; what was measured is in the family's
  [adopting guide](https://github.com/spec-family/spec-core/blob/main/docs/adopting.md#names).
  Upgrading: where a CI job or a script gives `npx` the command's name
  alone, write `npx --no-install @descent-vtt/spec-brief`. `--no-install`
  before the bare name is not enough: npm still runs a copy of that name's
  package an earlier fetch left in its cache.

## 0.5.0

Five defects a reading of every surviving mutant found, none of which a test
had held: names every JavaScript object answers to, a root directory named
with two leading dots, and three in what `matrix` and `archive` show.

### Changed

- A root whose directory name starts with two dots, such as `..drafts/`,
  keeps git: it was taken for a path outside the work tree, so `archive`
  skipped its dirty-tree check there. Upgrading: an archival that passed can
  be refused; commit the work or pass `--allow-dirty`, and name the round
  with `--commit` or `--base`.

### Fixed

- A command, brief type, configuration key or template placeholder named
  `constructor`, `toString` or `__proto__` is the unknown name it is:
  `spec-brief constructor` is "not a command" with exit 2 where it was a
  stack trace with exit 1, `type: constructor` is an `unknown-type` finding
  where it stopped `lint` for every brief, and `{constructor}` in a
  template is left as written.
- `matrix` draws its grid by brief, so two briefs that share an id are two
  rows marked each for itself; the findings and exit code were already right.
- `matrix` marks in its grid only what the run reports: with
  `shared-directory` off, as by default, two briefs writing into one
  directory are no longer marked `~`. `--format json` is unchanged.
- `archive` and `unarchive` refuse a brief whose banner on the first line
  hides TOML or unclosed front matter, with the `front-matter` finding,
  where they ended on an unexpected error.

## 0.4.1

`lint`, `matrix`, `schedule` and `archive` over a large repository take time
that grows with the work, not with its square; nothing they answer has
changed.

### Changed

- **`lint`, `matrix`, `schedule` and `archive` take time that grows with the
  briefs and the tree, not with the one times the other.** Every scope pattern
  was asked about every file git sees; the tree is now indexed by path once a
  run, and a pattern is asked only about the files below the directories its
  matches must lie in. Over 240 briefs and 93,000 files a lint took 35 s,
  nine tenths of it matching, and `matrix` 16 s. Nothing any command answers
  has changed.

## 0.4.0

spec-brief reads English only again, and a placeholder is told from a word
that begins with one: `TBD!` is a placeholder, `TODO.md` and `TODO-driven`
are not.

### Changed

- A placeholder ended by `!`, `?`, `;` or an ellipsis is read as one
  ended by a period is: `TBD!` and `TBD?` are a `placeholder`. A trigger
  that is only a placeholder and a stop, `TBD.`, is refused by
  `deferral-trigger` as a placeholder, where it passed as an event
  (ADR-0003). Upgrading: fill the section, or name the event that brings the
  work back.

### Removed

- spec-brief reads English only (ADR-0003). A deferral trigger that names
  only a time in Chinese (`下個月`, `2026年10月`, full-width `Ｑ３`) passes
  as an event again, the default `placeholders` lose `待定`, `未定`,
  `待補`, `待確認` and their Simplified forms, and a full-width colon after
  a placeholder no longer ends it. Upgrading: write the trigger in English,
  e.g. `trigger: when the second tenant signs`, and list any Chinese
  placeholder the repository uses under `placeholders`.

### Fixed

- A section whose line opens with a placeholder and a dot that goes on into
  a word, `TODO.md lists the open work.`, is no longer a `placeholder`.
- Nor is one whose placeholder runs into a word by a hyphen, such as
  `TODO-driven work is out.`; `TBD -` and `TBD - later` still are.

## 0.3.0

Deferral triggers and placeholders written in Chinese are read, the GitLab
fingerprint no longer changes with a message's wording, `matrix` names a file
the tree holds, and Chinese columns line up. spec-core is at 5666c96.

### Changed

- spec-core at 5666c96: `.//docs`, `./{/docs,src}` and `{.//docs,src}` read
  as relative patterns, where they were refused as rooted (ADR-0005).
  Upgrading: a scope refused before is read now; run `spec-brief matrix`.
- A front-matter key may be written in any script: `狀態: 已接受` is an
  `unknown-field` warning where it was a `front-matter` error, and
  `status.field` may name `狀態` or `状态`. Upgrading: write `status:`, or
  set `status.field`.
- `archive`, `unarchive` and `new` write a status word such as `封存`
  unquoted. Upgrading: a script matching the written line sees
  `status: 封存`.
- A deferral trigger that names only a time in Chinese (`下個月`,
  `2026年10月`, `第三季`, full-width `Ｑ３`) is refused by `deferral-trigger`
  (ADR-0003). Upgrading: name the event that brings the work back.
- The default `placeholders` gain `待定`, `未定`, `待補`, `待確認` and their
  Simplified forms, and a full-width colon ends a placeholder as a colon
  does. Upgrading: fill the section, or list the old `placeholders`.
- The GitLab fingerprint is built from the rule, the file, the brief and
  the finding's subject, never its message. Upgrading: the first merge
  request after upgrading shows each issue resolved and found again once.
- `matrix` and `schedule` name a file the tree holds where both patterns
  match one outside the protections, or say the file named is an example
  (ADR-0005).
- A pair the search could not decide is a `collision` (an error) when the
  tree holds a file both patterns match and neither brief protects.
  Upgrading: run the two briefs in different waves, or narrow a scope.

### Added

- `inTree` on each pair of patterns in `matrix` and `schedule` JSON
  (`schemaVersion` stays 2); `meet` takes the tree's files.
- A rule's result, a plugin's included, may carry a `subject`, which the
  GitLab fingerprint is built from.

### Fixed

- `list`, `schedule` and `matrix` line up columns holding Chinese.
- `unknown-field` no longer suggests a key that shares nothing with the one
  written (`狀態` was asked about `id`).
- `list` shows the status word the brief writes, such as `封存`, not its
  English equivalent.
- `list` and `schedule` show a title without the id it repeats.
- `--help` lists the formats each command writes.

### Documentation

- The README is reorganised into lists and tables, with a "Scope patterns"
  list of one rule per item; SECURITY.md says how to report a vulnerability
  privately.

## 0.2.7

spec-core at 7e41240: a brace alternative that starts with `/`, such as
`{/docs,src}`, is refused as a pattern that starts with one is, where the
new copy roots it at the filesystem's root and `docs` would have left the
scope unsaid. So is `.//docs`, which spec-core read as `/docs` already.

### Changed

- spec-core at 7e41240. It reads a leading `/` on a brace alternative as it
  reads one on the whole pattern, so `{/docs,src}` is `/docs`, rooted at
  the filesystem's root, or `src`, where the slash was dropped and it read
  `docs` or `src`. spec-brief refuses it, as it refuses `/docs`: in
  `affectedFiles` or `protectedFiles` it is a `glob` error, `a pattern is
  relative to the repository root, and the braces expand to "/docs", which
  starts with "/"`, and a `files` or `exclude` pattern spelt so is a
  configuration problem, and the run exits 2. Read as the copy reads it,
  `docs` would have fallen out of the scope, the protection or the briefs
  a run reads, with nothing said. `{src,/docs}`, nested braces,
  `{//docs,src}`, `{.//docs,src}`, `./{/docs,src}` and `{a,/b}c` are
  refused the same way, each naming the text the braces give. A `/` after
  a name starts no text, and reads as it did: `docs/{/a,b}` is `docs/a` or
  `docs/b`, and `a{/b,c}` is `a/b` or `ac`.

### Fixed

- A pattern that starts with `./` and then `/`, such as `.//docs`, is
  refused as `/docs` is, `a pattern is relative to the repository root and
  cannot start with "/"`. spec-core drops the `./` and reads `/docs`,
  rooted at the filesystem's root, so in a scope it matched nothing and no
  finding said so, and as `files` it read no briefs. `./docs` reads as it
  did.

## 0.2.6

spec-core at 56c7e54: a brace alternative that names no path, such as
`{./,src}`, is refused as the same text alone is, where it read as every
path. `literal-read-as-file` advises the `/` on the brace alternative it
names, built from the pattern written.

### Changed

- spec-core at 56c7e54. A brace alternative that names no path is refused,
  as the same text written alone is. `{./,src}` in `affectedFiles` or
  `protectedFiles` read its `./` as every path, where `./` alone is
  refused: protecting it protected the whole tree, so `scope-contradiction`
  reported every affected pattern, and in `affectedFiles` it overlapped
  every other brief's scope. It is now a `glob` error, `the braces expand
  to "./", which names no path`, and so are `{src,./}`, `{.,src}/` and
  `.{/,src}`. A `files` or `exclude` pattern spelt so matched every name in
  the briefs directory; it is now a configuration problem, and the run
  exits 2. `src/{./,a}`, `{./a,b}` and `a{,.ts}` read as they did.
- `glob` names the alternative in refusals it already made: `{.,src}` is
  `the braces expand to ".", which names no path`, and `{/,src}` the same
  with `"/"`, where both were `the pattern names no path`; `{,src}`,
  `{src,}` and `{}` are `the braces expand to an empty pattern`.
- `literal-read-as-file` advises the pattern as written with a `/` ending
  each alternative it names, where it said to write a directory with a
  trailing `/`, in an entry of its own. Since 0.2.5 a trailing `/` on a
  brace alternative says directory, so for `lib/{util,new}` in a tree
  without `lib/new` the hint is `write "lib/{util,new/}" for a directory,
  or "lib/new/" in an entry of its own`. Where more of the pattern follows
  the braces, `{a,b}/new`, a `/` inside them cannot end one alternative
  alone, and the hint names the entries: `write "a/new/" and "b/new/" for
  directories, in entries of their own`. What the note fires on is
  unchanged.

## 0.2.5

spec-core at f9ce375. A trailing `/` on a brace alternative means that
directory's contents, as one written alone does: `{src/newmod/,lib}` scopes
what `src/newmod/` and `lib` scope, so a collision inside a directory the
round creates is no longer missed.

### Changed

- spec-core at f9ce375. Its glob reads a trailing `/` on a brace
  alternative as it reads one on the whole pattern. In a scope,
  `{src/newmod/,lib}` covers `src/newmod/index.ts` and not `src/newmod`,
  whatever the tree holds. `src/newmod` was a literal read from the tree,
  and while the tree did not hold the directory, or with no tree, it
  covered only a file of that name: `matrix` missed a collision with a
  brief writing `src/newmod/index.ts`, which it now reports, and `schedule`
  now keeps the two briefs apart. A directory the tree holds reads as
  before.
- `literal-read-as-file` no longer names what a trailing `/` says is a
  directory: `{src/newmod/,lib}` in a tree holding neither names `lib`
  alone, where it named `src/newmod` and `lib`. A pattern left with no
  bare name to place, `{src/newmod/,docs/new.md}` in a tree holding
  neither, is `glob-matches-nothing`'s, as `src/newmod/` alone is, where it
  was noted for `src/newmod`.
- `archive`, which reads a literal as either, no longer takes a changed file
  at `build` itself as inside `{build/,Makefile}`, protected or in scope, as
  it never took one inside `build/`.
- In the library, `parseGlob(...).glob.literals` leaves out an alternative
  written with a trailing `/`, and the base `globBases` gives for
  `{src/newmod/,lib}` is `src/newmod` whatever the tree holds, where it was
  `src` while the tree did not hold the directory.

## 0.2.4

spec-core at 65ef842. Archival rewrites a link reference definition only
where CommonMark reads one, so text shaped like a definition - under a
paragraph's text, in alt text, in a wiki link's text - stays as written.

### Changed

- spec-core at 65ef842. Its Markdown scanner reads a link reference
  definition as CommonMark does. A definition cannot interrupt a paragraph:
  `[r]: r.md` on the line under a paragraph's text, a lazy line in a block
  quote or a list item included, is that text, and `archive` and
  `unarchive` leave it as written, where they rewrote `r.md`. A label holds
  no unescaped bracket and at most 999 characters: `[[r]: r.md](z.md)` is a
  link to `z.md`, which they rewrite, where they rewrote `r.md](z.md)` as
  the destination of a definition, and `[a\]b]: x.md` is a definition,
  whose `x.md` they now rewrite.
- References follow the definitions. With `[r]: r.md` written under text,
  `[x][r](y.md)` is a link to `y.md`, which archival now rewrites. A second
  bracket holding a bracket is no label, so with `[r]` defined,
  `[x [r][a[b]c] y](o.md)` holds the reference `[r]`, and `(o.md)` is text
  and stays as written, as around any link inside a link.

### Fixed

- Text shaped like a definition at the start of an image's alt text or a
  wiki link's text, `![[r]: r.md](z.png)` or `[[[r]: r.md]]`, is no longer
  rewritten by `archive`. spec-brief reads those texts again on their own,
  where such text opens a document and reads as a definition; CommonMark
  reads none there. `z.png` is rewritten as before.

## 0.2.3

spec-core at 119345e. A link inside a link now counts only the inner one, as
CommonMark and a renderer read it, so archival leaves the outer destination
as written. The refusal of `**` inside a name suggests patterns built from
the one written.

### Changed

- spec-core at 119345e. Its Markdown scanner reads a link inside a link's
  text as CommonMark does: in `[a [b](inner.md) c](outer.md)` the inner pair
  is the link, and the outer brackets and `(outer.md)` are text. `archive`
  and `unarchive` rewrite `inner.md` and leave `(outer.md)` as written,
  where they rewrote both; a renderer links nothing to `outer.md`, so it
  does not move with the brief. spec-brief no longer reads a link's text
  again to find the inner link. It still reads an image's alt text and a
  wiki link's text, which the scanner leaves unread, and keeps each
  destination once.
- The `glob` error for `**` inside a name suggests the pattern written,
  spelled both ways it may have meant: `docs/**.md` is told `docs/**/*.md`
  for any depth or `docs/*.md` for one level, and `src/a**` `src/a*/**` or
  `src/a*`, where every such pattern was told `docs/**/*.md` or `*.md`. The
  message's first clause is as it was.

### Fixed

- Text shaped like a reference definition at the start of a link's text,
  `see [[r]: r.md](z.md)`, is no longer rewritten by `archive`. spec-brief
  read the link's text on its own, where that text starts a line and reads
  as a definition.

## 0.2.2

A packaging fix: the tarball no longer carries spec-core's internal README.
Nothing a command does has changed.

### Fixed

- **The package ships one README, its own.** `files` named `README.md`,
  which npm reads as a name at any depth, so the tarball carried spec-core's
  vendored README beside the licence it ships; the entry is `/README.md`.

## 0.2.1

`spec-brief init` points `$schema` at the schema of the installed version, and
the README's links to files the package does not ship resolve on npmjs.com and
in `node_modules`. spec-core's scanner now reads an image inside a link's text
itself; archival rewrites and restores such a badge as 0.2.0 did, each
destination once. Nothing needs to change in a repository that upgrades.

### Changed

- `npm publish` in a checkout refuses to run outside GitHub Actions, so a
  version cannot reach npm from a workstation by mistake, without provenance;
  spec-harness 0.1.0 did. The release never runs it: it stages a tarball it
  packed.
- spec-core at 8840d36. Its Markdown scanner reads an image inside a link's
  text, as CommonMark renders it, and lists it after the link it lies in:
  `[![build](badge.svg)](actions)` gives both. spec-brief read the link's
  text itself, and still does for what the scanner leaves there - a link in
  a link's text, which CommonMark takes as the link - so a destination found
  both ways is kept once, and archival rewrites the badge inside a link once,
  as before, and restores it on reopening.
- The scanner makes a document's links, list items and directives mask the
  first time they are read, and keeps them. The answers are the same.

### Fixed

- `spec-brief init` points `$schema` at
  `./node_modules/@descent-vtt/spec-brief/schema.json`, the schema of the
  version installed, as the README recommends. It wrote a URL on GitHub that
  follows main, so an editor judged the configuration by a schema the
  installed version might not share. A configuration `init` already wrote
  keeps its URL until it is edited; either loads.
- The README's links to `docs/adr/` and `src/config.ts` are GitHub URLs. The
  package ships neither, so the relative links were dead on npmjs.com and in
  `node_modules`. A test holds every link in a document the package ships to
  a file it ships, or to one the repository holds by URL.

## 0.2.0

Scopes are read by spec-core's glob automaton, so a collision is proved with a
file both briefs would write and protected paths are subtracted from a scope
exactly. `spec-brief schedule` places briefs in waves from their dependencies
and provable collisions. Deferred work waits on an observable trigger. A plugin
may waive a `protected-file` or `out-of-scope` refusal, which is how
spec-harness applies a signed ruling. Briefs are read with spec-core's
CommonMark scanner, and the review of 0.1.0 is fixed throughout.

### Upgrading from 0.1.0

- **A configuration that already uses the word "deferred" no longer loads.**
  Deferred work is a new status, and its word is `"deferred"` unless the
  configuration says otherwise, so `"status": { "draft": "deferred" }` now
  names two statuses with one word and stops the run with exit 2: "the
  status words must differ: "deferred" is the word for draft and deferred".
  Set `"status": { "deferred": null }` where the repository defers no work,
  or give the new status a word of its own, `"deferred": "parked"`.
- **JSON documents are `schemaVersion: 2`**, every command's: the version
  is one number for all of them, and `matrix`'s document changed meaning. A
  collision is a pair of briefs and carries `overlaps`, a list of
  `{ patterns, witness }`, in place of `patterns` and `witness`, and a
  witness is always a file, never a directory; a `sharedDirectories` entry
  carries `directories` in place of `directory`; and deferred briefs, and
  the briefs waiting on them, left `waves[].briefs` for `deferred` and
  `waiting`. `list`, `lint` and `archive` changed only by adding: `trigger`
  and `sections`, a `"deferred"` status, and `path` and `paths` on a
  finding. A reader of those documents reads version 2 as it read 1.
- **`**` inside a name is an error**, where it was read as `*`: a scope
  written `docs/**.md` is a `glob` error in `lint`, and a `files` or
  `exclude` pattern written so stops the run with exit 2. Parentheses are
  literal unless a group holds a `|`. Both are under "Globs" below.
- **A note that continues its box's paragraph no longer closes the box**:
  `- [ ] Add a cache` over `  **Rejected** by 012` refuses an archival as
  `open-task` until the note is a bullet or has a blank line above it. See
  the entry on open boxes below.

### Breaking (library API)

- `Config['status']['deferred']` is required, `null` where a repository
  has no such word. A configuration from `resolveConfig` or
  `DEFAULT_CONFIG` has it; one built by hand must set it.
- `Status` gains `'deferred'`, and `Format` and `FORMATS` gain
  `'gitlab'`: an exhaustive `switch` over either needs the new case.
- `CollisionReport` gains the required `deferred` and `waiting`, and
  `WaveMatrix` the required `undecided`; a report built by hand carries
  them. A wave's `briefs` no longer holds a deferred brief or one waiting on
  deferred work.
- `Collision` carries `overlaps` in place of `patterns` and `witness`, and
  `SharedDirectory` carries `directories` in place of `directory`, as the
  JSON does.
- `parseGlob`'s `isFile` option is replaced by `literal` (`'file'`,
  `'directory'`, `'either'` or a function, such as `readingIn(files)`), a
  `Glob` carries `compiled` and `literals` in place of `alternatives`, and
  `intersectGlobs` throws where the search is undecided.

### Changes

- Markdown is read by spec-core's scanner and front matter by its reader,
  copied into `src/vendor/spec-core/` beside the glob engine and verified by
  hash (ADR-0001, amended). What a brief's structure is stays as it was: a
  section, and the title, is an ATX heading, `## Name`, outside a block
  quote, so prose over a `---` line is still prose and a rule, not a section,
  and a heading quoted from another document is not one of the brief's; a task
  is a list item outside a block quote with `[ ]`, `[x]` or `[X]`. What counts
  as code, a comment or a link is now what CommonMark says it is:
  - **Indented code and raw-text HTML are code.** Four spaces at the top
    level after a blank line, and a `<pre>`, `<script>`, `<style>` or
    `<textarea>` block, hold no heading, task or link: a box in an indented
    example no longer refuses an archival, and a fence indented four spaces
    there no longer hides the rest of the brief. Inside a list item, code
    starts four columns past the item's text: a box written that deep after a
    blank line is code, and a fence that deep opens nothing.
  - **A `<!--` in the middle of a line with no `-->` after it is text.** It
    hid everything after it, so every later section was missing. One that
    opens a line still runs to the end.
  - **A heading's text leaves out a comment on its line**:
    `## Intent <!-- required -->` fills `Intent`, where it was reported
    missing.
  - **A code span may close on a later line of its paragraph**, and a link
    inside one is not rewritten.
  - **A thematic break ends a task**, so a note after `***` no longer closes
    the box above it; and **a tab indents to the next multiple of four
    columns**, so a tab-indented note under a box indented by two spaces is
    part of the item.
  - **A link is one CommonMark reads.** `a](b.md)` and `[a](b.md c)` are text
    and are no longer rewritten on archival; a definition in a block quote
    is, and so is a destination after link text that runs over lines.
  - **TOML front matter** between `+++` lines is recognised. `front-matter`
    reports it, where it was read as body text and only the missing status
    was reported.
  - **An inline list on the line under its key** - `affectedFiles:` and then
    `  [src/**]` - is reported as "an inline list starts on the line after
    its key; write it after the colon", where the advice was to quote it,
    which would have made the list a string.
- Nothing is written into front matter that cannot hold it: TOML, or a block
  never closed. `schedule --write` and `unarchive` refuse such a brief as
  `front-matter`, and so does `archive` where lint's own `front-matter` error
  does not refuse it already. `unarchive` stopped with an unexpected error on
  a block never closed, as `archive` did with an empty banner template, and
  `archive` otherwise prepended a second block above the banner.
- Reopening a brief that had no front matter, in a repository with no status
  field, gives it back with none. Archival wrote a block to hold the
  integrity hash, and `unarchive` took the hash out and left `---` over
  `---` behind; a block the reopening empties now goes with it.
- A carriage return that ends no line, as a `\r\r\n` ending leaves one, is
  read as a space; line numbers are unchanged. A front-matter line ending in
  one now reads, where it was "not a key: value line".
- Library API: `Brief.frontMatter` is spec-core's `FrontMatter`. It gains
  `kind` (`'yaml'` or `'toml'`), and each entry gains `parent`, `keyStart`,
  `valueStart` and `valueEnd`, offsets into the brief's `lines` joined by
  `\n`. `Brief.scan` gains `links`, the destinations archival rewrites.
- Globs are spec-core's `path` dialect, matched and intersected by its
  automaton, which is copied into `src/vendor/spec-core/` and verified by
  hash. The syntax is unchanged but for two refusals; what it means changes
  in four places.
  - **`**` inside a name is an error**: `docs/**.md`, `**.ts`, `a**b`. It
    was read as `*`, one level, and dropped every nested file from a scope
    that tools elsewhere read as recursive. The message says to write
    `docs/**/*.md` for any depth, or `*.md` for one level. A scope pattern
    written so is a `glob` error in `lint`, and a `files` or `exclude`
    pattern stops the run with exit 2.
  - **Parentheses are literal unless a group holds a `|`**:
    `C++(notes).md`, `*(2017).md` and `@(a)` are names, where every
    `?(`, `*(`, `+(`, `@(` or `!(` was refused as an extended glob.
    `+(a|b)` is still refused, and the message now says to write `{a,b}`,
    and a literal parenthesis as `[(]`.
  - **A literal path is read from the tree.** A file the tree holds is that
    file, a directory it holds is everything beneath it, and a path it does
    not hold is a file unless written with a trailing `/`. The extension
    guess is gone: it read `Dockerfile` as a directory, so `Dockerfile` and
    `**/x.ts` collided through `Dockerfile/x.ts`, and read `docs/v1.2` as a
    file, missing every collision inside it. Without a tree - the library
    called with no files - every literal is a file.
  - **A trailing `/**` or `/` is a directory's contents**, at least one name
    below it: `src/**` no longer matches `src`, and a collision witness is
    always a file, `docs/adr/x` where it was `docs/adr`.
  - **`./` alone, and a `..` segment, are refused in the core's words**
    ("the pattern names the root itself", "a pattern cannot climb out of its
    root"), and a lone `}` is a literal rather than an error. A leading `/`
    and a leading `!` are refused as before.
  - **Protection wins.** What a brief may write is `affectedFiles` less
    `protectedFiles`, so `affectedFiles: [src/**]` with
    `protectedFiles: [src/db/schema.ts]` is valid. `scope-contradiction` now
    fires only for affected patterns the protections cover entirely, as one
    finding per brief naming each; it used to fire for any file in both.
    `matrix` leaves out a file either brief of a pair protects.
- `literal-read-as-file`, a note: a path with no glob syntax that the tree
  does not hold and whose name has no extension, such as `src/newmod`, is
  read as a file, and the hint says to write `src/newmod/` for a directory.
  `glob-matches-nothing` leaves such a pattern to it.
- `collision-undecided`, a warning: a pair of briefs whose collision the
  witness search could not decide within its budget. It is never reported
  as a collision and never as clean. `matrix` marks the pair `?`, and its
  JSON gains an `undecided` list per wave (`{ a, b, patterns }`).
- Deferred work has a status: `status.deferred` in configuration, `"deferred"`
  by default and `null` for a repository without one. A deferred brief lives
  in the briefs directory, is never ready, is listed and left out by
  `matrix`, and is refused by `archive` as `archive-deferred`. It names the
  event that brings it back in `trigger`, a new built-in field that `list`
  reports. A brief that depends on deferred work, directly or through another
  brief, runs in no wave either: `matrix` lists it under `waits`, and in JSON
  under `waiting` with the brief it waits on, and compares it with nothing,
  as `schedule` places it nowhere.
- `deferral-trigger`, an error: a deferred brief with no `trigger`, or one
  that is only a date or a time - `2026-10`, `Q3`, `next month`, `October`,
  `in two weeks` - or a placeholder. "when the second tenant signs" and
  "when p95 > 200 ms" pass.
- `spec-brief schedule` computes the waves the live briefs can run in
  (ADR-0011): dependency order, ties by id, each brief in the lowest wave
  after its live dependencies that holds nothing it collides with, a brief
  with no scope in a wave of its own. Each brief's proposed wave is shown
  beside its declared one with the reason for a move - the dependency, or the
  brief and the file that kept it out of a wave - and deferred briefs, the
  briefs waiting on them, and dependency cycles are listed. `--write` sets
  `wave` in the front matter of each brief that moves, every other line
  untouched and a comment after the old wave kept, as one transaction, and
  writes nothing over a cycle. A declared
  wave that differs from the computed one is judged as `lint` and `matrix`
  judge it: no collision in it, dependencies before it, dependents after it.
  One that holds is a person's choice to keep, and its move is a note.
  Exit 0 when every declared wave holds, 1 when a brief declares no wave or
  one that does not hold, or on a cycle. Pretty, JSON, SARIF, GitHub and
  GitLab output; `wave-schedule`, an error by default, is the finding per
  move, and a note for a move whose declared wave holds.
- A plugin may export a `waive` hook beside its rules (ADR-0007, amended).
  After an archival is planned, and only when it has a refusal a plugin may
  lift, each hook is given `{ root, brief: { id, file, text }, findings,
  base, commit }`, a frozen copy, and answers `[{ rule, path, reason }]`. A
  `protected-file` or `out-of-scope` refusal of the plan's own that it names
  by rule and path becomes a `waived` note; a waiver for any other rule is
  ignored with a `waiver-ignored` warning, and one that matches no refusal
  changes nothing. A hook that returns nothing waives nothing; one that
  throws - a write to the copy included - or answers in another shape stops
  the run with exit 2. This is how spec-harness's plugin lets a signed ruling
  allow a protected file, without spec-brief reading signatures.
- A `protected-file` refusal names its file in a new `path` field, one
  finding per file as before, and an `out-of-scope` finding lists its files
  in `paths`. Both appear in the JSON of `archive`; a plugin reads them.
- `--format gitlab` wherever `sarif` is offered - `lint`, `matrix`,
  `schedule` - writes a GitLab Code Quality report: an array of
  `{ description, check_name, fingerprint, severity, location }`, errors as
  `major`, warnings as `minor`, notes as `info`, and a fingerprint that
  hashes the rule, the file and the message but not the line.
- 24 lint rules and 5 collision rules.
- The library's `parseGlob`, `matchGlob`, `intersectGlobs` and `globBase`
  keep their signatures over the new engine, with the options and shapes
  under "Breaking (library API)" above. `globWitness`, `globCovers`,
  `globBases`, `readingIn`, `meet`, `scopeOf`, `contradictions` and
  `waitingOnDeferred` are new. `intersectTokens` is gone.
- A `shared-directory` finding has a hint, and a `glob` finding says what a
  scope pattern looks like.
- Versions are staged by CI through npm's trusted publishing, with
  provenance that names the commit and the run, and a maintainer releases
  each with a second factor (ADR-0010).
- `archive` no longer passes a scope it never measured. With no `--commit`,
  `--base` or `archiving.base`, without git, or with a commit already in the
  base branch - where the diff from the merge base is empty - a brief that
  declares `affectedFiles` or `protectedFiles` gets `scope-unmeasured`, a
  warning that names the next step, and a refusal under `--strict`. It is the
  first archive rule, and configuration sets its severity like any other.
- An open box is closed only by a note under it that starts with a
  disposition marker, and a note starts a bullet, a paragraph after a blank
  line, or a line after one that ends a sentence (`.`, `?` or `!`, then
  only closing marks). A marker anywhere in the item used to count, the
  box's own text included, so `- [ ] Explain why the **Rejected** designs
  failed` archived as dispositioned, and so did the same sentence wrapped
  after "the", indented or not. A line that continues a sentence no longer
  closes the box, whatever it starts with; `- [ ] Add a cache.` over
  `  **Rejected** by 012` still does. A note under a box whose text ends
  without a stop, `- [ ] Add a cache` over `  **Rejected** by 012`, now
  refuses the archival as `open-task`, and the hint says to make it a bullet
  or put a blank line above it.
- `archiving.rewriteLinks: false` now holds for the links other briefs hold
  to a moving brief, which were rewritten regardless. Those left pointing at
  the old path are reported as `stale-link`, a warning naming each file and
  line, on `archive` and `unarchive` alike; `unarchive --strict` refuses on
  it, as `archive --strict` does.
- `matrix` reports two briefs whose scopes meet as one collision, however
  many pairs of their patterns meet, and the finding lists every pair with a
  path both cover. A pair writing into several shared directories is likewise
  one `shared-directory` finding.
- A plugin package whose `exports` offer only the `import` condition loads.
  Packages were resolved with `require.resolve`, which reads `exports` under
  the require conditions, so an ESM-only plugin could not be found.
  A subpath is held to `exports` as Node holds it: a target, or what a
  `*` matched, with a `.`, `..` or `node_modules` segment is refused,
  split on `/` and on a backslash alike, so `pkg/..\..\outside` cannot
  climb out of `node_modules` on Windows.
- A brace group is split on its own commas only: `{[,]x,y}` has the two
  alternatives `[,]x` and `y`, where a comma or brace inside a class used to
  split the group or unbalance it.
- A section rule takes a `hint`: what the section must answer. A new brief
  carries it as a comment under the heading, `missing-section`,
  `empty-section` and `placeholder` findings give it as their hint, and the
  JSON of `list` and `lint` gains `sections`, every section the configuration
  asks for with its type, switches and hint. The default sections carry one,
  and `init` writes them out. `empty-section` and `placeholder` findings have
  a hint even without one.
- A `--base` or `archiving.base` that names no commit stops `archive` with a
  message that says so, where git's failure to diff from it surfaced as an
  unexpected error with a stack trace.

## 0.1.0

The first release.

- `init`, `new`, `lint`, `list`, `matrix`, `archive` and `unarchive`.
- Configurable conventions: directories, file names, ids, status words,
  sections with aliases, order and required text, brief types, archival
  dispositions and the banner template. A configuration that does not load
  stops the run with exit 2.
- 22 lint rules and 3 collision rules, with severities set in configuration.
- Scope collisions by glob intersection, with a path both scopes cover.
- Archival as a planned transaction: preflight, banner, link rewriting in both
  directions, freeze hash, rollback on failure. Git is read, never written.
- Pretty, JSON, SARIF 2.1.0 and GitHub workflow-command output.
- Rule plugins, and a library API over a real or an in-memory filesystem.
- No runtime dependencies.
- Mutation testing in two sweeps: the core measured at 95.75% and gated at 93
  (ADR-0009); coverage 100% of lines.
