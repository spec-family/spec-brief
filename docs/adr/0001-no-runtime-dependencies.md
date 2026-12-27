---
status: accepted
date: 2026-09-24
---

# ADR-0001: No runtime dependencies

## Context

spec-brief runs in CI next to the credentials a pipeline holds, and in agent
harnesses that act on what a brief directory says. 2025 made the cost of a
dependency tree concrete: packages with billions of weekly downloads were
published with credential-stealing payloads, and a self-replicating worm
spread through maintainers' tokens. A tool that a security team has to audit
before it runs is a tool that does not get installed.

It needs four things a dependency would ordinarily provide: a front-matter
reader, a Markdown scanner, a glob matcher, and argument parsing.

## Decision

`dependencies` is empty, and `tests/source.test.ts` holds it empty and holds
every import in `src/` to a relative path or a `node:` module.

- **Front matter** is read by `src/frontmatter.ts`, a reader for the flat
  subset briefs use. Anything beyond it - nested mappings, block scalars,
  anchors - is reported as unsupported rather than guessed at. A YAML library
  would parse more and would not return the line of each value, which is what
  a finding needs, and what an edit that must leave every other line
  untouched needs.
- **Markdown** is scanned by `src/markdown.ts`, which is not a CommonMark
  parser. It must be exactly right about what is code and what is a comment,
  and is deliberately simple about the rest.
- **Globs** are matched by `src/glob.ts`, which also decides whether two globs
  can meet ([ADR-0005](0005-scopes-collide-by-intersection.md)). No matcher on
  npm does the second.
- **Arguments** are parsed by `node:util`'s `parseArgs`.

## Consequences

About 3,000 lines this repository owns and maintains instead of a dependency
list. The front-matter reader refuses YAML a general parser would accept; a
repository that writes nested front matter gets a finding, not a silent
misreading. The sibling tools `spec-graph` and `spec-guard` made the same
decision for the same reason, and their dialect decisions were read before
these were written.

## Amended 2026-09-26

The glob engine is spec-core's `pattern` module, with the `path` module it
imports, copied byte for byte into `src/vendor/spec-core/` (spec-core
ADR-0001). A copy is not a dependency: `dependencies` stays empty, every
import is still relative, and a test hashes each copied file against
`VENDOR.json`, so the copy changes only by a diff someone reviews. It is never
edited here; it changes in spec-core and is copied again. `src/glob.ts` keeps
what is spec-brief's own - the refusals, the reading of a literal from the
tree ([ADR-0005](0005-scopes-collide-by-intersection.md)) - and the 0.1
functions of the library, over the new engine.

## Amended 2026-09-26: Markdown and front matter

