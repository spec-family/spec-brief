---
status: accepted
date: 2026-09-24
---

# ADR-0005: Scopes collide by intersection

## Context

Two briefs in one wave collide when both can write one file. Scopes are
globs. Comparing them as strings, or by shared prefix, misses the collision
that matters: `src/auth/**` and `src/**/session.ts` share nothing a string
comparison sees and both cover `src/auth/session.ts`. One measured repository
keeps a "trees" column in its roadmap for exactly this question; 29 of its 61
live briefs were checkable from it at all.

## Decision

**Two globs are intersected.** A dynamic programme over segments, where `**`
absorbs zero or more of them, and within a segment over characters, where `*`
absorbs zero or more. It answers exactly, for the supported dialect, whether
some path matches both, and it returns one: a witness a reader can check by
eye. Completeness follows from a shortest-witness argument written at the
function, and the suite checks it against brute-force enumeration over a
seeded corpus of pattern pairs.

**Nothing compiles to a `RegExp`.** Matching and intersection cost the product
of their inputs' lengths. `*a*a*a*a*b` against a long name cannot backtrack
into an exponent - the hazard the sibling `spec-graph` measured in its
ADR-0017.

**A literal path names a directory, unless it names a file.** `src/auth`
covers everything beneath it. A path the tree tracks as a file, or one with an
extension, matches only itself: otherwise `src/a.ts` would collide with
`**/session.ts` through a `src/a.ts/session.ts` nobody can create. The first
version of the matrix did exactly that, on the suite's own corpus. A trailing
`/` always means a directory. False positives cost more than misses; a
collision report that cries wolf gets switched off.

**An unscoped brief is not a safe brief.** A brief in a shared wave with no
`affectedFiles` is reported as unscoped, a note, because it cannot be proved
apart from anything.

## Consequences

Negation (`!pattern`) and extended globs are refused rather than
approximated. A shared directory without a shared file is a separate rule, off
by default: it hints at semantic overlap and is not a merge conflict.

## Amended 2026-09-26

The engine is spec-core's now (its ADR-0001 and ADR-0003): the `path`
dialect, compiled to a Thompson automaton, with a breadth-first witness search
over the automata's product. It is copied into `src/vendor/spec-core/` and
verified by hash, and spec-brief, spec-graph and spec-guard read one pattern
the same way. The dynamic programme above, and its brute-force test, went with
it; spec-core checks its engine against an oracle, brute force and the three
engines it replaced. What this repository checks against brute force now is
the scope arithmetic below (`tests/scope.test.ts`). Four decisions change.

**A literal's reading comes from the tree.** The extension was a guess, and it
guessed wrong both ways: `Dockerfile` has none, so it was read as a directory
and collided with `**/x.ts` through a `Dockerfile/x.ts` nobody can create;
`docs/v1.2` has one, so it was read as a file and every collision inside it
was missed. Now a path the tree holds as a file is that file, one it holds as
a directory is everything beneath it, and a path it does not hold is a file
unless it is written with a trailing `/`. A file is the reading that invents
nothing: a directory read as a file can only miss a collision, and the author
is told. `literal-read-as-file`, a note, names a literal the tree does not hold
and whose name has no extension - `src/newmod` - and says to write
`src/newmod/` for a directory. The spelling still decides whether to say
something; it no longer decides what the pattern means. Without a tree - the
library called with no files - every literal is a file, for the same reason.

Archival matches the files a round changed, and reads a literal as either: its
own path and everything beneath it. The paths are real files, nothing lies
beneath a file, so the reading cannot invent a match; and the tree has changed
since the scope was written, by the round itself.

**A collision witness is a file.** A trailing `/**` is at least one segment, as
`.gitignore` reads it, and a trailing `/` means the same. `docs/adr/**` against
itself names `docs/adr/x`, never `docs/adr`, and `src/**` no longer matches
`src`.

