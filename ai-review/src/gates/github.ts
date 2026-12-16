import { fetchFile, fetchPullRequest, hasWriteAccess, type Octokit, type RepoRef } from '../github/client.ts';
import type { PullRequest } from '../github/pull-request.ts';
import { fetchLabels, tierFromLabels } from '../review/github.ts';
import { fetchPolicy } from '../risk/github.ts';
import { policyOf } from '../risk/policy.ts';
import { approversIn, decide, type Review, type Verdict } from './approvals.ts';
import type { WorkflowRun } from './builds.ts';
import { parseCodeowners, type OwnerRule } from './codeowners.ts';
import type { CheckOutput } from './report.ts';

const CODEOWNERS_PATH = '.github/CODEOWNERS';

async function teamMembers(octokit: Octokit, team: string): Promise<string[]> {
    const [org, slug] = team.split('/');
    if (!org || !slug) throw new Error(`expected org/team, got "${team}"`);
    const members = await octokit.paginate(octokit.rest.teams.listMembersInOrg, { org, team_slug: slug, per_page: 100 });
    return members.map((member) => member.login.toLowerCase());
}

async function expandTeams(octokit: Octokit, rules: readonly OwnerRule[]): Promise<OwnerRule[]> {
    const teams = [...new Set(rules.flatMap((rule) => rule.owners).filter((owner) => owner.includes('/')))];
    const members = new Map(await Promise.all(teams.map(async (team) => [team, await teamMembers(octokit, team)] as const)));
    return rules.map((rule) => ({ ...rule, owners: [...new Set(rule.owners.flatMap((owner) => members.get(owner) ?? [owner]))] }));
}

async function fetchOwnerRules(octokit: Octokit, repo: RepoRef, baseRef: string): Promise<OwnerRule[]> {
    const file = await fetchFile(octokit, repo, baseRef, CODEOWNERS_PATH);
    switch (file.kind) {
        case 'missing':
            return [];
        case 'unreadable':
            throw new Error(file.error);
        case 'found':
            return parseCodeowners(file.text);
    }
}

async function fetchApprovers(octokit: Octokit, repo: RepoRef, pr: PullRequest): Promise<string[]> {
    const reviews = await octokit.paginate(octokit.rest.pulls.listReviews, { ...repo, pull_number: pr.number, per_page: 100 });
    const approvers = approversIn(
        reviews.flatMap((review): Review[] =>
            review.user ? [{ login: review.user.login, isBot: review.user.type === 'Bot', state: review.state }] : [],
        ),
        pr.author,
    );
    const canWrite = await Promise.all(approvers.map((login) => hasWriteAccess(octokit, repo, login)));
    return approvers.filter((_, index) => canWrite[index]);
}

export type Clients = { repo: Octokit; members: Octokit };

export async function evaluateApprovals(
    clients: Clients,
    repo: RepoRef,
    number: number,
    policyPath: string,
): Promise<{ pr: PullRequest; verdict: Verdict }> {
    const pr = await fetchPullRequest(clients.repo, repo, number);
    const [labels, lookup, rules, approvers] = await Promise.all([
        fetchLabels(clients.repo, repo, number),
        fetchPolicy(clients.repo, repo, pr.baseRef, policyPath),
        fetchOwnerRules(clients.repo, repo, pr.baseRef),
        fetchApprovers(clients.repo, repo, pr),
    ]);
    const policy = policyOf(lookup);
    const [ownerRules, trusted]: [OwnerRule[], string[]] = await Promise.all([
        expandTeams(clients.members, rules),
        policy.trustedTeam === undefined ? [] : teamMembers(clients.members, policy.trustedTeam),
    ]);
    const verdict = decide({
        tier: tierFromLabels(labels),
        author: pr.author,
        trustedAuthor: trusted.includes(pr.author.toLowerCase()),
        files: pr.files,
        policy,
        ownerRules,
        approvers,
    });
    return { pr, verdict };
}

export async function fetchWorkflowRuns(octokit: Octokit, repo: RepoRef, headSha: string): Promise<WorkflowRun[]> {
    const runs = await octokit.paginate(octokit.rest.actions.listWorkflowRunsForRepo, {
        ...repo,
        head_sha: headSha,
        event: 'pull_request',
        per_page: 100,
    });
    return runs.map((run) => ({
        workflowId: run.workflow_id,
        name: run.name ?? run.path,
        runNumber: run.run_number,
        conclusion: run.conclusion,
        url: run.html_url,
    }));
}

export async function postReportOnlyCheck(octokit: Octokit, repo: RepoRef, name: string, headSha: string, output: CheckOutput) {
    await octokit.rest.checks.create({ ...repo, name, head_sha: headSha, status: 'completed', conclusion: 'neutral', output });
}
