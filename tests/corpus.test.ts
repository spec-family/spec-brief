import { describe, expect, it } from 'vitest';

import { type Corpus, dependencyCycles, findBriefs, idKey, idPrefixes, isReady, pendingDependencies, resolveDependency, waitingOnDeferred } from '../src/corpus.js';
import { collisionFindings, collisions, reported } from '../src/collisions.js';
import { config, corpusOf, goodBrief } from './helpers.js';
import { fastestInTurn, instrumented } from './timing.js';

// Every corpus is built inside its test: one built while the file loads is
// code Stryker measures against the whole suite (ADR-0009).

const archived = (front: Record<string, string> = {}): string => goodBrief({ status: 'archived', ...front });

describe('finding briefs', () => {
  const named = (): Corpus =>
    corpusOf({
      'briefs/034_a.md': goodBrief(),
      'briefs/archive/012_b.md': archived(),
      'briefs/B-7_c.md': goodBrief(),
    });

  it('by id, numerically for numbers, by file name and by path', () => {
    const corpus = named();
    expect(idKey('034')).toBe('34');
    expect(idKey('B-7')).toBe('B-7');
    expect(findBriefs(corpus, '34').map((b) => b.file)).toEqual(['briefs/034_a.md']);
    expect(findBriefs(corpus, ' 012 ').map((b) => b.file)).toEqual(['briefs/archive/012_b.md']);
    expect(findBriefs(corpus, 'B-7').map((b) => b.file)).toEqual(['briefs/B-7_c.md']);
    expect(findBriefs(corpus, '034_a.md').map((b) => b.file)).toEqual(['briefs/034_a.md']);
    expect(findBriefs(corpus, './briefs\\archive\\012_b.md').map((b) => b.file)).toEqual(['briefs/archive/012_b.md']);
    expect(findBriefs(corpus, 'nothing')).toEqual([]);
  });

  it('compares numbers by every digit, however many', () => {
    // Read as a Number, both are 2^53.
    expect(idKey('9007199254740993')).not.toBe(idKey('9007199254740992'));
    expect(idKey('9007199254740993')).toBe('9007199254740993');
    expect(idKey('007')).toBe(idKey('7'));
    expect(idKey('0000')).toBe('0');
    expect(idKey('0')).toBe('0');
    // Zeros inside a number or at its end count.
    expect(idKey('00100')).toBe('100');
    // Read as a Number, this is Infinity, as every longer number is.
    const long = `1${'0'.repeat(99_999)}`;
    expect(idKey(`000${long}`)).toBe(long);
    expect(idKey(long)).not.toBe(idKey(`2${'0'.repeat(99_999)}`));
  });

  it('finds none for a path that leaves the repository', () => {
    expect(findBriefs(named(), '../briefs/034_a.md')).toEqual([]);
  });

  it('resolves a dependency to the live brief when an id is claimed twice', () => {
    const twice = corpusOf({ 'briefs/archive/005_old.md': archived(), 'briefs/005_new.md': goodBrief() });
    expect(resolveDependency(twice, '5')?.file).toBe('briefs/005_new.md');
    expect(resolveDependency(twice, '6')).toBeUndefined();
  });
});

