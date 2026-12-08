import { describe, expect, it } from 'vitest';
import { readState, renderState, reviewReason, upgradesKey, type ReviewState } from './state.ts';

const upgrade = (to: string) => ({ depName: 'Dapper', datasource: 'nuget', updateType: 'patch', from: '2.1.66', to, packageFile: 'a.props' });

describe('upgradesKey', () => {
    it('changes with the versions and not with the order', () => {
        const other = { ...upgrade('1.0.0'), depName: 'Moq' };
        expect(upgradesKey([upgrade('2.1.100'), other])).toBe(upgradesKey([other, upgrade('2.1.100')]));
        expect(upgradesKey([upgrade('2.1.100')])).not.toBe(upgradesKey([upgrade('2.1.101')]));
    });
});

describe('reviewReason', () => {
    const previous: ReviewState = { upgradesKey: 'k1', ciFailed: false, outcome: 'reviewed', sha: 'abc' };

    it('reviews again only for new versions, a failed review, or CI that started failing', () => {
        expect(reviewReason(undefined, { upgradesKey: 'k1', ciFailed: false })).toBe('first review');
        expect(reviewReason(previous, { upgradesKey: 'k2', ciFailed: false })).toBe('the versions changed');
        expect(reviewReason({ ...previous, outcome: 'failed' }, { upgradesKey: 'k1', ciFailed: false })).toBe('the last review failed');
        expect(reviewReason(previous, { upgradesKey: 'k1', ciFailed: true })).toBe('CI started failing');
        expect(reviewReason(previous, { upgradesKey: 'k1', ciFailed: false })).toBeUndefined();
        expect(reviewReason({ ...previous, ciFailed: true }, { upgradesKey: 'k1', ciFailed: false })).toBeUndefined();
    });
});

describe('state marker', () => {
    it('reads back what it renders and ignores a broken marker', () => {
        const state: ReviewState = { upgradesKey: 'k1', ciFailed: true, outcome: 'reviewed', sha: 'abc' };
        expect(readState(`text\n${renderState(state)}`)).toEqual(state);
        expect(readState('<!-- renovate-review:state {"upgradesKey":1} -->')).toBeUndefined();
        expect(readState(undefined)).toBeUndefined();
    });
});
