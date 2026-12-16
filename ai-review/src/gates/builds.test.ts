import { describe, expect, it } from 'vitest';
import { requiredBuilds, type WorkflowRun } from './builds.ts';

const run = (name: string, conclusion: string | null, overrides: Partial<WorkflowRun> = {}): WorkflowRun => ({
    workflowId: name.length,
    name,
    runNumber: 1,
    conclusion,
    url: `https://example.com/${name}`,
    ...overrides,
});
const states = (runs: WorkflowRun[], notRequired: string[] = []) =>
    requiredBuilds(runs, notRequired).map((build) => `${build.name}: ${build.state}`);

describe('requiredBuilds', () => {
    it.each([
        ['success', 'passed'],
        ['skipped', 'passed'],
        ['neutral', 'passed'],
        ['failure', 'failed'],
        ['cancelled', 'failed'],
        ['timed_out', 'failed'],
        [null, 'running'],
    ])('reads the conclusion %s as %s', (conclusion, state) => {
        expect(states([run('web-ci', conclusion)])).toEqual([`web-ci: ${state}`]);
    });

    it('leaves out the workflows that are not required', () => {
        expect(states([run('ai-review', 'failure'), run('ci', 'success')], ['ai-review'])).toEqual(['ci: passed']);
    });

    it('uses the newest run of each workflow', () => {
        const runs = [run('ci', 'success', { runNumber: 8 }), run('ci', 'cancelled', { runNumber: 7 })];
        expect(states(runs)).toEqual(['ci: passed']);
    });

    it('is empty when no build ran', () => {
        expect(states([])).toEqual([]);
    });
});
