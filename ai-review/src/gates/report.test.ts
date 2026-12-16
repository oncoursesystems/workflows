import { describe, expect, it } from 'vitest';
import type { Need, NeedStatus, Verdict } from './approvals.ts';
import type { Build } from './builds.ts';
import { approvalOutput, buildsOutput } from './report.ts';

const verdict = (...needs: [Need, NeedStatus][]): Verdict => ({
    tier: 'high',
    needs: needs.map(([need, status]) => ({ need, status })),
});
const owner: Need = { kind: 'owner', owners: ['a', 'b'], paths: ['1', '2', '3', '4', '5', '6', '7'] };
const build = (name: string, state: Build['state']): Build => ({ name, state, url: 'https://example.com' });

describe('approvalOutput', () => {
    it.each([
        ['Would pass', verdict()],
        ['Would pass', verdict([owner, { kind: 'met', by: 'a' }])],
        ['Would wait for a developer to approve', verdict([{ kind: 'any-dev' }, { kind: 'waiting' }])],
        ['Would wait for an owner to approve', verdict([owner, { kind: 'waiting' }])],
        ['Would wait for a developer to approve', verdict([{ kind: 'author-owned', paths: ['1'] }, { kind: 'waiting' }])],
    ])('is titled "%s"', (title, input) => {
        expect(approvalOutput(input).title).toBe(title);
    });

    it('names the owners and cuts a long list of files', () => {
        expect(approvalOutput(verdict([owner, { kind: 'waiting' }])).summary).toContain(
            '| An owner (`a` or `b`) of `1`, `2`, `3`, `4`, `5` and 2 more | Waiting |',
        );
    });

    it('says when any developer can approve because the author is the only owner', () => {
        const output = approvalOutput(verdict([{ kind: 'author-owned', paths: ['1'] }, { kind: 'waiting' }]));
        expect(output.summary).toContain('| One developer, because the author is the only owner of `1` | Waiting |');
    });
});

describe('buildsOutput', () => {
    it.each([
        ['Would pass: no build ran', []],
        ['Would pass', [build('ci', 'passed')]],
        ['Would wait for web-ci', [build('ci', 'passed'), build('web-ci', 'running')]],
        ['Would block: ci failed', [build('ci', 'failed'), build('web-ci', 'running')]],
    ])('is titled "%s"', (title, builds) => {
        expect(buildsOutput(builds).title).toBe(title);
    });
});
