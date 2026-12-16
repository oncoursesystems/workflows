import type { JevOptions } from '../jev/transport.ts';
import { checkPair } from './jev.ts';
import { byGuid, type CrosswalkInput } from './standards.ts';
import type { Suggestion } from './suggest.ts';

export type CheckedSuggestion = Suggestion & { probabilities: (number | null)[] };

export async function checkSuggestions(
    suggestions: readonly Suggestion[],
    { retired, current }: Pick<CrosswalkInput, 'retired' | 'current'>,
    options: JevOptions,
    concurrency: number,
): Promise<{ suggestions: CheckedSuggestion[]; errors: string[] }> {
    const maps = { retired: byGuid(retired), current: byGuid(current) };
    const checked = suggestions.map((suggestion) => ({ ...suggestion, probabilities: suggestion.replacements.map((): number | null => null) }));
    const pending = checked.flatMap((suggestion) => suggestion.replacements.map((replacement, index) => ({ suggestion, replacement, index })));
    const errors: string[] = [];
    const work = async () => {
        for (let next = pending.shift(); next !== undefined; next = pending.shift()) {
            const pair = { retired: maps.retired.get(next.suggestion.retired)!, current: maps.current.get(next.replacement)! };
            const answer = await checkPair(pair, maps, options);
            if (answer.status === 'answered') next.suggestion.probabilities[next.index] = answer.probability;
            else errors.push(answer.error);
        }
    };
    await Promise.all(Array.from({ length: concurrency }, work));
    return { suggestions: checked, errors };
}
