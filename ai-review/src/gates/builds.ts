export type WorkflowRun = {
    workflowId: number;
    name: string;
    runNumber: number;
    conclusion: string | null;
    url: string;
};

export type Build = { name: string; url: string; state: 'passed' | 'failed' | 'running' };

const PASSING = new Set(['success', 'skipped', 'neutral']);

const stateOf = ({ conclusion }: WorkflowRun): Build['state'] =>
    conclusion === null ? 'running' : PASSING.has(conclusion) ? 'passed' : 'failed';

export function requiredBuilds(runs: readonly WorkflowRun[], notRequired: readonly string[]): Build[] {
    const latest = new Map<number, WorkflowRun>();
    for (const run of runs) {
        if (notRequired.includes(run.name)) continue;
        const seen = latest.get(run.workflowId);
        if (seen === undefined || run.runNumber > seen.runNumber) latest.set(run.workflowId, run);
    }
    return [...latest.values()]
        .map((run): Build => ({ name: run.name, url: run.url, state: stateOf(run) }))
        .toSorted((a, b) => a.name.localeCompare(b.name));
}
