import { describe, expect, it } from 'vitest';
import { checkSuggestions } from './check.ts';
import { current, standard } from './testing.ts';

describe('checkSuggestions', () => {
    it('scores each replacement and keeps null where Jev failed', async () => {
        const fetch = (async (_url: string, init: { body: string }) =>
            init.body.includes('Text of new-2')
                ? new Response('broken', { status: 500 })
                : new Response(JSON.stringify({ answers: { same_concept: { type: 'noul', noul: 0.8 } } }))) as unknown as typeof globalThis.fetch;
        const suggestion = { retired: 'old', replacements: ['new-1', 'new-2'], fit: 'close' as const, reason: '' };
        const input = { retired: [standard('old')], current: [current('new-1'), current('new-2')] };
        const result = await checkSuggestions([suggestion], input, { apiKey: 'k', model: 'jev', fetch }, 2);
        expect(result.suggestions[0]!.probabilities).toEqual([0.8, null]);
        expect(result.errors).toEqual(['HTTP 500: broken']);
    });
});
