import type { Octokit, RepoRef } from '../github/client.ts';
import { ciSettled, summarize, type Ci } from './ci.ts';
import {
    ARTIFACTS_STATUS,
    artifactProblemIn,
    botComments,
    changedFiles,
    commitAgeMinutes,
    fetchChecks,
    jobLog,
    openRenovatePrs,
    summaryIn,
    type BotComment,
    type OpenPr,
} from './github.ts';
import { reviewId, type FailedJob, type PlannedReview } from './handoff.ts';
import type { RenovatePr } from './renovate-report.ts';
import { readState, reviewReason, upgradesKey, type ReviewKey, type ReviewState } from './state.ts';

export const DEFAULT_LIMIT = 10;
export const MAX_FAILED_LOGS = 3;

export type Decision = { kind: 'review'; reason: string; key: ReviewKey } | { kind: 'skip'; reason: string };

export type Candidate = {
    renovate: RenovatePr | undefined;
    ci: Ci;
    headAgeMinutes: number;
    previous: ReviewState | undefined;
    forced: boolean;
};

export function decide({ renovate, ci, headAgeMinutes, previous, forced }: Candidate): Decision {
    if (renovate === undefined) return { kind: 'skip', reason: 'not in the latest Renovate report' };
    if (forced) return { kind: 'review', reason: 'requested by hand', key: { upgradesKey: upgradesKey(renovate.upgrades), ciFailed: ci.state === 'failed' } };
    if (!ciSettled(ci.state, headAgeMinutes)) {
        return { kind: 'skip', reason: ci.state === 'none' ? 'waiting for CI to start' : 'waiting for CI to finish' };
    }
    const key = { upgradesKey: upgradesKey(renovate.upgrades), ciFailed: ci.state === 'failed' };
    const reason = reviewReason(previous, key);
    return reason === undefined ? { kind: 'skip', reason: 'already reviewed' } : { kind: 'review', reason, key };
}

export type WalkRow = { id: string; url: string; decision: string };

export type PlanOptions = {
    octokit: Octokit;
    report: (repo: string) => Promise<Map<number, RenovatePr> | undefined>;
    owner: string;
    repositories: readonly string[];
    limit: number;
    now: Date;
    log: (message: string) => void;
    only?: ReadonlySet<string>;
};

async function failedJobs(octokit: Octokit, repo: RepoRef, ci: Ci, comments: readonly BotComment[]): Promise<FailedJob[]> {
    return Promise.all(
        ci.failed.map(async (check, index) => {
            if (check.name === ARTIFACTS_STATUS) return { name: check.name, url: check.url, log: artifactProblemIn(comments) };
            const log = check.jobId === undefined || index >= MAX_FAILED_LOGS ? null : await jobLog(octokit, repo, check.jobId);
            return { name: check.name, url: check.url, log };
        }),
    );
}

type Found = { pr: OpenPr; renovate: RenovatePr; ci: Ci; comments: readonly BotComment[]; decision: Extract<Decision, { kind: 'review' }> };

async function planned(octokit: Octokit, repo: RepoRef, { pr, renovate, ci, comments, decision }: Found): Promise<PlannedReview> {
    const fullName = `${repo.owner}/${repo.repo}`;
    return {
        id: reviewId(fullName, pr.number),
        repo: fullName,
        number: pr.number,
        title: pr.title,
        url: pr.url,
        headSha: pr.headSha,
        branch: pr.branch,
        body: pr.body,
        upgrades: renovate.upgrades,
        ci: {
            state: ci.state,
            failed: await failedJobs(octokit, repo, ci, comments),
            base: ci.state === 'failed' ? summarize(await fetchChecks(octokit, repo, pr.baseSha)).state : 'none',
        },
        files: await changedFiles(octokit, repo, pr.number).catch(() => []),
        reason: decision.reason,
        key: decision.key,
    };
}

export async function plan(options: PlanOptions): Promise<{ planned: PlannedReview[]; walk: WalkRow[] }> {
    const { octokit, owner, now } = options;
    const result: PlannedReview[] = [];
    const walk: WalkRow[] = [];
    for (const name of options.repositories) {
        const repo = { owner, repo: name };
        let prs: OpenPr[];
        let report: Map<number, RenovatePr> | undefined;
        try {
            prs = await openRenovatePrs(octokit, repo);
            report = prs.length === 0 ? undefined : await options.report(name);
        } catch (error) {
            options.log(`${owner}/${name}: skipped, because ${error instanceof Error ? error.message : String(error)}`);
            continue;
        }
        for (const pr of prs) {
            const id = reviewId(`${owner}/${name}`, pr.number);
            if (options.only !== undefined && !options.only.has(id)) continue;
            try {
                const renovate = report?.get(pr.number);
                const ci = summarize(await fetchChecks(octokit, repo, pr.headSha));
                const comments = await botComments(octokit, repo, pr.number);
                const decision = decide({
                    renovate,
                    ci,
                    headAgeMinutes: await commitAgeMinutes(octokit, repo, pr.headSha, now),
                    previous: readState(summaryIn(comments)?.body),
                    forced: options.only !== undefined,
                });
                if (decision.kind === 'review' && result.length >= options.limit) {
                    walk.push({ id, url: pr.url, decision: `next run: over the limit of ${options.limit}` });
                    continue;
                }
                if (decision.kind === 'review' && renovate !== undefined) result.push(await planned(octokit, repo, { pr, renovate, ci, comments, decision }));
                walk.push({ id, url: pr.url, decision: decision.kind === 'review' ? `review: ${decision.reason}` : `skip: ${decision.reason}` });
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                options.log(`${id}: skipped, because ${message}`);
                walk.push({ id, url: pr.url, decision: `next run: GitHub did not answer (${message})` });
            }
        }
    }
    return { planned: result, walk };
}

export function renderWalk(walk: readonly WalkRow[], dryRun: boolean): string {
    return [
        `## Renovate review plan${dryRun ? ' (dry run)' : ''}`,
        '',
        ...(walk.length === 0
            ? ['No open Renovate pull requests.']
            : ['| Pull request | Decision |', '| --- | --- |', ...walk.map((row) => `| [${row.id}](${row.url}) | ${row.decision} |`)]),
        '',
    ].join('\n');
}