describe('ids that are one another cut where a branch\'s id can end', () => {
  type Held = { readonly id: string | null; readonly name: string };
  const held = (...ids: (string | null)[]): Held[] => ids.map((id, i) => ({ id, name: `h${i}` }));
  /** Each holder's partners as `other` or `other (cut)`, by name, in the order found. */
  const pairs = (holders: readonly Held[]): Record<string, string[]> =>
    Object.fromEntries([...idPrefixes(holders)].map(([holder, found]) => [holder.name, found.map(({ other, otherIsCut }) => `${other.name}${otherIsCut ? ' (cut)' : ''}`)]));

  it('pairs an id with the ids it is cut to before each hyphen, both ways', () => {
    expect(pairs(held('rotate', 'rotate-tokens'))).toEqual({ h0: ['h1'], h1: ['h0 (cut)'] });
    // Every hyphen cuts: a-b-c is a and a-b cut.
    expect(pairs(held('a-b-c', 'a', 'a-b'))).toEqual({ h1: ['h0', 'h2'], h0: ['h1 (cut)', 'h2 (cut)'], h2: ['h0', 'h1 (cut)'] });
    // Two holders of one id are each paired; that they share it is duplicate-id's.
    expect(pairs(held('x-y', 'x', 'x'))).toEqual({ h1: ['h0'], h0: ['h1 (cut)', 'h2 (cut)'], h2: ['h0'] });
    // A hyphen that ends an id cuts it too, as a branch's run is cut before one.
    expect(pairs(held('a-', 'a'))).toEqual({ h1: ['h0'], h0: ['h1 (cut)'] });
    // Two hyphens together cut before each.
    expect(pairs(held('a--b', 'a-', 'a'))).toEqual({ h2: ['h0', 'h1'], h0: ['h2 (cut)', 'h1 (cut)'], h1: ['h0', 'h2 (cut)'] });
  });

  it('pairs an id with the run of letters, digits and hyphens a branch is read by, cut where it ends, whatever ends it', () => {
    /** Each holder's partners with the character the longer id is cut before. */
    const before = (holders: readonly Held[]): Record<string, string[]> =>
      Object.fromEntries([...idPrefixes(holders)].map(([holder, found]) => [holder.name, found.map((each) => `${each.other.name} ${each.before}`)]));
    // The repro: a branch named for rotate.v2 is read as rotate.
    expect(before(held('rotate', 'rotate.v2'))).toEqual({ h0: ['h1 .'], h1: ['h0 .'] });
    for (const separator of ['_', '.', '/', '+', ' ', '"', '\u00e9', '\u{1F600}']) {
      expect(before(held('rotate', `rotate${separator}x`)), separator).toEqual({ h0: [`h1 ${separator}`], h1: [`h0 ${separator}`] });
    }
    // Every hyphen of the run cuts, and its end: a-b.c is a and a-b cut.
    expect(before(held('a-b.c', 'a', 'a-b'))).toEqual({ h1: ['h0 -', 'h2 -'], h0: ['h1 -', 'h2 .'], h2: ['h0 .', 'h1 -'] });
    // A run that ends in a hyphen is offered with it.
    expect(before(held('a-.c', 'a-', 'a'))).toEqual({ h2: ['h0 -', 'h1 -'], h0: ['h2 -', 'h1 .'], h1: ['h0 .', 'h2 -'] });
    // A number the run is compared by value, as before a hyphen.
    expect(before(held('12', '012.x'))).toEqual({ h0: ['h1 .'], h1: ['h0 .'] });
    expect(before(held('012', '012_x', '12'))).toEqual({ h0: ['h1 _'], h1: ['h0 _', 'h2 _'], h2: ['h1 _'] });
  });

  it('pairs exactly the ids spec-harness reads from a branch named for another, over every pair of short ids and random sets', () => {
    // spec-harness's reading of a branch's id (branch.ts, idsAt, 0.29.0) and
    // its key (idKey), written as it writes them: the run, cut before each of
    // its hyphens, and whole.
    const harnessIds = (rest: string): string[] => {
      const run = /^[A-Za-z0-9][A-Za-z0-9-]*/.exec(rest)?.[0];
      if (run === undefined) return [];
      return [...[...run.matchAll(/-/g)].map((hyphen) => run.slice(0, hyphen.index)), run];
    };
    const harnessKey = (id: string): string => (/^\d+$/.test(id) ? id.replace(/^0+/, '') || '0' : id);
    // Each pair as cut, whole and the character the whole is cut before, by
    // brute force: every other holder whose id a branch named for the whole
    // carries, other than the whole itself, which duplicate-id answers for.
    const expected = (holders: readonly Held[]): string[] =>
      holders
        .flatMap((whole) =>
          whole.id === null
            ? []
            : harnessIds(whole.id)
                .filter((read) => read !== whole.id)
                .flatMap((read) =>
                  holders
                    .filter((cut) => cut !== whole && cut.id !== null && harnessKey(cut.id) === harnessKey(read))
                    .map((cut) => `${cut.name} ${whole.name} ${String.fromCodePoint(whole.id!.codePointAt(read.length)!)}`),
                ),
        )
        .sort();
    const actual = (holders: readonly Held[]): string[] => {
      const found = idPrefixes(holders);
      const cuts = [...found].flatMap(([holder, each]) => each.filter((p) => p.otherIsCut).map((p) => `${p.other.name} ${holder.name} ${p.before}`));
      // Each pair is listed on the cut too, with the same character.
      const wholes = [...found].flatMap(([holder, each]) => each.filter((p) => !p.otherIsCut).map((p) => `${holder.name} ${p.other.name} ${p.before}`));
      expect(wholes.sort()).toEqual([...cuts].sort());
      return cuts.sort();
    };
    const short: string[] = [''];
    const alphabet = ['a', '0', '-', '.', '_'];
    for (let length = 0; length < 3; length += 1) for (const id of short.filter((each) => each.length === length)) for (const c of alphabet) short.push(`${id}${c}`);
    let compared = 0;
    for (const x of short.slice(1)) {
      for (const y of short.slice(1)) {
        const holders = held(x, y);
        expect(actual(holders), `${x} ${y}`).toEqual(expected(holders));
        compared += 1;
      }
    }
    expect(compared).toBe(155 * 155);
    // In 32 bits, so no product loses its low bits to a double's precision;
    // the high bits, since an LCG's low ones repeat with a short period.
    let seed = 20261222;
    const random = (n: number): number => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return (seed >>> 16) % n;
    };
    const wide = ['a', 'A', '0', '-', '.', '_', '+'];
    let paired = 0;
    for (let n = 0; n < 2000; n += 1) {
      const ids = Array.from({ length: 3 + random(3) }, () => Array.from({ length: 1 + random(4) }, () => wide[random(wide.length)]!).join(''));
      const holders = held(...ids);
      const want = expected(holders);
      expect(actual(holders), ids.join(' ')).toEqual(want);
      paired += want.length;
    }
    // The sets hold pairs to find, not only sets with none.
    expect(paired).toBeGreaterThan(200);
  });

  it('pairs no id cut anywhere but where a branch\'s id can end, or with a character changed, and no holder with no id', () => {
    for (const ids of [
      ['rotate', 'rotatetokens'],
      ['rotate-tokens', 'rotate-tokens2'],
      ['tokens', 'rotate-tokens'],
      ['Rotate', 'rotate-tokens'],
      ['rotate', 'Rotate-tokens'],
      ['otate', 'rotate-tokens'],
      ['a-b', 'a-c'],
      ['a', '-a'],
      // spec-harness reads no id where a name opens with no letter or digit.
      ['a', '_a'],
      // The run a branch is read by ends at the first character outside it, so
      // nothing past that is cut again: rotate.v2-x is read as rotate alone.
      ['rotate.v2', 'rotate.v2-x'],
      ['rotate_a', 'rotate_b'],
      ['rotate', 'rotatex.v2'],
      ['Rotate', 'rotate.v2'],
      ['12', 'x.012'],
      [null, 'a-b'],
      ['a-b', null],
      ['a-b', 'a-b'],
      ['12', 'x-12-y'],
      // A number later in an id is text, and is not compared by value.
      ['012', 'x-12-y'],
      ['12', 'x-012-y'],
      ['12', '1-2'],
      ['2', '12-x'],
    ]) {
      expect(pairs(held(...ids)), ids.join(' ')).toEqual({});
    }
  });

  it('compares a number before the first hyphen by value, as a branch names a brief, and once where both spell it alike', () => {
    expect(pairs(held('012', '12-x'))).toEqual({ h1: ['h0 (cut)'], h0: ['h1'] });
    expect(pairs(held('12', '012-x'))).toEqual({ h1: ['h0 (cut)'], h0: ['h1'] });
    expect(pairs(held('012', '012-x'))).toEqual({ h0: ['h1'], h1: ['h0 (cut)'] });
    expect(pairs(held('012', '12', '012-x'))).toEqual({ h0: ['h2'], h2: ['h0 (cut)', 'h1 (cut)'], h1: ['h2'] });
    // Past the first hyphen ids are text: 012-x is not 12-x cut.
    expect(pairs(held('12-x', '012-x-y'))).toEqual({});
    expect(pairs(held('1-2', '1-02-x'))).toEqual({});
  });

  it('reads each id a bounded number of times, however many hyphens it holds', async () => {
    // Every cut of one id is another's whole: taking the cuts out of each id
    // would read an id once for each of its hyphens, the square of its length in all.
    const ids = (n: number): Held[] => held('a-'.repeat(n).slice(0, -1), `${'a-'.repeat(n)}b`);
    expect(pairs(ids(3))).toEqual({ h0: ['h1'], h1: ['h0 (cut)'] });
    if (instrumented()) return;
    const [small, large] = [ids(20_000), ids(80_000)];
    // Four times the hyphens take four times as long, linear; twice that is
    // allowed, and 50 ms for noise.
    const [fourSmall, oneLarge] = (await fastestInTurn(
      3,
      () => {
        for (let n = 0; n < 4; n += 1) idPrefixes(small);
      },
      () => idPrefixes(large),
    )) as [number, number];
    expect(oneLarge).toBeLessThan(2 * fourSmall + 50);
  });
});

