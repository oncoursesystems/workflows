import { tmpdir } from 'node:os';
import { z } from 'zod';
import { AgentError, type AgentStats, type RunAgent } from '../review/agent.ts';
import { matchPrompt, SYSTEM_PROMPT } from './prompts.ts';
import { alignSections, type SectionMap } from './sections.ts';
import { byGuid, numbered, type CrosswalkInput, type CurrentStandard, type Standard } from './standards.ts';

const MAX_REPLACEMENTS = 3;
const ATTEMPTS = 2;

const Matches = z.object({
    matches: z.array(
        z.object({
            retired: z.string(),
            replacements: z.array(z.string()).max(MAX_REPLACEMENTS),
            fit: z.enum(['close', 'partial', 'none']),
            reason: z.string(),
        }),
    ),
});

export type Fit = 'close' | 'partial' | 'none';

export type Suggestion = { retired: string; replacements: string[]; fit: Fit; reason: string };

export type SuggestOptions = {
    runAgent: RunAgent;
    model: string;
    effort: 'low' | 'medium' | 'high';
    batchSize: number;
    concurrency: number;
    maxBudgetUsd: number;
    onBatch?: (done: number, total: number) => void;
    onError?: (error: AgentError) => void;
};

export type SuggestResult = { suggestions: Suggestion[]; unanswered: string[]; agents: AgentStats[]; stoppedBy?: Error };

type Batch = { retired: Standard[]; current: readonly CurrentStandard[] };

export function batches(retired: readonly Standard[], sections: SectionMap, size: number): Batch[] {
    return [...new Set(retired.map(({ section }) => section))].flatMap((section) => {
        const standards = retired.filter((standard) => standard.section === section);
        const current = sections.get(section) ?? [];
        if (current.length === 0) return [];
        return Array.from({ length: Math.ceil(standards.length / size) }, (_, index) => ({
            retired: standards.slice(index * size, (index + 1) * size),
            current,
        }));
    });
}

async function matchBatch(batch: Batch, retiredByGuid: ReadonlyMap<string, Standard>, options: SuggestOptions) {
    const retired = numbered('R', batch.retired);
    const current = numbered('C', batch.current.filter(({ selectable }) => selectable));
    const { output, stats } = await options.runAgent({
        model: options.model,
        systemPrompt: SYSTEM_PROMPT,
        prompt: matchPrompt(retired, retiredByGuid, batch.current, current),
        schema: Matches,
        cwd: tmpdir(),
        effort: options.effort,
        maxTurns: 4,
        maxBudgetUsd: options.maxBudgetUsd,
        tools: [],
        allowedTools: [],
    });
    const guidOf = new Map([...retired, ...current].map(({ id, standard }) => [id, standard.guid]));
    const currentIds = new Set(current.map(({ id }) => id));
    const answers = new Map(output.matches.map((match) => [match.retired, match]));
    const suggestions: Suggestion[] = [];
    for (const { id, standard } of retired) {
        const answer = answers.get(id);
        if (answer === undefined || !answer.replacements.every((replacement) => currentIds.has(replacement))) continue;
        suggestions.push({
            retired: standard.guid,
            replacements: [...new Set(answer.replacements)].map((replacement) => guidOf.get(replacement)!),
            fit: answer.replacements.length === 0 ? 'none' : answer.fit === 'close' ? 'close' : 'partial',
            reason: answer.reason.trim(),
        });
    }
    return { suggestions, stats };
}

export async function suggestReplacements(
    { retired, current, unmatched }: CrosswalkInput,
    options: SuggestOptions,
): Promise<SuggestResult> {
    const wanted = new Set(unmatched);
    const retiredByGuid = byGuid(retired);
    const inNeed = retired.filter(({ guid }) => wanted.has(guid));
    const { sections, agents } = await alignSections(inNeed, current, options);
    const suggestions = new Map<string, Suggestion>();
    let stoppedBy: Error | undefined;
    const unansweredOf = () => inNeed.filter(({ guid }) => !suggestions.has(guid));

    for (let attempt = 0; attempt < ATTEMPTS && stoppedBy === undefined && unansweredOf().length > 0; attempt++) {
        const pending = batches(unansweredOf(), sections, options.batchSize);
        const total = pending.length;
        let done = 0;
        const work = async () => {
            for (let batch = pending.shift(); batch !== undefined && stoppedBy === undefined; batch = pending.shift()) {
                try {
                    const answered = await matchBatch(batch, retiredByGuid, options);
                    for (const suggestion of answered.suggestions) suggestions.set(suggestion.retired, suggestion);
                    agents.push(answered.stats);
                } catch (error) {
                    if (error instanceof AgentError) {
                        agents.push(error.stats);
                        options.onError?.(error);
                    } else {
                        stoppedBy = error as Error;
                    }
                }
                options.onBatch?.(++done, total);
            }
        };
        await Promise.all(Array.from({ length: options.concurrency }, work));
    }
    return {
        suggestions: [...suggestions.values()],
        unanswered: unansweredOf().map(({ guid }) => guid),
        agents,
        ...(stoppedBy === undefined ? {} : { stoppedBy }),
    };
}
