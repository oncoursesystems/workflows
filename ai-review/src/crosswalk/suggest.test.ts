import { describe, expect, it } from 'vitest';
import { AgentError, UsageLimitError } from '../review/agent.ts';
import { suggestReplacements, type SuggestOptions } from './suggest.ts';
import { current, fakeAgent, standard, stats } from './testing.ts';

const options = (runAgent: SuggestOptions['runAgent'], fields: Partial<SuggestOptions> = {}): SuggestOptions => ({
    runAgent,
    model: 'fake',
    effort: 'medium',
    batchSize: 10,
    concurrency: 2,
    maxBudgetUsd: 1,
    ...fields,
});

const match = (retired: string, replacements: string[], fit = 'close') => ({ retired, replacements, fit, reason: ' Same skill. ' });

const input = {
    retired: [standard('old-1'), standard('old-2'), standard('old-3')],
    current: [current('new-1'), current('new-2')],
    unmatched: ['old-1', 'old-3'],
};

describe('suggestReplacements', () => {
    it('asks only about the unmatched standards and returns guids', async () => {
        const { runAgent, requests } = fakeAgent(() => ({ matches: [match('R1', ['C2']), match('R2', [], 'none')] }));
        const result = await suggestReplacements(input, options(runAgent));
        expect(result.suggestions).toEqual([
            { retired: 'old-1', replacements: ['new-2'], fit: 'close', reason: 'Same skill.' },
            { retired: 'old-3', replacements: [], fit: 'none', reason: 'Same skill.' },
        ]);
        expect(requests).toHaveLength(1);
        expect(requests[0]!.prompt).not.toContain('Text of old-2');
        expect(requests[0]!.tools).toEqual([]);
    });

    it('asks again about a standard that was skipped or matched to an id that was never offered', async () => {
        let calls = 0;
        const { runAgent } = fakeAgent(() => (++calls === 1 ? { matches: [match('R1', ['C9'])] } : { matches: [match('R1', ['C1']), match('R2', ['C2'])] }));
        const result = await suggestReplacements(input, options(runAgent));
        expect(result.suggestions.map(({ replacements }) => replacements)).toEqual([['new-1'], ['new-2']]);
        expect(result.unanswered).toEqual([]);
    });

    it('never returns a note that only gives context', async () => {
        const { runAgent } = fakeAgent(() => ({ matches: [match('R1', ['C1'])] }));
        const withNote = [current('note', { selectable: false }), current('new-1')];
        const result = await suggestReplacements({ ...input, current: withNote, unmatched: ['old-1'] }, options(runAgent));
        expect(result.suggestions[0]!.replacements).toEqual(['new-1']);
    });

    it('reports what stays unanswered after the second try', async () => {
        const { runAgent, requests } = fakeAgent(() => ({ matches: [match('R1', ['C1'])] }));
        const result = await suggestReplacements({ ...input, unmatched: ['old-1', 'old-2', 'old-3'] }, options(runAgent));
        expect(requests).toHaveLength(2);
        expect(result.unanswered).toEqual(['old-3']);
    });

    it('never calls a suggestion close when it has no replacement', async () => {
        const { runAgent } = fakeAgent(() => ({ matches: [match('R1', [], 'close'), match('R2', ['C1'], 'none')] }));
        const { suggestions } = await suggestReplacements(input, options(runAgent));
        expect(suggestions.map(({ fit }) => fit)).toEqual(['none', 'partial']);
    });

    it('keeps the other batches when one session fails', async () => {
        const errors: string[] = [];
        const { runAgent } = fakeAgent(({ prompt }) => {
            if (prompt.includes('Text of old-1')) throw new AgentError('stopped', stats);
            return { matches: [match('R1', ['C1'])] };
        });
        const result = await suggestReplacements(input, options(runAgent, { batchSize: 1, onError: ({ message }) => errors.push(message) }));
        expect(result.suggestions.map(({ retired }) => retired)).toEqual(['old-3']);
        expect(result.unanswered).toEqual(['old-1']);
        expect(errors).toEqual(['stopped', 'stopped']);
    });

    it('keeps what is finished when Claude hits its usage limit, and asks nothing more', async () => {
        const { runAgent, requests } = fakeAgent(() => {
            if (requests.length > 1) throw new UsageLimitError('limit');
            return { matches: [match('R1', ['C1'])] };
        });
        const three = { ...input, unmatched: ['old-1', 'old-2', 'old-3'] };
        const result = await suggestReplacements(three, options(runAgent, { batchSize: 1, concurrency: 1 }));
        expect(result.stoppedBy?.message).toBe('limit');
        expect(result.suggestions.map(({ retired }) => retired)).toEqual(['old-1']);
        expect(result.unanswered).toEqual(['old-2', 'old-3']);
        expect(requests).toHaveLength(2);
    });

    it('offers the section of the same name together with the bands around it', async () => {
        const { runAgent, requests } = fakeAgent(({ prompt }) =>
            prompt.includes('<retired_sections>') ? { sections: [{ retired: 'Grade 4', current: ['Grades 3-5'] }] } : { matches: [match('R1', ['C2'])] },
        );
        const bands = [current('same'), current('band', { section: 'Grades 3-5' }), current('high', { section: 'Grades 9-12' })];
        const result = await suggestReplacements({ ...input, current: bands, unmatched: ['old-1'] }, options(runAgent));
        expect(result.suggestions[0]!.replacements).toEqual(['band']);
        expect(requests[1]!.prompt).toContain('Text of same');
        expect(requests[1]!.prompt).not.toContain('Text of high');
    });

    it('offers only the sections that line up with a renamed one', async () => {
        const { runAgent, requests } = fakeAgent(({ prompt }) =>
            prompt.includes('<retired_sections>')
                ? { sections: [{ retired: 'Grade 4', current: ['Grades 3-5', 'Made up'] }] }
                : { matches: [match('R1', ['C1'])] },
        );
        const bands = [current('band', { section: 'Grades 3-5' }), current('high', { section: 'Grades 9-12' })];
        const result = await suggestReplacements({ ...input, current: bands, unmatched: ['old-1'] }, options(runAgent));
        expect(result.suggestions[0]!.replacements).toEqual(['band']);
        expect(requests[1]!.prompt).not.toContain('Text of high');
    });
});
