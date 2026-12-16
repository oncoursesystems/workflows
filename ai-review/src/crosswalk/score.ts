import type { Suggestion } from './suggest.ts';

export type AnswerKey = Readonly<Record<string, readonly string[]>>;

export type Score = {
    replaced: { total: number; firstRight: number; anyRight: number; wrong: number; none: number };
    dropped: { total: number; none: number; suggested: number };
    unanswered: number;
};

export function score(suggestions: readonly Suggestion[], answers: AnswerKey): Score {
    const given = new Map(suggestions.map((suggestion) => [suggestion.retired, suggestion.replacements]));
    const result: Score = {
        replaced: { total: 0, firstRight: 0, anyRight: 0, wrong: 0, none: 0 },
        dropped: { total: 0, none: 0, suggested: 0 },
        unanswered: 0,
    };
    for (const [retired, right] of Object.entries(answers)) {
        const replacements = given.get(retired);
        if (replacements === undefined) {
            result.unanswered++;
            continue;
        }
        if (right.length === 0) {
            result.dropped.total++;
            if (replacements.length === 0) result.dropped.none++;
            else result.dropped.suggested++;
            continue;
        }
        result.replaced.total++;
        if (replacements.length === 0) result.replaced.none++;
        else if (!replacements.some((replacement) => right.includes(replacement))) result.replaced.wrong++;
        if (replacements.some((replacement) => right.includes(replacement))) result.replaced.anyRight++;
        if (replacements[0] !== undefined && right.includes(replacements[0])) result.replaced.firstRight++;
    }
    return result;
}
