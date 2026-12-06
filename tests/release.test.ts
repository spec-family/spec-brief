import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { changelogSection, releaseOf } from '../scripts/release.js';
import { tempDir } from './helpers.js';
import { stepsOf, under, written } from './workflows.js';

const CHANGELOG = [
  '# Changelog',
  '',
  '## Unreleased',
  '',
  '- Something not yet released.',
  '',
  '## [0.2.0] - 2026-10-01',
  '',
  '- A feature.',
  '',
  '### Fixed',
  '',
  '- A defect.',
  '',
  '## 0.2.0-rc.1',
  '',
  '- The candidate.',
  '',
  '## 0.1.1',
  '',
  '## 0.1.0',
  '',
  'The first release.',
  '',
].join('\n');

describe('the release check', () => {
  it('accepts the tag that names the version, with the notes and the default dist-tag', () => {
    expect(releaseOf('v0.1.0', '0.1.0', CHANGELOG)).toEqual({ version: '0.1.0', distTag: 'latest', notes: 'The first release.' });
  });

  it('publishes a prerelease under next, never as the default install', () => {
    expect(releaseOf('v0.2.0-rc.1', '0.2.0-rc.1', CHANGELOG)).toEqual({
      version: '0.2.0-rc.1',
      distTag: 'next',
      notes: '- The candidate.',
    });
  });

  it('refuses a tag that does not name the version, and says how to fix it', () => {
    expect(releaseOf('v0.1.1', '0.1.0', CHANGELOG)).toBe(
      "the tag v0.1.1 does not name the package's version 0.1.0: tag v0.1.0, or change the version",
    );
    expect(releaseOf('0.1.0', '0.1.0', CHANGELOG)).toContain('does not name');
  });

  it('refuses a version the changelog does not describe, or describes with nothing', () => {
    const missing = 'CHANGELOG.md has no "## 0.3.0" section with text in it; describe the release before tagging it';
    expect(releaseOf('v0.3.0', '0.3.0', CHANGELOG)).toBe(missing);
    expect(releaseOf('v0.1.1', '0.1.1', CHANGELOG)).toContain('no "## 0.1.1" section');
  });
});

describe('a changelog section', () => {
  it('runs to the next heading of its level, keeping the headings below it', () => {
    expect(changelogSection(CHANGELOG, '0.2.0')).toBe('- A feature.\n\n### Fixed\n\n- A defect.');
  });

  it('matches the version exactly, not a prerelease of it or a longer version', () => {
    expect(changelogSection('## 0.1.0-rc.1\n\nx\n', '0.1.0')).toBeNull();
    expect(changelogSection('## 0.1.00\n\nx\n', '0.1.0')).toBeNull();
    expect(changelogSection('### 0.1.0\n\nx\n', '0.1.0')).toBeNull();
    expect(changelogSection('## Unreleased\n\nx\n', 'Unreleased')).toBe('x');
  });

  it('reads CRLF, and stops at a top-level heading too', () => {
    expect(changelogSection('## 1.0.0\r\n\r\n- a\r\n# Appendix\r\ny\r\n', '1.0.0')).toBe('- a');
  });
});

describe("the release's CI", () => {
  const release = under(written(readFileSync('.github/workflows/release.yml', 'utf8')), 'jobs');
  const ci = written(readFileSync('.github/workflows/ci.yml', 'utf8'));

  it("is main's run of the commit it publishes, read and not run again (ADR-0010, amended 2026-12-06)", () => {
    const job = under(release, 'ci');
    expect(job.filter((line) => line.startsWith('uses:'))).toEqual([]);
    expect(under(job, 'permissions')).toEqual(['actions: read']);
    const [step] = stepsOf(job);
    expect(step?.some((line) => line.includes('actions/workflows/ci.yml/runs?head_sha=$GITHUB_SHA'))).toBe(true);
    // Main's push run of the commit, and no other: not a run by hand, not the newest.
    expect(step?.some((line) => line.includes(`select(.event == "push" and .head_branch == "main")`))).toBe(true);
    expect(step?.join(' ')).not.toContain('workflow_dispatch');
    expect(under(release, 'pack')[0]).toBe('needs: [ci, sweep]');
  });

  // The step is run where the workflow runs it, on Linux and in its bash,
  // with jq; elsewhere bash is another bash, or there is none.
  it.runIf(process.platform === 'linux')('waits ten minutes for a run that is not there yet, and fails at once on one that ended otherwise', () => {
    const step = stepsOf(under(release, 'ci'))[0] ?? [];
    const script = step
      .slice(step.indexOf('run: |') + 1)
      .map((line) => line.slice(2))
      .join('\n');
    expect(script).toContain('gh api ');
    const run = (status: string, conclusion: string | null): string => JSON.stringify({ event: 'push', head_branch: 'main', status, conclusion, html_url: `u-${conclusion ?? status}` });
    /** The step, with gh answering each call with the next of `answers` (the last again past the end), and sleep saying how long. */
    const outcome = (answers: string[]): { status: number | null; slept: number[]; said: string } => {
      const dir = tempDir('release-wait');
      try {
        answers.forEach((answer, i) => writeFileSync(join(dir, String(i)), answer));
        const driver = [
          `gh() { n=$(cat "$DIR/n" 2>/dev/null || echo 0); echo $((n + 1)) > "$DIR/n"; if [ "$n" -ge ${answers.length} ]; then n=${answers.length - 1}; fi; cat "$DIR/$n"; }`,
          'sleep() { echo "slept $1"; }',
          'export GITHUB_STEP_SUMMARY="$DIR/summary" GITHUB_SHA=abc GITHUB_REPOSITORY=o/r',
          'set -e',
          script,
        ].join('\n');
        const bash = spawnSync('bash', ['-c', driver], { encoding: 'utf8', env: { PATH: process.env.PATH ?? '', DIR: dir } });
        const slept = (bash.stdout ?? '').split('\n').flatMap((line) => (/^slept (\d+)$/.exec(line) === null ? [] : [Number(line.slice(6))]));
        return { status: bash.status, slept, said: bash.stdout ?? '' };
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };
    // Not listed yet, then running, then passed.
    const late = outcome(['[]', '[]', `[${run('in_progress', null)}]`, `[${run('completed', 'success')}]`]);
    expect([late.status, late.slept]).toEqual([0, [30, 30, 60]]);
    // Never there: twenty waits of thirty seconds, then the failure that says so.
    const never = outcome(['[]']);
    expect(never.status).toBe(1);
    expect(never.slept).toEqual(Array.from({ length: 20 }, () => 30));
    expect(never.said).toContain('there is no push run of it on main, ten minutes on');
    // Cancelled or failed: at once, and the run named.
    for (const ended of ['cancelled', 'failure']) {
      const at = outcome([`[${run('completed', ended)}]`]);
      expect([at.status, at.slept], ended).toEqual([1, []]);
      expect(at.said, ended).toContain(`push ${ended} u-${ended}`);
    }
  });

  it('has a run of every commit on main to read: no push there ends the run of the one before, and nothing calls CI', () => {
    expect(under(ci, 'on')).toEqual(['push:', '  branches: [main]', 'pull_request:', 'workflow_dispatch:']);
    expect(under(ci, 'concurrency')).toEqual(['group: ci-${{ github.event.pull_request.number || github.sha }}', "cancel-in-progress: ${{ github.event_name == 'pull_request' }}"]);
  });
});
