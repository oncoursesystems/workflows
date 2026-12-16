import { describe, expect, it } from 'vitest';
import { targetOf } from './payload.ts';

const workflowRun = (event: string, pull_requests: { number: number }[]) => ({ workflow_run: { event, head_sha: 'abc', pull_requests } });

describe('targetOf', () => {
    it('reads a pull request or review event', () => {
        expect(targetOf({ pull_request: { number: 7, head: { sha: 'abc' } } })).toEqual({ headSha: 'abc', number: 7 });
    });

    it('reads the pull request a finished workflow ran for', () => {
        expect(targetOf(workflowRun('pull_request', [{ number: 7 }]))).toEqual({ headSha: 'abc', number: 7 });
    });

    it('has no number when the pull request is already closed', () => {
        expect(targetOf(workflowRun('pull_request', []))).toEqual({ headSha: 'abc', number: undefined });
    });

    it('ignores a workflow that ran for a push', () => {
        expect(targetOf(workflowRun('push', []))).toBeUndefined();
    });
});