describe('readiness', () => {
  const queue = (): { corpus: Corpus; get: (id: string) => Corpus['briefs'][number] } => {
    const corpus = corpusOf({
      'briefs/001_a.md': goodBrief({ dependsOn: '[002, 003]' }),
      'briefs/archive/002_b.md': archived(),
      'briefs/003_c.md': goodBrief(),
      'briefs/004_d.md': goodBrief({ dependsOn: '[002]' }),
      'briefs/005_e.md': goodBrief({ status: 'draft' }),
      'briefs/006_f.md': goodBrief({ dependsOn: '[999]' }),
    });
    return { corpus, get: (id) => findBriefs(corpus, id)[0]! };
  };

  it('waits on live dependencies and not on archived ones', () => {
    const { corpus, get } = queue();
    expect(pendingDependencies(corpus, get('001'))).toEqual(['003']);
    expect(pendingDependencies(corpus, get('004'))).toEqual([]);
    expect(pendingDependencies(corpus, get('006'))).toEqual([]);
  });

  it('is ready when every dependency is archived, never for a draft, an archived brief or an unknown dependency', () => {
    const { corpus, get } = queue();
    expect(isReady(corpus, get('001'))).toBe(false);
    expect(isReady(corpus, get('003'))).toBe(true);
    expect(isReady(corpus, get('004'))).toBe(true);
    expect(isReady(corpus, get('005'))).toBe(false);
    expect(isReady(corpus, get('002'))).toBe(false);
    expect(isReady(corpus, get('006'))).toBe(false);
  });
});

