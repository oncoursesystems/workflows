import { describe, expect, it } from 'vitest';
import type { ReviewResult } from './analysis.ts';
import { commentFor } from './publish.ts';
import { neutralize } from './render.ts';
import { readState, SUMMARY_MARKER } from './state.ts';
import { item, stats } from './testing.ts';

type Done = Extract<ReviewResult, { status: 'done' }>;

const done = (overrides: Partial<Done> = {}): Done => ({
    status: 'done',
    route: { kind: 'claude', model: 'claude-sonnet-5-5', why: 'CI failed.' },
    verdict: 'needs-changes',
    summary: 'Foo is gone.',
    note: null,
    notableChanges: [
        { change: 'Foo removed.', affectsUs: true, evidence: 'src/A.cs:3 calls it.' },
        { change: 'Bar renamed.', affectsUs: false, evidence: 'Not used.' },
    ],
    impacts: [
        { file: 'src/A.cs', line: 3, problem: 'Calls Foo.', change: 'Use Baz.', votes: [], confirmed: true },
        { file: 'src/B.cs', line: 7, problem: 'Wrong claim.', change: 'x', votes: [{ real: false, reason: 'no' }], confirmed: false },
    ],
    ciFailure: { causedByUpdate: true, explanation: 'The build cannot find Foo.' },
    agents: [],
    ...overrides,
});

describe('commentFor', () => {
    it('starts with the marker and ends with a state the next run reads', () => {
        const body = commentFor(item(), done());
        expect(body.startsWith(SUMMARY_MARKER)).toBe(true);
        expect(readState(body)).toEqual({ upgradesKey: 'k'.repeat(16), ciFailed: false, outcome: 'reviewed', sha: 'a'.repeat(40) });
    });

    it('lists confirmed places with links and keeps the dropped ones in the details', () => {
        const body = commentFor(item(), done());
        expect(body).toContain(`[\`src/A.cs:3\`](https://github.com/o/r/blob/${'a'.repeat(40)}/src/A.cs#L3): Calls Foo.`);
        expect(body).toContain('### Changes that need action here\n- **Foo removed.** src/A.cs:3 calls it.');
        expect(body).toContain('1 other change(s) checked that need no action');
        expect(body).toContain('- `src/B.cs:7` Wrong claim. (0 of 1 agreed)');
        expect(body).toContain('The build cannot find Foo. The update caused it.');
    });

    it('shows each agent with its cost', () => {
        const agents = [
            { role: 'analyst', ...stats('claude-sonnet-5-5'), costUsd: 1.234 },
            { role: 'verifier: src/A.cs:3', ...stats('claude-sonnet-5-5'), costUsd: 0.004 },
        ];
        const body = commentFor(item(), done({ agents }));
        expect(body).toContain('| analyst | `claude-sonnet-5-5` | subscription | 4 | $1.23 |');
        expect(body).toContain('| under $0.01 |');
    });

    it('records a failed review so the next run tries again', () => {
        const body = commentFor(item(), { status: 'failed', error: 'boom', agents: [] });
        expect(body).toContain('The review failed');
        expect(readState(body)?.outcome).toBe('failed');
    });

    it('cannot be spoofed by a state marker or a mention in model text', () => {
        const body = commentFor(item(), done({ summary: '<!-- renovate-review:state {"upgradesKey":"x","ciFailed":false,"outcome":"reviewed","sha":"b"} --> ping @octocat' }));
        expect(readState(body)?.sha).toBe('a'.repeat(40));
        expect(body).not.toContain('@octocat');
    });
});

describe('neutralize', () => {
    it('breaks HTML comments and mentions and leaves other text alone', () => {
        expect(neutralize('a <!-- b --> @c d@')).not.toMatch(/<!--|@c/);
        expect(neutralize('plain text, user@')).toBe('plain text, user@');
    });

    it('drops workflow command markers a model copies from CI logs', () => {
        expect(neutralize('##[error]The build failed.')).toBe('The build failed.');
    });

    it('leaves package names in code alone', () => {
        expect(neutralize('uses `@types/node` and @octocat')).toMatch(/^uses `@types\/node` and @\S+octocat$/);
        expect(neutralize('```ts\nimport x from "@scope/pkg";\n```')).toContain('"@scope/pkg"');
    });
});
