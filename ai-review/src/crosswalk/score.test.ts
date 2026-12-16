import { describe, expect, it } from 'vitest';
import { score } from './score.ts';

const suggestion = (retired: string, replacements: string[]) => ({ retired, replacements, fit: 'close' as const, reason: '' });

describe('score', () => {
    it('counts right, second, wrong, missing and extra matches', () => {
        const result = score(
            [suggestion('right', ['a']), suggestion('second', ['x', 'b']), suggestion('wrong', ['x']), suggestion('missed', []), suggestion('extra', ['a']), suggestion('none', [])],
            { right: ['a'], second: ['b', 'c'], wrong: ['a'], missed: ['a'], extra: [], none: [], skipped: ['a'] },
        );
        expect(result).toEqual({
            replaced: { total: 4, firstRight: 1, anyRight: 2, wrong: 1, none: 1 },
            dropped: { total: 2, none: 1, suggested: 1 },
            unanswered: 1,
        });
    });
});