describe('waiting on deferred work', () => {
  it('holds a brief that depends on a deferred one and every brief behind it, by id, whichever is found first', () => {
    const corpus = corpusOf({
      'briefs/001_a.md': goodBrief({ dependsOn: '[002]' }),
      'briefs/002_b.md': goodBrief({ dependsOn: '[003]' }),
      'briefs/003_c.md': goodBrief({ status: 'deferred', trigger: 'when the second tenant signs' }),
      'briefs/004_d.md': goodBrief(),
    });
    expect(waitingOnDeferred(corpus).map((w) => [w.brief.id, w.waitsOn.id])).toEqual([
      ['001', '002'],
      ['002', '003'],
    ]);
  });

  it('lists a deferred brief as deferred, and never as waiting, whatever it depends on', () => {
    const corpus = corpusOf({
      'briefs/001_a.md': goodBrief({ status: 'deferred', trigger: 'when the second tenant signs' }),
      'briefs/002_b.md': goodBrief({ status: 'deferred', trigger: 'when the third signs', dependsOn: '[001, 003]' }),
      'briefs/003_c.md': goodBrief({ dependsOn: '[001]' }),
    });
    expect(waitingOnDeferred(corpus).map((w) => [w.brief.id, w.waitsOn.id])).toEqual([['003', '001']]);
    const report = collisions(corpus);
    expect(report.deferred.map((b) => b.id)).toEqual(['001', '002']);
    expect(report.waiting.map((w) => w.brief.id)).toEqual(['003']);
  });
});

