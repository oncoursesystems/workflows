import { describe, expect, it } from 'vitest';
import type { Octokit } from '../github/client.ts';
import type { AgentRequest, AgentRun, RunAgent } from './agent.ts';
import { isDependencyUpdate, runReview } from './run.ts';
import { renderState, SUMMARY_MARKER } from './state.ts';

describe('isDependencyUpdate', () => {
    it('matches Renovate and Dependabot branches only', () => {
        expect(isDependencyUpdate('renovate/dapper-2.x')).toBe(true);
        expect(isDependencyUpdate('dependabot/npm_and_yarn/axios-1.8.0')).toBe(true);
        expect(isDependencyUpdate('sentry-fix/OC-123')).toBe(false);
        expect(isDependencyUpdate('feature/renovate/x')).toBe(false);
    });
});

const file = (filename: string) => ({ filename, status: 'modified', additions: 1, deletions: 0, patch: `@@ -1 +1 @@\n+${filename}` });

async function reviewAfterPush({ pullRequestFiles, pushedFiles }: { pullRequestFiles: string[]; pushedFiles: string[] }) {
    const summary = `${SUMMARY_MARKER}\n${renderState({ reviewedSha: 'old-head', round: 1, tier: 'low' })}`;
    const pages = {
        listFiles: pullRequestFiles.map(file),
        listComments: [{ id: 1, body: summary, user: { type: 'Bot' } }],
        listLabelsOnIssue: [{ name: 'risk:low' }],
    };
    const octokit = {
        paginate: async (endpoint: keyof typeof pages) => pages[endpoint],
        rest: {
            pulls: {
                listFiles: 'listFiles',
                get: async () => ({
                    data: {
                        title: 'Fix notes',
                        body: '',
                        user: { login: 'dev' },
                        base: { ref: 'master', repo: { default_branch: 'master' } },
                        head: { sha: 'new-head', ref: 'feature' },
                        draft: false,
                    },
                }),
            },
            issues: { listComments: 'listComments', listLabelsOnIssue: 'listLabelsOnIssue' },
            repos: {
                getContent: async () => Promise.reject({ status: 404 }),
                compareCommitsWithBasehead: async () => ({ data: { status: 'ahead', files: pushedFiles.map(file) } }),
            },
        },
    } as unknown as Octokit;

    const prompts: string[] = [];
    const runAgent: RunAgent = async <T>(request: AgentRequest<T>): Promise<AgentRun<T>> => {
        prompts.push(request.prompt);
        return {
            output: { candidates: [] } as T,
            stats: { model: request.model, costUsd: 0, turns: 1, durationMs: 1, tools: { Read: 1 }, denied: [], billing: 'subscription' },
        };
    };
    const outcome = await runReview({
        octokit,
        checksOctokit: octokit,
        repo: { owner: 'o', repo: 'r' },
        number: 7,
        cwd: '.',
        fresh: false,
        awaitRiskTier: false,
        publish: false,
        runAgent,
    });
    return { outcome, prompts };
}

describe('runReview after a push', () => {
    it('leaves out files that came in with a merge of the base branch', async () => {
        const { outcome, prompts } = await reviewAfterPush({
            pullRequestFiles: ['src/Health.cs', 'src/Untouched.cs'],
            pushedFiles: ['src/Health.cs', 'src/SsoFromBase.cs'],
        });
        expect(outcome).toMatchObject({ kind: 'reviewed', scope: 'the changes since `old-hea`' });
        expect(prompts).toHaveLength(1);
        expect(prompts[0]).toContain('src/Health.cs');
        expect(prompts[0]).not.toContain('src/SsoFromBase.cs');
        expect(prompts[0]).not.toContain('src/Untouched.cs');
    });

    it('does not start a round when the push changes none of the pull request files', async () => {
        const { outcome, prompts } = await reviewAfterPush({ pullRequestFiles: ['src/Health.cs'], pushedFiles: ['src/SsoFromBase.cs'] });
        expect(outcome).toEqual({ kind: 'up-to-date', sha: 'new-head' });
        expect(prompts).toEqual([]);
    });

    it('reviews the whole pull request when GitHub cuts off the list of pushed files', async () => {
        const { outcome, prompts } = await reviewAfterPush({
            pullRequestFiles: ['src/Health.cs'],
            pushedFiles: Array.from({ length: 300 }, (_, index) => `src/Base${index}.cs`),
        });
        expect(outcome).toMatchObject({ kind: 'reviewed', scope: 'the whole pull request' });
        expect(prompts[0]).toContain('src/Health.cs');
    });
});
