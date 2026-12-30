import { z } from 'zod';
import { describeIssues, noulAnswer } from '../jev/response.ts';
import { post, type JevOptions } from '../jev/transport.ts';
import { ancestors, type Standard } from './standards.ts';

const QUESTIONS = {
    same_concept: {
        type: 'noul',
        instructions: 'Is `current_standard` about the same specific concept or process as `retired_standard`?',
        criteria: {
            true:
                'The specific concept or process in `retired_standard` is also the subject of `current_standard`. ' +
                '`current_standard` may word it differently, ask for another skill, or add to it.',
            false: 'They belong to the same topic or unit, but each one is about a different concept or process.',
        },
    },
} as const;

const ResponseBody = z.object({ answers: z.object({ same_concept: noulAnswer }) });

export type Pair = { retired: Standard; current: Standard };

export type PairCheck = { status: 'answered'; probability: number } | { status: 'failed'; error: string };

const described = (standard: Standard, byGuid: ReadonlyMap<string, Standard>) => ({
    section: standard.section,
    under: ancestors(standard, byGuid),
    ...(standard.label === null ? {} : { kind: standard.label }),
    text: standard.text,
});

export async function checkPair(
    { retired, current }: Pair,
    byGuid: { retired: ReadonlyMap<string, Standard>; current: ReadonlyMap<string, Standard> },
    options: JevOptions,
): Promise<PairCheck> {
    const state = {
        retired_standard: described(retired, byGuid.retired),
        current_standard: described(current, byGuid.current),
    };
    const attempt = await post(JSON.stringify({ model: options.model, state, questions: QUESTIONS }), options);
    if (attempt.kind === 'too-long') return { status: 'failed', error: 'the two standards exceed the model context' };
    if (attempt.kind === 'error') return { status: 'failed', error: attempt.error };
    const parsed = ResponseBody.safeParse(attempt.body);
    if (!parsed.success) return { status: 'failed', error: `unexpected response: ${describeIssues(parsed.error, 'response')}` };
    return { status: 'answered', probability: parsed.data.answers.same_concept.noul };
}