describe('cycles', () => {
  it('finds each strongly connected component once, as a shortest path from its first brief', () => {
    const corpus = corpusOf({
      'briefs/001_a.md': goodBrief({ dependsOn: '[002]' }),
      'briefs/002_b.md': goodBrief({ dependsOn: '[001, 003]' }),
      'briefs/003_c.md': goodBrief({ dependsOn: '[001]' }),
      'briefs/004_d.md': goodBrief({ dependsOn: '[005]' }),
      'briefs/005_e.md': goodBrief({ dependsOn: '[004]' }),
      'briefs/006_f.md': goodBrief({ dependsOn: '[006]' }),
    });
    expect(dependencyCycles(corpus).map((c) => c.map((b) => b.id))).toEqual([
      ['001', '002', '001'],
      ['004', '005', '004'],
    ]);
  });

  it('starts from the first brief by path whatever order the search visits them in', () => {
    const corpus = corpusOf({
      'briefs/009_z.md': goodBrief({ dependsOn: '[003]' }),
      'briefs/003_a.md': goodBrief({ dependsOn: '[007]' }),
      'briefs/007_m.md': goodBrief({ dependsOn: '[009]' }),
    });
    expect(dependencyCycles(corpus).map((c) => c.map((b) => b.id))).toEqual([['003', '007', '009', '003']]);
  });

  it('starts from the first brief by path where the search comes into the cycle at another', () => {
    // 001 is searched first and depends on 005, so the cycle of 004 and 005
    // is met at 005. The brief a search came in by is where a component
    // read backwards starts, which for every other cycle here is its first
    // by path too.
    const corpus = corpusOf({
      'briefs/001_a.md': goodBrief({ dependsOn: '[005]' }),
      'briefs/004_d.md': goodBrief({ dependsOn: '[005]' }),
      'briefs/005_e.md': goodBrief({ dependsOn: '[004]' }),
    });
    expect(dependencyCycles(corpus).map((c) => c.map((b) => b.id))).toEqual([['004', '005', '004']]);
  });

  it('follows the dependencies that lead back, past an archived one and past live ones that lead nowhere', () => {
    const corpus = corpusOf({
      'briefs/001_a.md': goodBrief({ dependsOn: '[900, 004, 002]' }),
      'briefs/002_b.md': goodBrief({ dependsOn: '[004, 003]' }),
      'briefs/003_c.md': goodBrief({ dependsOn: '[900, 001]' }),
      'briefs/004_d.md': goodBrief({ dependsOn: '[005]' }),
      'briefs/005_e.md': goodBrief(),
      // Done, so no part of a cycle, though it names a brief in one.
      'briefs/archive/900_z.md': archived({ dependsOn: '[001]' }),
    });
    expect(dependencyCycles(corpus).map((c) => c.map((b) => b.id))).toEqual([['001', '002', '003', '001']]);
  });
});