The Markdown scanner and the front-matter reader are spec-core's `markdown`
module, with the `text` module it imports, copied beside the glob engine at
spec-core 4f2826a and verified by hash in the same way. spec-core is exact,
as CommonMark is, about what is code and what is a comment - indented code,
raw-text HTML, code spans that close on a later line, a `<!--` that opens
nothing ([spec-core ADR-0004](https://github.com/spec-family/spec-core/blob/ad26cd8d38673a1e048352ea93a474b0866b6d7a/docs/adr/0004-markdown-structure.md)) -
and one scanner is one set of answers for the family. Its differential test
runs 0.1's scanner and reader beside it and names every difference.
`src/markdown.ts` and `src/frontmatter.ts` are adapters over it, in a brief's
0-based lines, and keep what is spec-brief's to decide:

- **A section is an ATX heading outside a block quote**, and so is the title.
  A setext underline is `---`, which briefs write as a rule between parts. Read
  as a renderer reads it, the prose above the rule becomes a heading and stops
  being content, a filled section reads as empty, and a section no author
  wrote is checked for order and duplicates. A heading in a block quote is
  quoted from another document, and as a section it would split the one it is
  quoted in. Both would be false positives, which cost more than the misses
  of a brief that really writes its sections that way.
- **A task is a list item outside a block quote with `[ ]`, `[x]` or `[X]`**,
  the boxes GFM renders. spec-core also reads `[~]`, `[?]`, `[-]` and others,
  which mean nothing to a reader of the rendered brief, and a quoted list is
  another document's, whose open box would refuse this brief's archival.
- **The links archival rewrites are the ones that write a destination**:
  inline links and images, and definitions, rewritten between their
  `targetStart` and `targetEnd`. A reference is rewritten through its
  definition, once. A link inside a link's text is the link, as CommonMark
  reads it: in `[a [b](b.md)](c.md)` archival rewrites `b.md` and leaves
  `(c.md)`, which a renderer shows as text. An image inside a link's text,
  `[![d](d.png)](d.md)`, is a destination too, and spec-core lists it after
  the link. spec-core reads nothing in an image's alt text or a wiki link's
  text, so the adapter reads those two again for their links and images,
  and finds each destination once. A definition is one CommonMark reads: it
  opens a paragraph or follows another, and its label holds no unescaped
  bracket. The shape of one under a paragraph's text is that text, and so is
  the shape of one in alt text or a wiki link's text, which the adapter,
  reading that text on its own, would take for a definition opening a
  document. The round trip - archive, then unarchive, gives the bytes back -
  stays the oracle. *Amended 2026-09-27*: spec-core took the outer pair of a
  link inside a link as the link, and the adapter read every link's text
  again to find the inner one, so archival rewrote both destinations.
  *Amended 2026-09-28*: spec-core read a definition at the start of any line
  and under any label, and the adapter kept one it found in alt text read
  again, so archival rewrote text a renderer shows as written.
- **A brief's lines end at LF and CRLF only.** The freeze hash is taken over
  them, and a sealed brief must keep its hash. spec-core also ends a line at a
  lone CR, so the adapters hand it one as a space, and every line and column
  it reports is the brief's.
- **Front matter is written only when it is YAML and closed.** spec-core
  recognises TOML between `+++` lines and reports it as a problem; `schedule
  --write`, `archive` and `unarchive` refuse, as `front-matter`, to write into
  TOML or into a block never closed, instead of prepending a second block or
  stopping with an error.

Everything else follows the scanner, and the changelog lists each change a
user can see. Measured on the day, `lint --format json` and `list --format
json` are unchanged on this repository's briefs and on 149 Markdown documents
from the five spec-* repositories read as briefs, and archiving then
reopening each of those rewrites the same links and returns the same text as
0.1 did; the differences appear on the inputs written to show them. The two
modules went from 673 lines to 184.

## Amended 2026-09-26: copied again at cbe2223

The copy was taken again at spec-core cbe2223, with spec-core's `LICENSE`.
The package carries the compiled copies under `dist/vendor/spec-core/`, which
are spec-core's code under MIT, so its notice ships too: `files` names it, and
`tests/vendor.test.ts` and spec-core's `vendor.mjs --check` both require it.
Two of the changes are about globs ([ADR-0005](0005-scopes-collide-by-intersection.md),
amended). The third is the scanner's: a list item's text starts at its content
column, and indented code inside an item starts four columns past it, where
four columns anywhere in a list used to be the item's text. A fence line that
deep is code, or paragraph text, and opens no fence that would hide the rest
of the brief.

## Amended 2026-09-27: copied again at 119345e

The copy was taken again at spec-core 119345e. Two of its changes reach a
user. A link inside a link's text is read as CommonMark reads it, the inner
pair the link and the brackets around it text, so archival rewrites the
inner destination and leaves the outer one as written, and the adapter no
longer reads a link's text again (the note on links above). The refusal of
`**` inside a name writes its advice from the pattern written: `docs/**.md`
is told `docs/**/*.md` or `docs/*.md`, where every such pattern was told
`docs/**/*.md` or `*.md`. The scan's new `unclosedFrontMatter` and
`Block.tag` are not read: the front-matter reader already reports a block
never closed, which is what `front-matter` refuses to write into.

## Amended 2026-09-28: copied again at 65ef842

The copy was taken again at spec-core 65ef842, which reads a link reference
definition where CommonMark does (the note on links above). A definition
cannot interrupt a paragraph: `[r]: r.md` on the line under a paragraph's
text is that text, and archival leaves it as written. A label holds no
unescaped bracket and at most 999 characters: `[[r]: r.md](z.md)` is a link,
and archival rewrites `z.md`, where it rewrote `r.md](z.md)` as the
destination of a definition; `[a\]b]: x.md` is a definition now, and `x.md`
moves with the brief. References follow the definitions, so the brackets
around them read as a renderer shows them.

The adapter drops a definition it finds in alt text or a wiki link's text
read again, and with it the map that kept a destination found twice. The
one such destination was a definition spec-core listed inside alt text
written over lines, and spec-core lists none there now, since no bracket
pairs across a definition's line. Side by side over 600,000 random
documents, the destinations archival rewrites differ from 0.2.3's by these
readings and the brackets around them alone, and none is found twice.

## Amended 2026-09-28: copied again at f9ce375

The copy was taken again at spec-core f9ce375, and two of its changes are
about globs. A trailing `/` on a brace alternative means that directory's
contents, as one on the whole pattern does, so `{src/newmod/,lib}` reads as
`src/newmod/` and `lib` each read alone
([ADR-0005](0005-scopes-collide-by-intersection.md), amended). A pattern that
compiles to more than 65,536 states is a refusal spec-core returns, where it
threw `AutomatonTooLarge` and `src/glob.ts` caught it; the catch went, and
the `glob` finding reads as it did, since the reason is the message the
exception carried. Every other change in the copy is a comment.

## Amended 2026-09-29: copied again at 56c7e54

The copy was taken again at spec-core 56c7e54, whose one change is to the
glob. A brace alternative that names no path is refused, as the same text
written alone is: `{./,src}` read its `./` as every path, and is now the
`glob` error `the braces expand to "./", which names no path`
([ADR-0005](0005-scopes-collide-by-intersection.md), amended). A refusal the
glob already made names the alternative, `{.,src}` as `"."` and `{,src}` as
an empty pattern, where each was `the pattern names no path`. spec-core also
refuses `/./` as it refuses `/.`; spec-brief refuses a leading `/` before
spec-core reads a pattern, so that reaches no scope.

## Amended 2026-09-29: copied again at 7e41240

The copy was taken again at spec-core 7e41240, whose one change is to the
glob: a leading `/` on a brace alternative roots that alternative at the
filesystem's root, as one on the whole pattern does, so `{/docs,src}` is
`/docs` or `src`, where the slash was dropped and it read `docs` or `src`.
spec-brief refuses such an alternative, as it refuses a pattern that starts
with `/` ([ADR-0005](0005-scopes-collide-by-intersection.md), amended), so no
scope reads one rooted. Only `pattern/glob.ts` changed.

## Amended 2026-09-30: copied again at 5666c96

The copy was taken again at spec-core 5666c96, and four of its changes reach
a user. A leading `./` goes with the slashes after it, as POSIX reads them:
`.//docs` is `docs`, where spec-core read `/docs`, and `./{/docs,src}` is
`docs` or `src`. spec-core now says how it reads the start of each brace
alternative, `globAlternatives`, and `src/glob.ts` takes that reading where
it read the braces again itself
([ADR-0005](0005-scopes-collide-by-intersection.md), amended). A front-matter
key is a word of any script, so `狀態: 已接受` is a key and its value, where
it was a line the front matter could not read; a full-width colon still separates
nothing, as in YAML. A value that starts with a letter of any script is
written plain, so archival writes `status: 封存`, where it wrote
`status: "封存"`. The `text` module gains `displayWidth`, the columns a text
takes in a terminal, and `list`, `schedule` and `matrix` pad their columns
by it, where `padEnd` counted a Han character as one column of two.
`rebaseGlob` is not read: spec-brief takes no pattern on the command line,
only those a brief or the configuration writes.

## Amended 2026-10-09: what the parser takes is not what names something

Arguments are parsed by `parseArgs`, which says what was typed and leaves to
the tool whether it names anything. A command-line framework would have
brought that check; spec-brief had not written it. Measured on 2026-10-09
through the launcher, 65 command lines each in a tree of its own, before this
amendment:

- `new "T" --id ""` wrote `briefs/_t.md`, a file `lint` and `list` never read
  again. `--root ""` and `--root " "` ran in the current directory.
  `archive --summary ""` wrote a banner without the sentence, and
  `init --briefs " "` made a directory named with a space.
- `new --depends-on ","` scaffolded a brief with no dependency.
- `list nonsense`, `matrix 12 extra` and `schedule later --write` ran as if
  the argument were not there, and `init mydir` set up the current
  directory.
- `--root notes.txt`, a file, and `--root nowhere`, which does not exist,
  had the search for a configuration go on from the parent: `lint` reported
  on the tree above, and `new` wrote a brief into it.

Each ended with exit 0, having answered a question nobody had put: the
fall back to a default that the family contract rules out for a
configuration
([spec-core ADR-0005](https://github.com/spec-family/spec-core/blob/ad26cd8d38673a1e048352ea93a474b0866b6d7a/docs/adr/0005-the-family-contract.md)),
and that [ADR-0004](0004-archival-is-a-planned-transaction.md) rules out
for `SOURCE_DATE_EPOCH`. A value comes out of a shell variable as often as
it is typed, and `--root "$DIR"` where the variable is not set is the line
this is about.

**An input that is set and names nothing is refused**: exit 2, one line
that names it, nothing written.

- **An option given nothing.** Every option that takes a value refuses one
  that is empty or only space, by the option's name, where the command line
  is read and before anything else is. No option here gives an empty value
  a meaning, so the rule has no exception: `--summary ""` is the one that
  was read as the option left out by design, and a script that has no
  summary leaves the option out. The values refused already - an empty
  `--type`, `--wave`, `--date`, `--pr`, `--commit`, `--base` or `--format`,
  and `init`'s `--briefs` and `--archive` - say the same line now. A test
  holds the rule to every option the help gives a value. The library is as
  it was: `planArchive` given an empty summary writes a banner without one,
  since a caller that passes a value wrote it.
- **A list that names nothing.** `--depends-on` is the one list, and one
  that holds no id is refused: a brief that depends on nothing is scaffolded
  without the option. A place in a list that names no brief is refused as
  well, the comma too many in `7,8,` and the gap in `7,,8`. A test had held
  since 0.1.0 that such a comma is dropped; but a list a script builds as
  `"$A,$B"` reads `7,` when `$B` is not set, and a brief scaffolded from it
  depends on one brief where two were meant, which no later command can
  know.
- **An argument a command does not take.** `init`, `list`, `matrix` and
  `schedule` take none, and refuse one with its name and their usage.
  `init`'s names `--root`, which sets up another directory, and `--briefs`,
  since a person who typed `init mydir` meant one of the two.
- **A `--root` that is no directory.** A file, or a path that does not
  exist or cannot be reached, is refused. `init` alone is given a root that
  is not there, and makes it, which is what its refusal of an argument
  points to. A directory below the configuration's stays a place to start
  from. `--version` and `--help` open no root and check none.
- **A configuration that is a directory**, named by `--config` or found
  under the configuration's name, ended the run on `unexpected error:
  Error: EISDIR` and a stack. It is a configuration that does not load, and
  says so in a line. One that is not JSON already did, in the parser's
  words, which quote the file: a line break in the quote made the line two,
  and any other control character went to the terminal. Each is written as
  its escape.

Left as they are, and measured the same day:

- `--config <file>` beside `--no-config` runs on the defaults, the file
  unread. The help says of `--no-config` that it ignores any configuration
  file, so this is what was documented, and a refusal is a decision of its
  own.
- An option every command accepts and one command has no use for, such as
  `init --config` or `init --strict`, is taken and not read.
- An empty item in a list that names a brief, as above.
- On Linux and macOS a `--config` below a file, `notes.txt/x.json`, was not
  measured; on Windows it is reported as a file that does not exist.

## Amended 2026-10-11: an option a command does not read

The amendment of 2026-10-09 left two things as they were: an option every
command accepts and one command has no use for, and `--config` beside
`--no-config`. spec-graph, spec-guard and spec-harness refuse the first, for
the reason spec-guard's README gives: `query --strict` taking the flag and
doing nothing with it would tell someone their query was strict.

Measured on 2026-10-11 through the launcher (Windows 11, Node 24.18.1): the
eight options offered to every command against each of the eight commands,
and the seventeen options of single commands against each command, every
line in a copy of a tree of its own beside the same line without the option.
The tree is built so that the option can matter - a configuration that names
another directory beside a `briefs/` the defaults would read, a second
configuration file, a warning, a collision over a directory git ignores, a
run from below the top of a repository with no configuration - and an option
counts as read when the two runs differ in exit code, stdout, stderr or the
files left behind.

- Of the 64 pairings of a command with an option offered to every command,
  54 are read. Ten ran as the line without the option does, exit 0: `init`
  with `--config`, `--no-config`, `--strict`, `--no-git`, `--color` and
  `--no-color`, `new` with `--strict`, `--color` and `--no-color`, and
  `list --strict`. `--no-git` is read by `new`, `list` and `unarchive` only
  where no configuration says where the root is: git's answer is then the
  root, and without git it is the directory the run started in.
- An option of one command on another is the parser's to refuse, as an
  option it does not know, and all 117 such pairings were exit 2 already.
- `--config <file> --no-config` ran on the defaults with the file never
  opened, one that does not exist included, and `--color --no-color`
  without colour: each as the line with one of the two, and no word of the
  other.

**An option is refused where taking it would tell someone what is not so**:
exit 2, before anything is opened or written, in one line that names the
command, the option, what the command does read and what it takes besides.

    spec-brief: init does not read --strict; it reads --root, --format, --briefs and --archive, and takes --no-config, --no-git and --no-color

- `init --strict` says the briefs were set up strictly, where nothing was
  strict, and `new --strict` and `list --strict` that a warning would have
  failed the run, where neither has one.
- `init --config team.json` says the configuration was written there, where
  `.spec-brief.json` was. It is the pairing that most needed a word.
- `init --color` and `new --color` say colour was printed, where neither
  prints any.
- The option named is the first such on the line as it was typed.

**Two options of which one would go unread are refused together**, by both
names and for the same reason: `--config team.json --no-config` says the
file was read, where the defaults ran, and `--color --no-color` that colour
was forced on, where it was off. The file is not looked for first: the pair
is refused whether or not it is there.

**An option that asks a command to leave out what it never does is taken.**
It asks for what is already so, and tells nobody anything else:

- `--no-color` on `init` and `new`, which print no colour;
- `--no-git` on `init`, which asks git nothing;
- `--no-config` on `init`, which opens no configuration file. It writes over
  none either: where a configuration is already there, `init --no-config`
  stops as `init` does.

A script that runs every command in a tree without git, or into a log,
passes such an option to each of them. This repository's own suite passes
`--no-git` to `init`; spec-harness has run
`list --archived --format json --no-color` and
`archive <id> --dry-run --format json --no-color` since its 0.1.0; and
spec-guard takes `--no-color` on `query`, and spec-graph `--no-config` on
`diff`, on the same ground. So of the ten pairings that ran as the line
without the option does, six are refused and four are taken.

What else is left as it is, and why:

- **An option a format has nothing to read for.** `--color` beside
  `--format json` says colour was printed, where JSON has none, and by the
  rule above would be refused. It stays, with `--no-color` beside it: that
  pairs an option with the value of another, a caller that asks for JSON
  passes `--no-color` beside it, and a test has held since 0.1.0 that
  `--format json --color` writes no escape. It is the one pairing left
  taken that says what is not so.
- **`--help` and `--version` answer first**, as they do over a `--format`
  the command does not write and a `--root` that is no directory: the
  refusal is asked where those two are, once a command is known.
  `init --strict --help` prints the help. The refusals of 2026-10-09 are
  made where the line is read, before either, and still are.
- **`list --ready --archived`** prints what `list --ready` prints, since an
  archived brief is never ready. Both are read and the answer to the two
  together is true, so it is no pair of this kind.
- **`archive --no-git --allow-dirty`**: without git no tree is measured, so
  the option asks for what is already so, and is taken by the rule above.
  `--commit` or `--base` beside `--no-git` was refused already, by name.
- **An option given twice** is read as its last, `--format json --format
  pretty` as `pretty`. That is the parser's reading, and the one an alias
  with a default and a line that overrides it rely on.

The rule is two functions of the command and the option, asked once per
run, and not a table beside the commands': a table built when the module
loads is static to Stryker, and each of its mutants then runs the whole
suite ([ADR-0009](0009-mutation-testing.md)). A test holds the rule to
every pairing, the 58 that run and the 6 that are refused, and to the
commands and options the help lists.

Each refusal is input refused that was accepted, a minor release
([spec-core ADR-0009](https://github.com/spec-family/spec-core/blob/ad26cd8d38673a1e048352ea93a474b0866b6d7a/docs/adr/0009-versions-before-1-0.md)).

**`FORCE_COLOR=false` is off.** The same day, in the three tools that read
the variable: off for exactly `0` and exactly `false`, on for any other
value that is not empty, and as unset when empty
([spec-core ADR-0005](https://github.com/spec-family/spec-core/blob/ad26cd8d38673a1e048352ea93a474b0866b6d7a/docs/adr/0005-the-family-contract.md)).
`false` forced colour on here, into a pipe too, where Node itself
(`getColorDepth({ FORCE_COLOR: 'false' })` is 1 on 24.18.1) and
`supports-color` read it as off. Only the two spellings are off: Node reads
every word it does not know as off, `FALSE` and `no` among them, and here
each of those still forces colour on, as the family's reading has it.

## Amended 2026-10-18: one value, and a wrong line beside `--help`

The amendment of 2026-10-11 left two things as they were: an option given
twice, read as its last, and `--help` and `--version`, which answered
first. The family contract decides both
([spec-core ADR-0005](https://github.com/spec-family/spec-core/blob/ad26cd8d38673a1e048352ea93a474b0866b6d7a/docs/adr/0005-the-family-contract.md),
amended 2026-10-18), and this is how spec-brief reads it.

Measured on 2026-10-18 through the launcher at cab7f8b (Windows 11, Node
24.18.1), 620 command lines, each in a copy of a tree of its own: each of
the 35 pairings of an option that takes a value with a command that reads
it, given two values in either order and one value in two spellings; the 47
pairings of a flag with a command that reads it, the flag given twice; and
48 lines spec-brief refuses, alone and with `--help` or `--version` before
or after them.

- Each of the 35 read the later of two values: `--root nowhere --root .`
  ran in `.`, `--config alt.json --config .spec-brief.json` read the
  second, `new T --id 50 --id 51` wrote `51_t.md`. One value given twice
  was taken once, and so was each flag.
- An option the parser does not know, an option given no value or an empty
  one, a value given to a flag, a command that is none and an argument a
  command does not take, `init mydir` beside `--root mydir` among them,
  were refused with `--help` or `--version` on the line. The other 40 lines
  printed the help or the version, exit 0: the options a command does not
  read and the two pairs, a `--format` the command does not write,
  `--wave x`, `--pr 0`, `--depends-on ,`, `--date nope`, `--commit=-x`,
  `--commit` beside `--no-git`, `init --briefs ../x`, `archive 1 2` and
  two values among them.
- `--help` beside `--version`, in either order and by either name, printed
  the version.

**An option that takes one value is given one.** Two values that read as
two are refused, exit 2, before anything is opened, in one line that names
both as they were written:

    spec-brief: --root is given "nowhere" and ".", and takes one value; give one of the two

Two values are compared as each is read: `--root` resolved from the
directory the process runs in and `--config` from the root, as the run
resolves them; `--briefs` and `--archive` as directories of the
repository; `--wave` and `--pr` by the number their digits write;
`--depends-on` by its ids, in the order the brief writes them; `--summary`
trimmed, as the banner writes it. The rest are read as written, in their
own case, which is how spec-brief reads them. The first option given two is
the one named.

- **A path is resolved, not followed.** A link and the directory it names
  are two values, since the line is checked before the disk is read.
- **A revision is read by git**, which is asked nothing for a line, so
  `--commit HEAD` beside the hash it names is two values. "As each is
  read" is met for every value the line alone can read; for a revision it
  cannot be without a git process for every line, and two spellings of one
  commit are refused rather than one of them left unread.
- **No option here is a list each use adds to.** `--depends-on` holds its
  list in one value, and is held to one value: `7,8` beside `8,7` is two,
  since the brief writes its ids in their order.

That retires the reading of 2026-10-11 that an option given twice is its
last because an alias with a default and a line that overrides it rely on
it: the line read the alias's value nowhere, and said nothing of it.

**A wrong line is refused with `--help` or `--version` on it.** Every
refusal the line alone decides is made where the line is read, before either
is answered. The refusals of 2026-10-09 were made there already; those of
2026-10-11 move there, and a format the command does not write with them;
and so do the values a command checked as it ran, a number, a list, a date,
a revision, `init`'s directories and a second brief, in the words they had.
`--commit` or `--base` beside `--no-git` is refused there too, where the
engine refused it once the configuration was read; the engine still refuses
it, for a caller of the library. `--help` beside `--version` is refused, in
either order and by either name, `-hv` among them:

    spec-brief: --help is given beside --version, and one of the two answers would go unread; give one of the two

Two kinds of refusal are left to the run, which `--help` and `--version`
do not start. The contract does not decide them, and this keeps what was:

- **What only the tree can refuse**: a `--root` that is not there or is a
  file, a configuration that does not load, an id that is taken or holds the
  configuration's separator, a type the configuration does not have, a brief
  or a commit that is not there, `init` over a configuration. `--help` and
  `--version` open nothing, as the amendment of 2026-10-09 has it, and a
  refusal that reads the disk is not one of the line.
- **A command that lacks what it takes**: `new` without a title, and
  `archive` or `unarchive` without a brief. `new --help` is how a person
  asks what to give it, and prints the help.

A test holds each refusal of the line to `--help`, `-h`, `--version` and
`-v`, before the line and after it, and each of the two kinds above to the
help and the version.

Each refusal is input refused that was accepted, a minor release
([spec-core ADR-0009](https://github.com/spec-family/spec-core/blob/ad26cd8d38673a1e048352ea93a474b0866b6d7a/docs/adr/0009-versions-before-1-0.md)).

## Amended 2026-10-19: a drive letter, a revision and a set of ids

The amendment of 2026-10-18 compared two values of one option as each is
read, and left three to be read by the line where the run reads them
otherwise. Measured on 2026-10-19 through 0.9.0's launcher (Windows 11,
Node 24.18.1), in a repository of its own with two commits:

- `list --root C:\x --root c:\x`, in either order, and two `--config`
  values whose drive letters differ in case, were refused as two values,
  where `list --root c:\x` alone runs as `list --root C:\x` does: Node's
  `path.resolve` keeps the case a drive letter is written in. So was
  `--root C:\x` beside `--root c:\X`.
- `archive 1 --commit HEAD` beside the hash HEAD names, in either order,
  beside its short hash, and beside `main`, and `--base main` beside the
  hash `main` is at, were refused as two values; so, with `--help` or
  `--no-git` on the line, was the first.
- `new T --depends-on 7,8 --depends-on 8,7`, `--depends-on 7 --depends-on
  007` and `--depends-on 7,8 --depends-on 7,8,7` were refused as two
  values, where `--depends-on 7,7` alone scaffolds a brief that depends on
  `7` twice, and `007` names the brief `7` names.

**A drive letter names its volume in either case**
([spec-core ADR-0005](https://github.com/spec-family/spec-core/blob/ad26cd8d38673a1e048352ea93a474b0866b6d7a/docs/adr/0005-the-family-contract.md),
amended 2026-10-19). On Windows a resolved path starts with its drive
letter or a backslash, and that first character is folded before two
values of `--root`, or of `--config`, are compared. The rest is compared as
it resolves, so `C:\x` beside `C:\X` is still two: whether they are one
directory is the disk's to say. A path written `\\?\c:\x` keeps its letter
as written, and no other host has a drive letter.

**A revision written two ways is asked of git, once, by the run.** Where
two values of `--commit`, or of `--base`, differ as written, the line
keeps both, and `archive` asks the git it reads revisions with, once the
repository is open, what commit each names: one `git cat-file
--batch-check` for every such value of both options, each on a line as
`<revision>^{commit}`, which git resolves as `rev-parse --verify`, the
run's own reading, resolves it. Two that name one commit are one value,
and the run reads the later. Two that name two commits, one git cannot
name, a root with no repository, and a value with a line break in it,
which would be two questions, are refused as before, in the same line.
`--help` and `--version` start no run and `--no-git` asks git nothing, so
beside any of the three the line refuses the two, as it did. A line the
line itself refuses for another option given two values is refused for
that one first, since it is read before git is asked. That retires the
reading of 2026-10-18 that two spellings of one commit are refused rather
than one of them left unread: where git says they are one, neither is.

**`--depends-on` is read as the set of ids it names**, each as a
dependency is matched to a brief: an id written in digits by the number
they write, so `7` and `007` are one, and any other as written. Order and
repetition make no second value, and the brief is scaffolded with the
later as it was written. That retires the reading of 2026-10-18 that `7,8`
beside `8,7` is two because the brief writes its ids in their order: both
name the same briefs, and the order the brief writes is the one read.

Nothing that ran is refused, so this is a patch
([spec-core ADR-0009](https://github.com/spec-family/spec-core/blob/ad26cd8d38673a1e048352ea93a474b0866b6d7a/docs/adr/0009-versions-before-1-0.md)).
One refusal changes its words: `--commit HEAD --commit=-x` is refused as
`"-x" is not a revision`, which the line checks of the value the run
reads, where it was refused as two values.
