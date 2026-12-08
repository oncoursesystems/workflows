import type { Octokit, RepoRef } from '../github/client.ts';
import type { ChangedFile } from '../github/pull-request.ts';
import { checksOf, type Check, type CheckRun, type CommitStatus } from './ci.ts';
import { isLockfile } from './notes.ts';
import { prsInReport, reportFromZip, type RenovatePr } from './renovate-report.ts';
import { SUMMARY_MARKER } from './state.ts';

export const RENOVATE_BRANCH_PREFIX = 'renovate/';
export const CHECK_NAME = 'renovate-review';

export type OpenPr = { number: number; title: string; body: string; url: string; headSha: string; baseSha: string; branch: string };

export async function openRenovatePrs(octokit: Octokit, repo: RepoRef): Promise<OpenPr[]> {
    const prs = await octokit.paginate(octokit.rest.pulls.list, { ...repo, state: 'open', per_page: 100 });
    return prs
        .filter((pr) => !pr.draft && pr.head.ref.startsWith(RENOVATE_BRANCH_PREFIX))
        .map((pr) => ({ number: pr.number, title: pr.title, body: pr.body ?? '', url: pr.html_url, headSha: pr.head.sha, baseSha: pr.base.sha, branch: pr.head.ref }))
        .sort((a, b) => a.number - b.number);
}

export async function headSha(octokit: Octokit, repo: RepoRef, number: number): Promise<string> {
    const { data } = await octokit.rest.pulls.get({ ...repo, pull_number: number });
    return data.head.sha;
}

export async function fetchChecks(octokit: Octokit, repo: RepoRef, sha: string): Promise<Check[]> {
    const [runs, combined] = await Promise.all([
        octokit.paginate(octokit.rest.checks.listForRef, { ...repo, ref: sha, per_page: 100 }),
        octokit.rest.repos.getCombinedStatusForRef({ ...repo, ref: sha, per_page: 100 }),
    ]);
    return checksOf(runs as CheckRun[], combined.data.statuses as CommitStatus[]);
}

export async function commitAgeMinutes(octokit: Octokit, repo: RepoRef, sha: string, now: Date): Promise<number> {
    const { data } = await octokit.rest.repos.getCommit({ ...repo, ref: sha });
    const date = data.commit.committer?.date ?? data.commit.author?.date;
    return date === undefined ? Number.POSITIVE_INFINITY : (now.getTime() - Date.parse(date)) / 60_000;
}

export async function changedFiles(octokit: Octokit, repo: RepoRef, number: number): Promise<ChangedFile[]> {
    const files = await octokit.paginate(octokit.rest.pulls.listFiles, { ...repo, pull_number: number, per_page: 100 });
    return files.map((file): ChangedFile => ({
        path: file.filename,
        ...(file.previous_filename === undefined ? {} : { previousPath: file.previous_filename }),
        status: file.status,
        additions: file.additions,
        deletions: file.deletions,
        ...(file.patch === undefined || isLockfile(file.filename) ? {} : { patch: file.patch }),
    }));
}

