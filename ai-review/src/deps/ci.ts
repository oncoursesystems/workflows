export type CheckState = 'pending' | 'passed' | 'failed' | 'neutral';

export type Check = { name: string; state: CheckState; url: string; jobId?: number };

export type CiState = 'none' | 'running' | 'passed' | 'failed';

export type Ci = { state: CiState; failed: Check[] };

const IGNORED_CHECKS = new Set(['renovate-review', 'ai-review', 'risk-tier']);
// Renovate's timing statuses stay pending by design. renovate/artifacts still counts, because it fails when the lockfile update failed.
const IGNORED_STATUSES = new Set(['renovate/stability-days', 'renovate/merge-confidence']);

export const CI_WAIT_MINUTES = 60;
export const NO_CI_WAIT_MINUTES = 10;

export type CheckRun = {
    id: number;
    name: string;
    status: string;
    conclusion: string | null;
    html_url: string | null;
    app: { slug?: string } | null;
};

export type CommitStatus = { id: number; context: string; state: string; target_url: string | null };

const FAILED_CONCLUSIONS = new Set(['failure', 'timed_out', 'startup_failure']);
const PASSED_CONCLUSIONS = new Set(['success', 'skipped', 'neutral']);

function runState(run: CheckRun): CheckState {
    if (run.status !== 'completed') return 'pending';
    if (run.conclusion !== null && FAILED_CONCLUSIONS.has(run.conclusion)) return 'failed';
    if (run.conclusion !== null && PASSED_CONCLUSIONS.has(run.conclusion)) return 'passed';
    return 'neutral';
}

const statusState = (state: string): CheckState =>
    state === 'pending' ? 'pending' : state === 'success' ? 'passed' : state === 'failure' || state === 'error' ? 'failed' : 'neutral';

const latestByName = <T extends { id: number }>(items: readonly T[], name: (item: T) => string): T[] => {
    const latest = new Map<string, T>();
    for (const item of items) {
        const kept = latest.get(name(item));
        if (kept === undefined || item.id > kept.id) latest.set(name(item), item);
    }
    return [...latest.values()];
};

export function checksOf(runs: readonly CheckRun[], statuses: readonly CommitStatus[]): Check[] {
    const fromRuns = latestByName(runs, (run) => run.name)
        .filter((run) => !IGNORED_CHECKS.has(run.name))
        .map((run): Check => ({
            name: run.name,
            state: runState(run),
            url: run.html_url ?? '',
            ...(run.app?.slug === 'github-actions' ? { jobId: run.id } : {}),
        }));
    const fromStatuses = latestByName(statuses, (status) => status.context)
        .filter((status) => !IGNORED_STATUSES.has(status.context))
        .map((status): Check => ({ name: status.context, state: statusState(status.state), url: status.target_url ?? '' }));
    return [...fromRuns, ...fromStatuses];
}

export function summarize(checks: readonly Check[]): Ci {
    const failed = checks.filter((check) => check.state === 'failed');
    if (failed.length > 0) return { state: 'failed', failed };
    if (checks.length === 0) return { state: 'none', failed: [] };
    if (checks.some((check) => check.state === 'pending')) return { state: 'running', failed: [] };
    return { state: 'passed', failed: [] };
}

export function ciSettled(state: CiState, headAgeMinutes: number): boolean {
    if (state === 'running') return headAgeMinutes >= CI_WAIT_MINUTES;
    if (state === 'none') return headAgeMinutes >= NO_CI_WAIT_MINUTES;
    return true;
}