**Protection wins.** What a brief may write is its `affectedFiles` less its
`protectedFiles`. "All of `src/` except the schema" was a contradiction, and is
now written `affectedFiles: [src/**]` with `protectedFiles: [src/db/schema.ts]`.
`scope-contradiction` fires only for an affected pattern the protections cover
entirely - nothing of it is writable - decided by `globCovers`, and reports
every such pattern in one finding per brief. Two briefs collide where their
writable scopes meet: `globWitness([a, b], [...protected of both])` for each
pair of affected patterns, so a file either brief protects is one it will not
write, and no collision.

**Undecided is an answer.** The search is exact but has a budget, 200,000 search
states, so that a pathological pair costs seconds and not a hang: `*a` followed
by fourteen `?` against itself reaches it in about four seconds on the
workstation of ADR-0009, where scope patterns decide in a fraction of a
millisecond. A pair the search cannot decide is `collision-undecided`, a
warning, and never a collision or a clean pair; a pattern whose protection it
cannot decide is a `scope-contradiction` warning rather than an error.

## Amended 2026-09-26: two stars in a name, and parentheses

spec-core cbe2223 changed two readings, and the copy took them
([ADR-0001](0001-no-runtime-dependencies.md), amended).

**`**` inside a name is refused.** `docs/**.md` was read as `docs/*.md`, as
gitignore, bash and minimatch read it; the tools the family replaced read it
three ways, and the quiet one-level reading dropped every nested document from
a scope that used to include them. A scope that silently narrows misses
collisions, so the pattern is an error, `glob` in `lint`, with the two
spellings it could have meant.

**A group is an extended glob only when it holds a `|`.** `+(a|b)` is refused
as before, with `{a,b}` as the way to write it; `C++(notes).md` and
`report(2017).md` are names with parentheses in them, as ripgrep and
`.gitignore` read them, where they used to be refused.

## Amended 2026-09-28: a trailing slash inside braces

spec-core f9ce375 reads a trailing `/` on a brace alternative as it reads one
on the whole pattern, and the copy took it
([ADR-0001](0001-no-runtime-dependencies.md), amended). `{src/newmod/,lib}`
was the literals `src/newmod` and `lib`, each read from the tree, so a
directory the tree did not hold yet was a file: the scope matched a
`src/newmod` nobody will create, a collision with a brief writing
`src/newmod/index.ts` was missed, and `literal-read-as-file` told the author
to write the trailing `/` they had written. Now the alternative is
`src/newmod/`, the directory's contents whatever the tree holds, never the
directory itself and never asked about - the decision above, that a trailing
`/` always means a directory, held inside braces too. A directory the tree
holds reads as it did, everything beneath it.

`literal-read-as-file` names the bare names alone, `lib` here, and a pattern
left with none the tree cannot place is `glob-matches-nothing`'s when it
matches nothing, as `src/newmod/` alone is. Archival, which reads a literal as
either, no longer takes a changed file at `src/newmod` itself as inside
`{src/newmod/,lib}`, as it never took one inside `src/newmod/`. The
alternative's base, which `shared-directory` compares, is `src/newmod`
whatever the tree holds, where it was `src` while the tree did not hold the
directory.

## Amended 2026-09-29: the note's advice inside braces

`literal-read-as-file` told the author of a bare name inside braces to write
a directory with a trailing `/`, in an entry of its own: the only way to say
one until the amendment above. Now its advice is the pattern as written with a `/`
ending each alternative it names, or each such alternative in an entry of
its own: for `lib/{util,new}` in a tree holding `lib/util` and not
`lib/new`, `lib/{util,new/}` for a directory, or `lib/new/`. It is built
from what was written, escapes and nested braces included, as spec-core
builds its advice for `**` inside a name, and the places a `/` goes are
checked against spec-core over a generated corpus: written where an
alternative ends, it changes that alternative alone.

Where more of the pattern follows braces, `{a,b}/new`, no `/` written inside
them ends one alternative alone, and the advice is an entry of its own,
`a/new/`. A pattern with a class is advised the same way: a class may hold a
brace or a comma, and spec-brief does not read classes to place a `/`. What
the note fires on is unchanged.

## Amended 2026-09-29: an alternative that names no path

