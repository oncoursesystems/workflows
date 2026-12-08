import type { Octokit } from '../github/client.ts';
import { parseRepo } from '../github/client.ts';
import type { ReviewResult } from './analysis.ts';
import { findSummary, headSha, postCheck, upsertSummary } from './github.ts';
import type { PlannedReview } from './handoff.ts';
import { checkTitle, renderFailed, renderSummary } from './render.ts';
import type { ReviewState } from './state.ts';

export type Published =
    | { kind: 'posted'; body: string }
    | { kind: 'dry-run'; body: string }
    | { kind: 'skipped'; reason: string };

export function commentFor(item: PlannedReview, result: Exclude<ReviewResult, { status: 'usage-limit' }>): string {
    const state: ReviewState = { ...item.key, outcome: result.status === 'done' ? 'reviewed' : 'failed', sha: item.headSha };
    return result.status === 'done' ? renderSummary(item, result, state) : renderFailed(item, result.error, state);
}

export async function publish(octokit: Octokit, item: PlannedReview, result: ReviewResult | undefined, dryRun: boolean): Promise<Published> {
    if (result === undefined) return { kind: 'skipped', reason: 'the review job left no result' };
    if (result.status === 'usage-limit') return { kind: 'skipped', reason: `Claude hit a usage limit (${result.error}), so the next run tries again` };
    const body = commentFor(item, result);
    if (dryRun) return { kind: 'dry-run', body };
    const repo = parseRepo(item.repo);
    if ((await headSha(octokit, repo, item.number)) !== item.headSha) {
        return { kind: 'skipped', reason: 'the pull request moved to a new commit, so the next run reviews that one' };
    }
    await upsertSummary(octokit, repo, item.number, await findSummary(octokit, repo, item.number), body);
    await postCheck(octokit, repo, item.headSha, checkTitle(result), body);
    return { kind: 'posted', body };
}
