import { fetchPullRequest, type Octokit, type RepoRef } from '../github/client.ts';
import type { ChangedFile, PullRequest } from '../github/pull-request.ts';
import type { Tier } from '../risk/tier.ts';
import type { RunAgent } from './agent.ts';
import type { ReviewedFinding } from './finding.ts';
import {
    fetchLabels,
    fetchRules,
    filesSince,
    findSummary,
    postCheck,
    postedFingerprints,
    postInline,
    tierFromLabels,
    upsertSummary,
    waitForRiskTier,
    type Summary,
} from './github.ts';
import { checkTitle, inlineBody, renderFailed, renderRoundLimit, renderRunning, renderSummary } from './report.ts';
import { review, ReviewFailedError, type ReviewResult } from './review.ts';
import { fingerprint, planRound, readState, rightSideLines, type ReviewState } from './state.ts';

export type RunOptions = {
    octokit: Octokit;
    checksOctokit: Octokit;
    repo: RepoRef;
    number: number;
    cwd: string;
    fresh: boolean;
    awaitRiskTier: boolean;
    publish: boolean;
    runAgent: RunAgent;
};

export type Scope = { kind: 'full'; reason?: string } | { kind: 'since'; fromSha: string; files: ChangedFile[] };

export type RunOutcome =
    | { kind: 'draft' }
    | { kind: 'dependency-update'; branch: string }
    | { kind: 'up-to-date'; sha: string }
    | { kind: 'round-limit'; state: ReviewState }
    | {
          kind: 'reviewed';
          pr: PullRequest;
          scope: string;
          result: ReviewResult;
          state: ReviewState;
          inline: ReviewedFinding[];
          outsideDiff: ReviewedFinding[];
          summary: string;
      }
    | { kind: 'failed'; pr: PullRequest; scope: string; state: ReviewState; tier: Tier; error: ReviewFailedError };

// Renovate pull requests get renovate-review instead, and Dependabot runs cannot read the secrets.
export const DEPENDENCY_BRANCH_PREFIXES = ['renovate/', 'dependabot/'] as const;

export const isDependencyUpdate = (headRef: string): boolean => DEPENDENCY_BRANCH_PREFIXES.some((prefix) => headRef.startsWith(prefix));

export const startsOver = (eventName: string, startOverInput: string): boolean =>
    eventName === 'workflow_dispatch' && startOverInput !== 'false';

export function describeScope(scope: Scope): string {
    if (scope.kind === 'since') return `the changes since \`${scope.fromSha.slice(0, 7)}\``;
    return scope.reason === undefined ? 'the whole pull request' : `the whole pull request, because ${scope.reason}`;
}

async function chooseScope(options: RunOptions, pr: PullRequest, previous: ReviewState | undefined, reason?: string): Promise<Scope> {
    if (previous === undefined) return reason === undefined ? { kind: 'full' } : { kind: 'full', reason };
    const changed = await filesSince(options.octokit, options.repo, previous.reviewedSha, pr.headSha);
    if (changed === undefined) return { kind: 'full' };
    const ownPaths = new Set(pr.files.map((file) => file.path));
    return { kind: 'since', fromSha: previous.reviewedSha, files: changed.filter((file) => ownPaths.has(file.path)) };
}

function splitInline(findings: readonly ReviewedFinding[], pr: PullRequest) {
    const important = findings.filter((finding) => finding.placement === 'inline');
    const linesByFile = new Map(pr.files.map((file) => [file.path, rightSideLines(file.patch)]));
    const inDiff = (finding: ReviewedFinding) => linesByFile.get(finding.file)?.has(finding.line) ?? false;
    return { inline: important.filter(inDiff), outsideDiff: important.filter((finding) => !inDiff(finding)) };
}

export async function runReview(options: RunOptions): Promise<RunOutcome> {
    const { octokit, repo, number } = options;
    const pr = await fetchPullRequest(octokit, repo, number);
    if (pr.draft) return { kind: 'draft' };
    if (isDependencyUpdate(pr.headRef)) return { kind: 'dependency-update', branch: pr.headRef };

    const existing: Summary | undefined = await findSummary(octokit, repo, number);
    const tierSettled = options.awaitRiskTier ? await waitForRiskTier(options.checksOctokit, repo, pr.headSha) : true;
    const tier = tierFromLabels(await fetchLabels(octokit, repo, number));
    const plan = planRound(options.fresh ? undefined : readState(existing?.body), pr.headSha, tier);
    if (plan.kind === 'up-to-date') return { kind: 'up-to-date', sha: pr.headSha };
    if (plan.kind === 'round-limit') {
        if (options.publish) await upsertSummary(octokit, repo, number, existing, renderRoundLimit(plan.state));
        return { kind: 'round-limit', state: plan.state };
    }

    const { previous } = plan;
    const scope = await chooseScope(options, pr, previous, plan.restartReason);
    if (scope.kind === 'since' && scope.files.length === 0) return { kind: 'up-to-date', sha: pr.headSha };
    const state: ReviewState = { reviewedSha: pr.headSha, round: (previous?.round ?? 0) + 1, tier };
    const notes = tierSettled
        ? []
        : [`The \`risk-tier\` check had not finished, so this review used the \`risk:${tier}\` label as it was.`];
    const summaryComment = options.publish
        ? await upsertSummary(octokit, repo, number, existing, renderRunning(state, describeScope(scope), previous))
        : existing;
    let result: ReviewResult;
    try {
        const rules = await fetchRules(octokit, repo, pr.baseRef);
        result = await review(
            {
                pr,
                tier,
                files: scope.kind === 'full' ? pr.files : scope.files,
                scope: describeScope(scope),
                rules,
                cwd: options.cwd,
            },
            options.runAgent,
        );
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (options.publish) await upsertSummary(octokit, repo, number, summaryComment, renderFailed(state, message, previous));
        if (error instanceof ReviewFailedError) return { kind: 'failed', pr, scope: describeScope(scope), state, tier, error };
        throw error;
    }

    const { inline, outsideDiff } = splitInline(result.findings, pr);
    const summary = renderSummary({ repo: pr.repo, result, state, inline, outsideDiff, scope: describeScope(scope), notes });
    const outcome: RunOutcome = { kind: 'reviewed', pr, scope: describeScope(scope), result, state, inline, outsideDiff, summary };
    if (!options.publish) return outcome;

    const posted = await postedFingerprints(octokit, repo, number);
    const fresh = inline.filter((finding) => !posted.has(fingerprint(finding)));
    await postInline(
        octokit,
        repo,
        number,
        pr.headSha,
        fresh.map((finding) => ({ path: finding.file, line: finding.line, body: inlineBody(finding) })),
    );
    await upsertSummary(octokit, repo, number, summaryComment, summary);
    const minor = result.findings.filter((finding) => finding.placement === 'minor').length;
    const stopped = result.agents.filter((agent) => agent.limit !== undefined).length;
    await postCheck(options.checksOctokit, repo, pr.headSha, checkTitle(inline.length + outsideDiff.length, minor, stopped), summary);
    return outcome;
}
