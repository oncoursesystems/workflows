import { describe, expect, it } from 'vitest';
import { checksOf, ciSettled, summarize, type CheckRun, type CommitStatus } from './ci.ts';

const run = (id: number, name: string, status: string, conclusion: string | null, slug = 'github-actions'): CheckRun => ({
    id,
    name,
    status,
    conclusion,
    html_url: `https://ci/${id}`,
    app: { slug },
});

const status = (id: number, context: string, state: string): CommitStatus => ({ id, context, state, target_url: null });

describe('checksOf', () => {
    it('keeps the latest run of each check and ignores the review checks and the Renovate timing statuses', () => {
        const checks = checksOf(
            [run(1, 'build', 'completed', 'failure'), run(2, 'build', 'completed', 'success'), run(3, 'renovate-review', 'completed', 'neutral')],
            [status(1, 'renovate/stability-days', 'pending'), status(2, 'sonar', 'success'), status(3, 'renovate/artifacts', 'failure')],
        );
        expect(checks).toEqual([
            { name: 'build', state: 'passed', url: 'https://ci/2', jobId: 2 },
            { name: 'sonar', state: 'passed', url: '' },
            { name: 'renovate/artifacts', state: 'failed', url: '' },
        ]);
    });

    it('names a job id only for GitHub Actions runs', () => {
        expect(checksOf([run(4, 'lint', 'completed', 'failure', 'other-app')], [])[0]).not.toHaveProperty('jobId');
    });
});

describe('summarize', () => {
    it('reports a failure before anything still running', () => {
        const ci = summarize([
            { name: 'a', state: 'failed', url: '' },
            { name: 'b', state: 'pending', url: '' },
        ]);
        expect(ci.state).toBe('failed');
        expect(ci.failed.map((check) => check.name)).toEqual(['a']);
    });

    it('tells no checks, running checks and passed checks apart', () => {
        expect(summarize([]).state).toBe('none');
        expect(summarize([{ name: 'a', state: 'pending', url: '' }]).state).toBe('running');
        expect(summarize([{ name: 'a', state: 'passed', url: '' }, { name: 'b', state: 'neutral', url: '' }]).state).toBe('passed');
    });
});

describe('ciSettled', () => {
    it('waits for running CI up to an hour and for missing CI up to ten minutes', () => {
        expect(ciSettled('running', 59)).toBe(false);
        expect(ciSettled('running', 60)).toBe(true);
        expect(ciSettled('none', 5)).toBe(false);
        expect(ciSettled('none', 10)).toBe(true);
        expect(ciSettled('failed', 0)).toBe(true);
    });
});
