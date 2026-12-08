import { describe, expect, it } from 'vitest';
import { SessionLimitError, UsageLimitError, type AgentRequest, type AgentRun, type RunAgent } from '../review/agent.ts';
import { MODELS } from '../review/plan.ts';
import { Analysis, ImpactVote } from './analysis.ts';
import type { JevTriage } from './jev.ts';
import { chooseRoute, reviewItem, type ReviewContext } from './review.ts';
import { item, stats } from './testing.ts';

const jev = (triage: JevTriage) => {
    const calls: number[] = [];
    return { calls, ask: async () => (calls.push(1), triage) };
};

describe('chooseRoute', () => {
    it('skips AI for pins, and sends majors and CI failures to Claude without asking Jev', async () => {
        const never = jev({ ok: true, breaking: 0 });
        const pins = item({ upgrades: [{ depName: 'a', datasource: 'x', updateType: 'pinDigest', from: 'v4', to: 'abc', packageFile: 'ci.yml' }] });
        expect(await chooseRoute(pins, never.ask)).toEqual({ kind: 'pins-only' });
        const major = item({ upgrades: [{ depName: 'a', datasource: 'x', updateType: 'major', from: '1', to: '2', packageFile: 'p' }] });
        expect(await chooseRoute(major, never.ask)).toEqual({ kind: 'claude', model: MODELS.opus, why: 'It is a major update.' });
        expect(await chooseRoute(item({ ci: { state: 'failed', failed: [], base: 'passed' } }), never.ask)).toMatchObject({ kind: 'claude', model: MODELS.sonnet });
        expect(never.calls).toEqual([]);
    });

    it('lets Jev clear a low risk update and sends the rest to Claude', async () => {
        expect(await chooseRoute(item(), jev({ ok: true, breaking: 0.05 }).ask)).toEqual({ kind: 'jev-only', breaking: 0.05 });
        expect(await chooseRoute(item(), jev({ ok: true, breaking: 0.4 }).ask)).toMatchObject({ kind: 'claude', why: 'Jev rates a breaking change at 0.40.' });
        expect(await chooseRoute(item(), jev({ ok: false, error: 'timeout' }).ask)).toMatchObject({ kind: 'claude', why: 'Jev could not answer (timeout).' });
    });
});

const impact = (line: number) => ({ file: 'src/A.cs', line, problem: `problem ${line}`, change: 'fix' });

function fakeAgent(analysis: Analysis | Error, votes: Record<number, boolean[]>) {
    const requests: AgentRequest<unknown>[] = [];
    const used: Record<number, number> = {};
    const runAgent: RunAgent = async <T>(request: AgentRequest<T>): Promise<AgentRun<T>> => {
        requests.push(request as AgentRequest<unknown>);
        const schema: unknown = request.schema;
        if (schema === Analysis) {
            if (analysis instanceof Error) throw analysis;
            return { output: analysis as T, stats: stats(request.model) };
        }
        if (schema === ImpactVote) {
            const line = Number(/File: src\/A\.cs:(\d+)/.exec(request.prompt)?.[1]);
            const index = used[line] ?? 0;
            used[line] = index + 1;
            const vote: ImpactVote = { real: votes[line]?.[index] ?? false, reason: 'checked' };
            return { output: vote as T, stats: stats(request.model) };
        }
        throw new Error('unexpected schema');
    };
    return { runAgent, requests };
}

const context = (runAgent: RunAgent): ReviewContext => ({
    cwd: '/nonexistent',
    runAgent,
    env: { PATH: '/bin' },
    allowedDomains: ['github.com'],
    askJev: async () => ({ ok: true, breaking: 0.9 }),
});

describe('reviewItem', () => {
    it('keeps the places that 2 of 3 verifiers confirm', async () => {
        const analysis: Analysis = { verdict: 'needs-changes', summary: 's', notableChanges: [], impacts: [impact(3), impact(9)], ciFailure: null };
        const fake = fakeAgent(analysis, { 3: [true, true, false], 9: [true, false, false] });
        const result = await reviewItem(item(), context(fake.runAgent));
        expect(result).toMatchObject({ status: 'done', verdict: 'needs-changes', note: '1 place(s) Claude raised did not hold up when checked and are left out.' });
        if (result.status !== 'done') throw new Error('expected done');
        expect(result.impacts.map((reviewed) => reviewed.confirmed)).toEqual([true, false]);
        expect(result.agents).toHaveLength(7);
    });

    it('gives the analyst only git commands and the allowed domains', async () => {
        const fake = fakeAgent({ verdict: 'safe', summary: 's', notableChanges: [], impacts: [], ciFailure: null }, {});
        await reviewItem(item(), context(fake.runAgent));
        expect(fake.requests[0]).toMatchObject({
            tools: ['Read', 'Grep', 'Glob', 'Bash', 'WebFetch'],
            allowedTools: ['Bash(git log:*)', 'Bash(git show:*)', 'Bash(git diff:*)', 'Bash(git blame:*)', 'WebFetch(domain:github.com)'],
            env: { PATH: '/bin' },
        });
    });

    it('reports a usage limit apart from other failures', async () => {
        expect(await reviewItem(item(), context(fakeAgent(new UsageLimitError('limit'), {}).runAgent))).toEqual({ status: 'usage-limit', error: 'limit' });
        const exhausted = new SessionLimitError('out of turns', stats(MODELS.sonnet), 'turns');
        expect(await reviewItem(item(), context(fakeAgent(exhausted, {}).runAgent))).toMatchObject({
            status: 'failed',
            error: 'Claude ran out of turns or budget before it finished the review.',
            agents: [{ role: 'analyst', limit: 'turns' }],
        });
    });
});
