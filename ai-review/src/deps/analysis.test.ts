import { describe, expect, it } from 'vitest';
import { finalVerdict, type Analysis, type ReviewedImpact } from './analysis.ts';

const impact = { file: 'src/A.cs', line: 3, problem: 'Foo was removed', change: '```cs\nBar();\n```' };
const analysis = (overrides: Partial<Analysis> = {}): Analysis => ({
    verdict: 'needs-changes',
    summary: 'Foo is gone.',
    notableChanges: [],
    impacts: [impact],
    ciFailure: null,
    ...overrides,
});
const reviewed = (confirmed: boolean): ReviewedImpact => ({ ...impact, votes: [], confirmed });

describe('finalVerdict', () => {
    it('keeps needs-changes when a place to change holds up', () => {
        expect(finalVerdict(analysis(), [reviewed(true)])).toEqual({ verdict: 'needs-changes', note: null });
    });

    it('turns needs-changes into safe when no place holds up and CI does not blame the update', () => {
        expect(finalVerdict(analysis(), [reviewed(false)])).toEqual({
            verdict: 'safe',
            note: 'Claude raised 1 place(s) to change, and none held up when checked.',
        });
    });

    it('keeps needs-changes when the update broke CI even with no place confirmed', () => {
        const broken = analysis({ ciFailure: { causedByUpdate: true, explanation: 'build fails' } });
        expect(finalVerdict(broken, [reviewed(false)]).verdict).toBe('needs-changes');
    });

    it('notes dropped and unchecked places', () => {
        const many = analysis({ impacts: Array.from({ length: 8 }, () => impact) });
        const note = finalVerdict(many, [reviewed(true), ...Array.from({ length: 5 }, () => reviewed(false))]).note;
        expect(note).toBe('5 place(s) Claude raised did not hold up when checked and are left out. 2 more place(s) were not checked, because a review checks at most 6.');
    });
});
