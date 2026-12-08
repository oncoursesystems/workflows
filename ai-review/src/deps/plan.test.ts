import { describe, expect, it } from 'vitest';
import { decide, type Candidate } from './plan.ts';
import { upgradesKey } from './state.ts';

const upgrades = [{ depName: 'Dapper', datasource: 'nuget', updateType: 'patch', from: '1', to: '2', packageFile: 'a.props' }];

const candidate = (overrides: Partial<Candidate> = {}): Candidate => ({
    renovate: { branchName: 'renovate/dapper', upgrades },
    ci: { state: 'passed', failed: [] },
    headAgeMinutes: 30,
    previous: undefined,
    forced: false,
    ...overrides,
});

describe('decide', () => {
    it('reviews a new pull request once its CI settles', () => {
        expect(decide(candidate())).toEqual({ kind: 'review', reason: 'first review', key: { upgradesKey: upgradesKey(upgrades), ciFailed: false } });
        expect(decide(candidate({ ci: { state: 'running', failed: [] } }))).toEqual({ kind: 'skip', reason: 'waiting for CI to finish' });
        expect(decide(candidate({ ci: { state: 'none', failed: [] }, headAgeMinutes: 2 }))).toEqual({ kind: 'skip', reason: 'waiting for CI to start' });
    });

    it('skips a pull request the Renovate report does not list', () => {
        expect(decide(candidate({ renovate: undefined, forced: true }))).toEqual({ kind: 'skip', reason: 'not in the latest Renovate report' });
    });

    it('skips a pull request it already reviewed unless forced', () => {
        const previous = { upgradesKey: upgradesKey(upgrades), ciFailed: false, outcome: 'reviewed' as const, sha: 'abc' };
        expect(decide(candidate({ previous }))).toEqual({ kind: 'skip', reason: 'already reviewed' });
        expect(decide(candidate({ previous, forced: true, ci: { state: 'running', failed: [] } }))).toMatchObject({ kind: 'review', reason: 'requested by hand' });
    });
});