describe('the collision matrix', () => {
  const waves = (): Corpus =>
    corpusOf({
      'briefs/001_a.md': goodBrief({ wave: '1', affectedFiles: '[src/auth/**]' }),
      'briefs/002_b.md': goodBrief({ wave: '1', affectedFiles: '["src/**/session.ts", src/api/users.ts]' }),
      'briefs/003_c.md': goodBrief({ wave: '1', affectedFiles: '[src/api/orders.ts]' }),
      'briefs/004_d.md': goodBrief({ wave: '1' }),
      'briefs/005_e.md': goodBrief({ wave: '2', affectedFiles: '[src/auth/**]' }),
      'briefs/006_f.md': goodBrief({ affectedFiles: '[src/auth/**]' }),
      'briefs/archive/007_g.md': archived({ wave: '1', affectedFiles: '[src/auth/**]' }),
    });

  it('compares live briefs wave by wave and names a file both scopes cover', () => {
    const report = collisions(waves());
    expect(report.waves.map((w) => [w.wave, w.briefs.map((b) => b.id)])).toEqual([
      [1, ['001', '002', '003', '004']],
      [2, ['005']],
    ]);
    const wave1 = report.waves[0]!;
    expect(wave1.collisions.map((c) => [c.a.id, c.b.id, c.overlaps])).toEqual([
      ['001', '002', [{ patterns: ['src/auth/**', 'src/**/session.ts'], witness: 'src/auth/session.ts', inTree: null }]],
    ]);
    expect(wave1.shared.map((s) => [s.a.id, s.b.id, s.directories])).toEqual([['002', '003', ['src/api']]]);
    expect(wave1.unscoped.map((b) => b.id)).toEqual(['004']);
    expect(report.waves[1]?.unscoped).toEqual([]);
    expect(report.unscheduled.map((b) => b.id)).toEqual(['006']);
  });

  it('fails a brief that may write what another brief of its wave protects, on the writer, either way round', () => {
    const corpus = corpusOf({
      'briefs/001_a.md': goodBrief({ wave: '1', affectedFiles: '[src/domain/refund.ts, src/api/**]' }),
      'briefs/002_b.md': goodBrief({ wave: '1', affectedFiles: '[lib/**]', protectedFiles: '[src/domain/**, src/api/schema.ts]' }),
      'briefs/003_c.md': goodBrief({ wave: '1', affectedFiles: '[docs/**]', protectedFiles: '[lib/x.ts]' }),
      // Another wave writes the same and is not asked.
      'briefs/004_d.md': goodBrief({ wave: '2', affectedFiles: '[src/domain/**]' }),
    });
    const report = collisions(corpus, { repoFiles: ['src/api/schema.ts', 'lib/x.ts'] });
    expect(report.waves[0]?.intrusions.map((i) => [i.writer.id, i.owner.id, i.overlaps, i.undecided])).toEqual([
      [
        '001',
        '002',
        [
          { patterns: ['src/domain/refund.ts', 'src/domain/**'], witness: 'src/domain/refund.ts', inTree: false },
          { patterns: ['src/api/**', 'src/api/schema.ts'], witness: 'src/api/schema.ts', inTree: true },
        ],
        [],
      ],
      ['002', '003', [{ patterns: ['lib/**', 'lib/x.ts'], witness: 'lib/x.ts', inTree: true }], []],
    ]);
    expect(report.waves[1]?.intrusions).toEqual([]);
    const found = collisionFindings(corpus, report).filter((f) => f.rule === 'writes-protected');
    expect(found.map((f) => [f.severity, f.file, f.line, f.brief, f.subject, f.message, f.hint])).toEqual([
      [
        'error',
        'briefs/001_a.md',
        4,
        '001',
        '002',
        'may write what 002 protects in wave 1: "src/domain/refund.ts" reaches "src/domain/**" at src/domain/refund.ts, an example not in the tree; "src/api/**" reaches "src/api/schema.ts" at src/api/schema.ts',
        'run them in different waves, make one depend on the other, or narrow affectedFiles to leave what 002 protects alone',
      ],
      [
        'error',
        'briefs/002_b.md',
        4,
        '002',
        '003',
        'may write what 003 protects in wave 1: "lib/**" reaches "lib/x.ts" at lib/x.ts',
        'run them in different waves, make one depend on the other, or narrow affectedFiles to leave what 003 protects alone',
      ],
    ]);
    // Off, it is not reported, and the report told leaves it out.
    const off = corpusOf(Object.fromEntries(corpus.briefs.map((b) => [b.file, b.source])), config({ rules: { 'writes-protected': 'off' } }));
    expect(collisionFindings(off, collisions(off)).filter((f) => f.rule === 'writes-protected')).toEqual([]);
    expect(reported(off, collisions(off)).waves[0]?.intrusions).toEqual([]);
  });

  it('does not warn of a file the writer itself protects, nor of a protection nothing it writes can reach', () => {
    const corpus = corpusOf({
      'briefs/001_a.md': goodBrief({ wave: '1', affectedFiles: '[src/**]', protectedFiles: '[src/db/**]' }),
      'briefs/002_b.md': goodBrief({ wave: '1', affectedFiles: '[lib/**]', protectedFiles: '[src/db/schema.ts, docs/**]' }),
    });
    expect(collisions(corpus).waves[0]?.intrusions).toEqual([]);
  });

  it('says a pair it could not decide is undecided, beside what it did decide', () => {
    const corpus = corpusOf({
      'briefs/001_a.md': goodBrief({ wave: '1', affectedFiles: '["src/*/a/**"]' }),
      'briefs/002_b.md': goodBrief({ wave: '1', affectedFiles: '[lib/**]', protectedFiles: '["src/x*/**"]' }),
    });
    const hurried = collisions(corpus, { budget: 1 });
    expect(hurried.waves[0]?.intrusions.map((i) => [i.overlaps, i.undecided])).toEqual([[[], [['src/*/a/**', 'src/x*/**']]]]);
    expect(collisionFindings(corpus, hurried).map((f) => f.message)).toEqual([
      'whether it writes what 002 protects in wave 1 is undecided: the search met its budget for "src/*/a/**" and "src/x*/**"',
    ]);
    // Given its budget, the search decides it: the two meet, at a path it built, with no tree to ask.
    expect(collisions(corpus).waves[0]?.intrusions.map((i) => [i.overlaps.map((o) => o.inTree), i.undecided])).toEqual([[[null], []]]);
    // A pair decided and one not, told in one finding.
    const wave = hurried.waves[0]!;
    const both = { ...wave, intrusions: [{ ...wave.intrusions[0]!, overlaps: [{ patterns: ['src/b.ts', 'src/b.ts'] as const, witness: 'src/b.ts', inTree: null }] }] };
    expect(collisionFindings(corpus, { ...hurried, waves: [both] }).map((f) => f.message)).toEqual([
      'may write what 002 protects in wave 1: "src/b.ts" reaches "src/b.ts" at src/b.ts, and is undecided for "src/*/a/**" and "src/x*/**"',
    ]);
  });

  it('skips patterns that do not parse', () => {
    const bad = corpusOf({
      'briefs/001_a.md': goodBrief({ wave: '1', affectedFiles: '["/abs", src/**]' }),
      'briefs/002_b.md': goodBrief({ wave: '1', affectedFiles: '[src/x]' }),
    });
    expect(collisions(bad).waves[0]?.collisions.flatMap((c) => c.overlaps.map((o) => o.patterns))).toEqual([['src/**', 'src/x']]);
  });

  it('compares across waves when asked', () => {
    const report = collisions(waves(), { all: true });
    expect(report.waves).toHaveLength(1);
    expect(report.waves[0]?.wave).toBeNull();
    expect(report.unscheduled).toEqual([]);
    const pairs = report.waves[0]!.collisions.map((c) => `${c.a.id}-${c.b.id}`);
    expect(pairs).toEqual(['001-002', '001-005', '001-006', '002-005', '002-006', '005-006']);
  });

  it('compares two briefs of many patterns in time that grows with the pairs, not with the protections as well', async () => {
    // Each pattern its own directory, and a protection for every fourth: no
    // pair meets. Every pair was searched with every protection in it, so
    // twice the patterns took over eight times as long; two briefs of 200
    // took 17 seconds, and of 400 more than two minutes.
    const wave = (count: number): Corpus =>
      corpusOf(
        Object.fromEntries(
          [1, 2].map((b) => {
            const affected = Array.from({ length: count }, (_, i) => `src/b${b}/m${i}/**`).join(', ');
            const kept = Array.from({ length: count / 4 }, (_, i) => `src/b${b}/m${i}/keep.ts`).join(', ');
            return [`briefs/00${b}_x.md`, goodBrief({ wave: '1', affectedFiles: `[${affected}]`, protectedFiles: `[${kept}]` })];
          }),
        ),
      );
    const [small, large] = [wave(100), wave(200)];
    expect(collisionFindings(large, collisions(large))).toEqual([]);
    // Names under "**/" fix no directory, and their last names tell them apart.
    const named = corpusOf({
      'briefs/001_x.md': goodBrief({ wave: '1', affectedFiles: `[${Array.from({ length: 60 }, (_, i) => `"**/a${i}.ts"`).join(', ')}]` }),
      'briefs/002_x.md': goodBrief({ wave: '1', affectedFiles: `[${Array.from({ length: 60 }, (_, i) => `"**/*.b${i}"`).join(', ')}]` }),
    });
    expect(collisionFindings(named, collisions(named))).toEqual([]);
    if (instrumented()) return;
    // Doubled, the pairs are four times as many. Five times is allowed, and 100 ms for noise.
    const [one, other] = (await fastestInTurn(3, () => collisions(small), () => collisions(large))) as [number, number];
    expect(other).toBeLessThan(5 * one + 100);
  });

  it('tells a brief whose patterns cannot be read why it is unscoped, and does not tell it it declares none', () => {
    const corpus = corpusOf({
      'briefs/001_a.md': goodBrief({ wave: '1', affectedFiles: '[src/a.ts]' }),
      'briefs/002_b.md': goodBrief({ wave: '1', affectedFiles: '[src/../src/loans.js, "!src/loans.js"]' }),
    });
    const found = collisionFindings(corpus, collisions(corpus));
    expect(found.map((f) => [f.rule, f.line, f.message, f.hint])).toEqual([
      [
        'unscoped',
        4,
        'has no pattern in affectedFiles that can be read, "src/../src/loans.js" and "!src/loans.js", so it cannot be checked against the 1 other brief(s) in wave 1',
        'fix the patterns as spec-brief lint says under "glob"',
      ],
    ]);
  });

  it('reports collisions as errors, unscoped briefs as notes, and shared directories only when switched on', () => {
    const corpus = waves();
    const found = collisionFindings(corpus, collisions(corpus));
    expect(found.map((f) => [f.rule, f.severity, f.file, f.line])).toEqual([
      ['collision', 'error', 'briefs/002_b.md', 4],
      ['unscoped', 'note', 'briefs/004_d.md', 1],
    ]);
    expect(found[0]?.message).toBe('"src/**/session.ts" overlaps 001\'s "src/auth/**" in wave 1; both cover src/auth/session.ts');
    expect(found[1]?.message).toBe('declares no affectedFiles, so it cannot be checked against the 3 other brief(s) in wave 1');

    const loud = corpusOf(
      Object.fromEntries(corpus.briefs.map((b) => [b.file, b.source])),
      config({ rules: { 'shared-directory': 'warning', unscoped: 'off', collision: 'warning' } }),
    );
    const again = collisionFindings(loud, collisions(loud));
    expect(again.map((f) => [f.rule, f.severity])).toEqual([
      ['collision', 'warning'],
      ['shared-directory', 'warning'],
    ]);
    expect(again[1]?.message).toBe('writes into src/api/, as 002 does in wave 1');
    const everything = collisionFindings(loud, collisions(loud, { all: true }));
    expect(everything[0]?.message).toContain('among the live briefs');
  });
});
