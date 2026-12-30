import { describe, expect, it } from 'vitest';
import { checkPair } from './jev.ts';
import { byGuid } from './standards.ts';
import { standard } from './testing.ts';

const retired = standard('leaf', { parent: 'topic', label: 'Objective', text: 'Name the parts of a plant.' });
const maps = { retired: byGuid([standard('topic', { text: 'Plants' }), retired]), current: byGuid([]) };
const pair = { retired, current: standard('new', { text: 'Identify plant parts.' }) };

const answering = (body: unknown) => {
    const bodies: string[] = [];
    const fetch = (async (_url: string, init: { body: string }) => {
        bodies.push(init.body);
        return new Response(JSON.stringify(body));
    }) as unknown as typeof globalThis.fetch;
    return { options: { apiKey: 'k', model: 'jev', fetch }, bodies };
};

describe('checkPair', () => {
    it('returns the probability and sends the standards above each one', async () => {
        const { options, bodies } = answering({ answers: { same_concept: { type: 'noul', noul: 0.93 } } });
        await expect(checkPair(pair, maps, options)).resolves.toEqual({ status: 'answered', probability: 0.93 });
        expect(JSON.parse(bodies[0]!).state.retired_standard).toEqual({
            section: 'Grade 4',
            under: ['Plants'],
            kind: 'Objective',
            text: 'Name the parts of a plant.',
        });
    });

    it('fails on a response without the answer', async () => {
        const { options } = answering({ answers: {} });
        await expect(checkPair(pair, maps, options)).resolves.toMatchObject({ status: 'failed' });
    });
});
