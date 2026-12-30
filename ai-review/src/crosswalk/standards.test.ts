import { describe, expect, it } from 'vitest';
import { ancestors, byGuid, CrosswalkInput, numbered, outline } from './standards.ts';
import { standard } from './testing.ts';

const tree = [
    standard('topic', { label: 'Topic', number: '1', text: 'Plants' }),
    standard('leaf', { parent: 'topic', number: '1.A', text: 'Name the parts of a plant.' }),
    standard('other', { section: 'Grade 5', text: 'Rocks' }),
];

describe('outline', () => {
    it('indents each standard under its parent and starts each section with its name', () => {
        expect(outline(tree, numbered('C', tree))).toBe(
            '## Grade 4\nC1: Topic | 1 | Plants\n  C2: 1.A | Name the parts of a plant.\n## Grade 5\nC3: Rocks',
        );
    });

    it('shows a standard that cannot be picked without an id', () => {
        expect(outline(tree.slice(0, 2), numbered('C', [tree[1]!]))).toBe('## Grade 4\n-: Topic | 1 | Plants\n  C1: 1.A | Name the parts of a plant.');
    });
});

describe('CrosswalkInput', () => {
    it('rejects an unmatched guid that is not among the retired standards', () => {
        const result = CrosswalkInput.safeParse({ retired: tree, current: tree, unmatched: ['leaf', 'typo'] });
        expect(result.error?.issues.map(({ message }) => message)).toEqual(['typo is not in retired']);
    });
});

describe('ancestors', () => {
    it('lists the standards above, outermost first', () => {
        expect(ancestors(tree[1]!, byGuid(tree))).toEqual(['Topic | 1 | Plants']);
    });

    it('stops at a parent that is missing and at a loop', () => {
        const loop = [standard('a', { parent: 'b' }), standard('b', { parent: 'a' })];
        expect(ancestors(standard('x', { parent: 'gone' }), byGuid(tree))).toEqual([]);
        expect(ancestors(loop[0]!, byGuid(loop))).toEqual(['Text of b']);
    });
});