spec-core 56c7e54 refuses a brace alternative that names no path, as it
refuses the same text written alone, and the copy took it
([ADR-0001](0001-no-runtime-dependencies.md), amended). Since the amendment
above, a trailing `/` on an alternative is the directory's contents, and
`{./,src}` read its `./` as the contents of `.`: every path, where `./`
alone is refused as naming the root. A scope that is every path collides with
everything; in `protectedFiles` it made each affected pattern entirely
protected, so `scope-contradiction` said nothing of the brief was writable
and pointed at the affected patterns, not at the protection. It is now `glob`'s error, `the braces expand to "./",
which names no path`, with `{src,./}`, `{.,src}/` and `.{/,src}`, which the
braces expand the same way. A refusal the glob already made names the
alternative: `{.,src}` is `"."`, and `{,src}` an empty pattern. An
alternative with a name in it reads as it did: `src/{./,a}` is `src/` or
`src/a`, and `{./a,b}` is `a` or `b`.

`writtenAlternatives`, which places the `/` of the note's advice, is checked
against spec-core again over a corpus with `.` and `./` among its atoms. At
f9ce375 it met patterns such as `{./a/,./}`, whose alternatives written alone
did not read as the pattern, since `./` alone was refused; spec-core refuses
them now, and on each pattern of the corpus it accepts the two agree.

## Amended 2026-09-29: an alternative that starts with "/"

spec-core 7e41240 reads a leading `/` on a brace alternative as it reads one
on the whole pattern, and the copy took it
([ADR-0001](0001-no-runtime-dependencies.md), amended). `{/docs,src}` was
`docs` or `src`: the core read the pattern's own leading slash before it
expanded the braces, and one an alternative gave after, as an empty segment,
which names nothing. Now it is `/docs`, rooted at the filesystem's root,
which no repository path is under, or `src`. Read so, `docs` would fall out
of the scope with nothing said, and a collision with a brief writing
`docs/a.md` would be missed. spec-brief refuses a pattern that starts with
`/`, since a scope is the repository's, and it refuses such an alternative
the same way, as `glob`'s error, naming the text the braces give:
`a pattern is relative to the repository root, and the braces expand to
"/docs", which starts with "/"`.

A leading `./` is dropped first, from an alternative as from a whole
pattern, so `{.//docs,src}` and `./{/docs,src}` are refused as naming
`/docs`. `.//docs` alone is refused in the words `/docs` is: spec-core read
it as `/docs` already, and spec-brief, which looked for a `/` at the start,
passed it on to scope nothing. (Amended 2026-09-30, below: spec-core reads
all three as relative now, and so does spec-brief.) A `/` after anything
else starts no text:
`docs/{/a,b}` is `docs//a`, which is `docs/a`, or `docs/b`, as it read
before.

The bases spec-core gives would decide the refusal alone, since the base of
every alternative it roots starts with `/`, but they do not say which
alternative that was. spec-core keeps nothing of the texts its braces give,
so `src/glob.ts` reads them as the core expands them, escapes, classes and
lone braces included, once the core has parsed the pattern. A generated
corpus holds the two together: a pattern is refused exactly where the core
gives a base that starts with `/`, and the text named is rooted written
alone. `writtenAlternatives` is checked against spec-core again over a
corpus with `/` and `/a` among its atoms, and on each pattern of it that
spec-brief accepts the two agree.

## Amended 2026-09-30: a witness from the tree

The witness was the shortest path the search could build, and the search
does not read the tree: two briefs writing `src/Shop.Application/**` and
`**/OrderService.cs` were told they both cover
`src/Shop.Application/OrderService.cs`, in a tree whose file is
`src/Shop.Application/Orders/OrderService.cs`. A reader who looks for the
file named and does not find it doubts the collision, and a collision
report that is doubted is switched off. spec-brief holds the tree's files
already, for the literals.

**The witness is a file of the tree where there is one.** Where the search
finds a meeting, `meet` reads the files, and names the first, in the list's
order, that both patterns match and neither brief protects; git's list is
sorted, so the file named is the same on every run. Where the tree holds
none, the search's path stands, and is said to be an example: `both cover
src/newmod/a.ts, an example not in the tree`. JSON says which as `inTree`
on each pair of patterns, `null` when the tree could not be read; it is a
field added to schema 2, which a removal or a rename would bump. The files
each pattern matches are found once per run and pattern, and only for a
pair the search found meeting or could not decide: a pair it proves apart
has no such file.

**A file of the tree decides a pair the search could not.** A pair that
meets the budget is undecided, a warning, because the search guesses
nothing. A file that exists, that both patterns match and that neither
brief protects is not a guess: both briefs may write it, and each match is
decided by the automaton, exactly. So such a pair is a collision, an error,
naming the file. False positives cost more than misses, and this is
neither: it reports a collision the search could only not prove. It can
turn a run that passed with a warning red, so it is a change a minor
release carries. `schedule` reads the tree as `matrix` does, so the two
still agree on which briefs can share a wave.

The GitLab fingerprint of a collision is built from the pair of briefs,
not from its message, so the file named changing is not a problem fixed
and another found.

## Amended 2026-09-30: a "/" after a leading "./"

spec-core 5666c96 reads a leading `./` as POSIX does, with the slashes after
it: `.//docs` is `./docs`, which is `docs`, where spec-core read `/docs`,
rooted at the filesystem's root
([ADR-0001](0001-no-runtime-dependencies.md), amended). A `/` the braces
give after the pattern's `./` is one of those slashes, so `./{/docs,src}`,
which is `.//docs` or `./src`, roots neither alternative, and neither does
`{.//docs,src}`. spec-brief refused all three as naming `/docs`, since that
was the copy's reading (the amendment of 2026-09-29 above). It reads them as
the copy does now, relative to the repository root, so a scope written so
means what it names. `.//` is the root itself, refused as `./` is. A `/`
that no `./` of the pattern's stands before still roots its text, and is
refused as it was: `{./x,/docs}` names `/docs`.

`src/glob.ts` no longer reads the braces to find a rooted alternative.
spec-core says how it reads the start of each alternative, `globAlternatives`: whether a `/`
roots it, and its text without the `./` and the slashes it starts with.
Reading the braces a second time was the reason the two could disagree, and
did here: the copy of the old reading would have gone on refusing `.//docs`.
The refusal names spec-core's text behind one `/`, so `{//docs,x}` names
`/docs`, where it named `//docs`, and `{/./docs,x}` names `/docs`. A `}` or
`,` no group took is written as the class of that one character,
`{/a,x}}{b,c}` naming `/a[}]b`, which reads the same inside braces as
outside them. The generated corpus holds the refusal to spec-core's bases
as before: a pattern is refused exactly where the core gives a base that
starts with `/`, and the text named is rooted written alone.

## Amended 2026-10-07: the grid marks what the run reports

The matrix a terminal shows is the run's report, not a picture of the scopes
beside it. `matrix` prints no list of findings in that format: the marks in
the grid, and the lines beneath it that say why, are how a person reads them.
So a mark is a finding, and a rule that is off marks nothing.

It did not hold. The grid was drawn from every pair the comparison found,
whatever the rules said, and the shared directory showed it: the decision
above makes it a separate rule, off by default, because it hints and is no
merge conflict, and two briefs writing `src/a.ts` and `src/b.ts` were marked
`~` all the same, over a line saying both write into `src/`, with no finding
behind either and nothing in the exit code. In a repository whose briefs all
write under `src/` that is a mark on every pair, the report that cries wolf
the rule was turned off to avoid. A brief with no scope was listed with
`unscoped` off, and a collision marked `X` with `collision` off, the same
way.

The findings and the grid are now made from one thing, the report with what
a rule that is off would have marked left out (`reported` in
`src/collisions.ts`), so they agree by construction: `·` where the run
reports nothing, and `~` once a repository turns `shared-directory` on. A
legend that called the mark no finding would have kept the noise and asked
the reader to discount it.

`--format json` is a document for a script and keeps both: every pair the
comparison found under `waves`, `sharedDirectories` among them, and the run's
`findings` beside them, which say which of those it reports.

## Amended 2026-11-12: a pair proved apart is not searched

Two briefs of a wave were compared by searching every pair of their
patterns, each search over the product of the two patterns and every
protection of both briefs. The work grew with the pairs times the
protections: two briefs of 200 patterns, one protection to every four,
took 17 seconds, and two of 50 names under `**/`, with no protection, more
than two minutes, since proving no file ends in both `a3.ts` and `*.b7`
walked the automata of every protection as well.

Most pairs of a wave share no path, and the protections cannot make a pair
share one. So a pair is first asked what each pattern fixes of every path it
matches: the directories it lies under (spec-core's `bases`), and how its
last name starts and ends, the text before the name's first piece of syntax
and after its last. Two patterns under unrelated directories, or whose last
names cannot start or end alike, share no path. A pattern whose written last
name is not the path's, a literal read as a directory, a brace whose
alternatives end in different directories, or an escape, fixes no name. A
pair this does not settle is searched without the protections, and one that
search proves apart is apart. Only the rest are searched as before, so
every collision and every witness named is the one the search with the
protections finds. A pair the search with the protections could not decide
within its budget, and either test proves apart, is no longer reported as
undecided.

The test is checked against brute force over generated patterns
(`tests/scope.test.ts`): it never calls a pair apart that a path of the
enumeration matches both of. Two briefs of 3,000 patterns now compare in
under a second.

## Amended 2026-12-06: spec-core proves a pair apart

The test of the amendment of 2026-11-12, what each pattern fixes of every
path it matches, moved into spec-core's witness search (`globsApart`, its
ADR-0003, amended 2026-12-06), which asks it of every pair of globs before
searching, for every tool of the family. spec-brief's copy, which read a
pattern's text, is gone. spec-core reads the parsed tokens of each brace
alternative, so it fixes a name where spec-brief's copy fixed none: an
escaped character is a literal one of the name, and a brace whose
alternatives end in different directories is read alternative by
alternative. It proves more pairs apart, never one that shares a path:
spec-core checks it against its witness search over every pair of a pattern
alphabet, and `tests/scope.test.ts` still checks it against brute force over
generated scopes, through spec-brief's own literal readings.

## Amended 2026-12-06: one file named in two cases

Scopes compare case-sensitively, as paths do on every host (spec-core's
ADR-0005), so `src/Loans.js` in one brief and `src/loans.js` in another of
its wave never collided. On Windows and on macOS's default filesystem the
two are one file: once both rounds land, a checkout there cannot hold both,
and git reports a clash nobody planned.

`collision-case`, a warning, is the matrix's: for a pair of briefs of one
wave that neither collides nor is undecided as written, each scope is
lowered - every pattern of `affectedFiles` and `protectedFiles` in lower
case, by `toLowerCase`, as `glob-mistyped` lowers one - and the two are
compared as before. A pair that meets is reported once, on the later brief,
naming each pair of patterns as written and the file they name, which is the
search's example in lower case and never a file of the tree.

- **One defect, one finding.** A pair that collides as written is a
  `collision`, and its case is not reported again; a pair named in two cases
  is not reported as writing into one directory either.
- **A miss before a false report.** A lowered search that meets its budget
  says nothing, and so does a pattern whose lower case does not parse,
  `[Z-a]`, whose range runs backwards once lowered. Filesystems fold case by
  their own tables; where those and `toLowerCase` differ is a miss too.
- **`schedule` does not move a brief for it.** The waves are what the
  case-sensitive comparison computes, which is what Linux CI holds; the
  finding is the warning that a developer's checkout will clash.
- **A warning first.** New rules start as warnings; a repository that wants
  it to fail a run sets it to `error`.

`--format json` lists each such pair under `caseCollisions` in its wave,
with `a`, `b` and `overlaps` as `collisions` has them, each overlap without
`inTree`, since the file named is always an example. The field is added, so
`schemaVersion` stays 3. The grid marks the pair `C`.
