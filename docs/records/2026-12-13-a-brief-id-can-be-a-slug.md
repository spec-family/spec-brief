# A brief id can be a slug

**Decided:** 2026-12-13 by Norman Hsu, in his answer to the seven questions of the round-31 design for slug-named records

## Context

spec-brief names a brief by a number it allocates: `new` takes one more
than the highest id, live or archived, and writes `briefs/012_rotate-tokens.md`,
whose id is the name up to its first separator, `_` by default
([ADR-0003](../adr/0003-conventions-are-configuration.md)). dev-method
1.10.0 names its records by slugs, `rotate-tokens`, and keeps tool-assigned
numbers only until the family's tools read slugs; spec-core 0.2.0 reads a
record's name once for the family, in its `records` module
([spec-core's record](https://github.com/spec-family/spec-core/blob/main/docs/records/2026-12-13-one-grammar-for-record-names.md)).

A slug holds hyphens, and three things spec-brief did followed from ids
that held none:

- **The separator.** An id is read from a file name up to its first
  separator. A repository that chose `-`, as `012-rotate-tokens.md` invites,
  would read `rotate-tokens.md` as the brief `rotate`.
- **The branch.** spec-harness reads the brief a round works on from the
  branch's name, `brief/rotate-tokens`, and from 0.28.0 takes every id the
  name can carry, cut before each hyphen, and refuses a branch whose ids
  name two briefs
  ([spec-harness's record](https://github.com/spec-family/spec-harness/blob/7c9ecb730ff12475fc6ef6198f321c2214567749/docs/records/2026-12-13-a-branch-names-the-longest-brief.md)).
  Two briefs `rotate` and `rotate-tokens` make every branch of the longer
  one refused.
- **`new`.** It allocated a number, and dev-method says a slug is never
  made from a title without the writer seeing it.

The date `new` and `archive` write was checked by a round trip through
`Date`, which took `0999-12-31`; spec-core's reading of a record's date
has no year that opens with 0.

## Options

- **Read a slug from any file name, with no key.** A repository with
  numbered briefs would change nothing, and `new` would have no way to know
  which to make.
- **A key, `id.style`: `number`, the default, or `slug`.** `new` makes the
  style's id, and every brief already there, numbered or not, reads as it
  did. Chosen.

For the separator, under `slug`:

- **Cut the stem at the last separator, or not at all.** A slug brief would
  read right, and a numbered brief beside it, `012-rotate-tokens.md`, would
  read as `012-rotate-tokens`, a change no one asked for.
- **Refuse a separator a slug can hold.** The configuration says so before
  a brief is read. Chosen, for any character of a-z, 0-9 and `-` in the
  separator, so the question is one of characters, not of which slug a
  separator would cut.

For two ids one of which is the other cut before a hyphen:

- **Report the newer one.** "Newer" is undefined for slugs, which hold no
  number to say which came first (the design's todo 7).
- **Report both, each naming the other.** Chosen.

For `new`'s slug:

- **Make it silently.** dev-method rules it out.
- **Refuse without `--id`.** The design approved making one from the title.
- **Make it, and say it.** Chosen: the writer keeps it, or deletes the file
  and passes another.

## Decision

Norman accepted the design's answers with 「全部照建議 (Recommended)」, "all
as recommended":

- **`id.style`**, `"number"` by default, or `"slug"`. Under `"slug"`, `new`
  takes `--id` or makes a slug of the title with `slugify`, cut at a word to
  spec-core's `SLUG_MAX_LENGTH`, 100; it never allocates a number. It
  refuses an id spec-core's `isSlug` rejects, a one-word title's included,
  with spec-core's reason, and asks for `--id`. It names the file by the slug
  whole, `rotate-tokens.md`, under either source, and writes the slug as the
  front matter's `id` under `source: "frontmatter"`.
- **`new` says a slug it made**, on a line of its own after the file it
  wrote, and its JSON gives `id` and `idFrom`: `option`, `next` or `title`.
- **The separator.** With `source: "filename"`, a slug style whose separator
  holds a character a slug can hold is a configuration that does not load,
  exit 2; the message names the character, why, and `_` as the answer. Which
  characters a slug can hold is asked of spec-core's grammar, not written
  here.
- **`id-prefix`**, a lint rule, an error, on any style: an id that another
  is cut to before a hyphen, live or archived. Ids compare as spec-brief
  and spec-harness compare them, numbers by value, so `012` beside `12-x`
  is reported. It is reported on both briefs, each naming the other, and
  `new` refuses such an id. The pairs are found through a trie of the
  words between hyphens, so each character of each id is read a bounded
  number of times.
- **Dates** are read by spec-core's `isRealDate`: a day of the calendar
  written `YYYY-MM-DD`, its year from 1000 on. A refusal of a text written
  so names each part that is wrong, the year, the month or the day.
- **`new` writes no brief the configuration would not read.** The default
  `files`, `[0-9]*.md`, matches no slug's name, and a brief written there
  was read by no command. The design did not name this; it closes a miss
  the slug style makes likely, and holds for either style.
- **What spec-brief's id is compared with on spec-core's side.** spec-core's
  conformance vector lists, for spec-brief, the aspect `file-name-id`: the id
  spec-brief reads from a file name. spec-brief compares it with spec-core's
  grammar over the stem, not with spec-core's reading of the stem: the id is
  a slug exactly where the stem is one, and then is the stem. A brief's id
  names no family and takes no number from a title, so `readStem`'s numbered
  reading and `recordNameOfFile` answer a question spec-brief does not ask.
  `oauth2-login.md` is the brief `oauth2-login`, where spec-graph reads the
  file as OAUTH-2; compared with `readStem`, 18 of the vector's rows would
  disagree, and with `recordNameOfFile` 22, the dated names among them. Read
  so, the one disagreement is the row the vector lists,
  `docs/records/use-postgres.draft.md` under the separator `.`.

## Consequences

- A minor. Under the default nothing changes: no key is new to a
  configuration that names none, and every brief reads as it did. `init`
  leaves the default `style` out of the file it writes, so that 0.16, which
  refuses a key it does not know, still loads it.
- `id-prefix` can fire on a pair that exists already, `B-1` beside `B-1-x`
  declared in front matter. Ids allocated by number hold no hyphen, so a
  repository on the defaults has no such pair; one whose ids hold hyphens
  can.
- A configuration with `style: "slug"` and a separator a slug can hold is
  refused. No such configuration loaded before, since the key is new.
- A date of a year before 1000 is refused, where `new` and `archive` wrote
  it; the refusal names the year as what is wrong.
- A refusal of `new`, and `id-prefix`, show an id, a title or a date of
  more than 80 characters cut, with an ellipsis.
- `new` refuses to write a brief its configuration would not read, where it
  wrote one no command read.
- The programmatic API: `BriefEngine.create` answers `id` and `idFrom`
  beside `file` and `content`, and the library exports their types,
  `Created` and `IdSource`; `isDate` is gone from `engine.ts`, which no
  entry point exported, for `dateRefusal`.
- `tests/records.test.ts` runs spec-core's conformance vector's stem table
  through `parseBrief` under the slug style, under `_`, `.` and every other
  character of the vector's stems the style takes as a separator, and fails
  on a disagreement the vector does not list for spec-brief, and on an
  exception listed that no disagreement meets. The vector keys an exception
  by no separator, so the test gives each the separators its reason names,
  and an exception excuses its row under those alone. It writes each slug of the
  vector with `fileNameFor` and reads it back, under each separator and
  each source, and places generated record names where a file name or the
  front matter puts the id and where neither does: after the separator, in
  the title, the H1, the body, `dependsOn` and a link.

## Rules changed

None: spec-brief keeps no `docs/rules/`. The decision it amends is
[ADR-0003](../adr/0003-conventions-are-configuration.md), with an
amendment dated 2026-12-13 that links here.