const LOG_TAIL_LINES = 60;
const LOG_TAIL_CHARS = 12_000;
const ERROR_WINDOWS = 8;
const LINES_BEFORE_ERROR = 15;
const LINES_AFTER_ERROR = 3;
const ANSI = /\x1b\[[0-9;]*m/g;
const TIMESTAMP = /^\d{4}-\d\d-\d\dT[\d:.]+Z /;
const RUNNER_COMMAND = /##\[[a-z-]+\]/g;
const ERROR_LINE = /\b(?:error|failed|failure|exception)\b/i;

// A failed job's own error is often far above the end of the log, under cleanup output, so the excerpt takes the
// lines around the first error lines and then the tail.
export function logExcerpt(text: string, tailLines = LOG_TAIL_LINES, chars = LOG_TAIL_CHARS): string {
    const lines = text.split('\n').map((line) => line.replace(TIMESTAMP, '').replaceAll(ANSI, '').replaceAll(RUNNER_COMMAND, ''));
    const keep = new Set<number>();
    const errors = lines.flatMap((line, index) => (ERROR_LINE.test(line) ? [index] : [])).slice(0, ERROR_WINDOWS);
    for (const index of errors) {
        for (let at = Math.max(0, index - LINES_BEFORE_ERROR); at <= Math.min(lines.length - 1, index + LINES_AFTER_ERROR); at++) keep.add(at);
    }
    for (let at = Math.max(0, lines.length - tailLines); at < lines.length; at++) keep.add(at);
    const kept = [...keep].sort((a, b) => a - b);
    const parts: string[] = [];
    kept.forEach((at, position) => {
        if (position > 0 && at !== (kept[position - 1] ?? at) + 1) parts.push('[...]');
        parts.push(lines[at] ?? '');
    });
    const excerpt = parts.join('\n');
    return excerpt.length > chars ? `${excerpt.slice(0, chars)}\n[log excerpt truncated]` : excerpt;
}

export async function jobLog(octokit: Octokit, repo: RepoRef, jobId: number): Promise<string | null> {
    try {
        const { data } = await octokit.rest.actions.downloadJobLogsForWorkflowRun({ ...repo, job_id: jobId });
        return logExcerpt(String(data));
    } catch {
        return null;
    }
}

export type Summary = { id: number; body: string };

export type BotComment = { id: number; body: string };

export async function botComments(octokit: Octokit, repo: RepoRef, number: number): Promise<BotComment[]> {
    const comments = await octokit.paginate(octokit.rest.issues.listComments, { ...repo, issue_number: number, per_page: 100 });
    return comments.flatMap((comment) => (comment.user?.type === 'Bot' && comment.body !== undefined ? [{ id: comment.id, body: comment.body }] : []));
}

export const summaryIn = (comments: readonly BotComment[]): Summary | undefined => comments.find((comment) => comment.body.startsWith(SUMMARY_MARKER));

export const ARTIFACTS_STATUS = 'renovate/artifacts';

export const artifactProblemIn = (comments: readonly BotComment[]): string | null =>
    comments.find((comment) => comment.body.includes('Artifact update problem'))?.body.slice(0, LOG_TAIL_CHARS) ?? null;

export async function findSummary(octokit: Octokit, repo: RepoRef, number: number): Promise<Summary | undefined> {
    return summaryIn(await botComments(octokit, repo, number));
}

export async function upsertSummary(octokit: Octokit, repo: RepoRef, number: number, existing: Summary | undefined, body: string) {
    if (existing === undefined) await octokit.rest.issues.createComment({ ...repo, issue_number: number, body });
    else if (existing.body !== body) await octokit.rest.issues.updateComment({ ...repo, comment_id: existing.id, body });
}

const CHECK_SUMMARY_LIMIT = 65_000;

export async function postCheck(octokit: Octokit, repo: RepoRef, sha: string, title: string, summary: string) {
    await octokit.rest.checks.create({
        ...repo,
        name: CHECK_NAME,
        head_sha: sha,
        status: 'completed',
        conclusion: 'neutral',
        output: { title, summary: summary.slice(0, CHECK_SUMMARY_LIMIT) },
    });
}

export const reportArtifactName = (repo: string): string => `renovate-report-${repo}`;

export async function latestReport(octokit: Octokit, store: RepoRef, owner: string, repo: string): Promise<Map<number, RenovatePr> | undefined> {
    const { data } = await octokit.rest.actions.listArtifactsForRepo({ ...store, name: reportArtifactName(repo), per_page: 100 });
    const newest = data.artifacts
        .filter((artifact) => !artifact.expired)
        .sort((a, b) => Date.parse(b.created_at ?? '') - Date.parse(a.created_at ?? ''))[0];
    if (newest === undefined) return undefined;
    const zip = await octokit.rest.actions.downloadArtifact({ ...store, artifact_id: newest.id, archive_format: 'zip' });
    return prsInReport(reportFromZip(new Uint8Array(zip.data as ArrayBuffer)), `${owner}/${repo}`);
}
