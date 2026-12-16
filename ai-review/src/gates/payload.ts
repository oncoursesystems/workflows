import { z } from 'zod';

const PullRequestEvent = z.object({ pull_request: z.object({ number: z.number(), head: z.object({ sha: z.string() }) }) });

const WorkflowRunEvent = z.object({
    workflow_run: z.object({
        event: z.string(),
        head_sha: z.string(),
        pull_requests: z.array(z.object({ number: z.number() })),
    }),
});

export type Target = { headSha: string; number: number | undefined };

/** The pull request that a pull_request, pull_request_review or workflow_run event is about. */
export function targetOf(payload: unknown): Target | undefined {
    const direct = PullRequestEvent.safeParse(payload);
    if (direct.success) return { headSha: direct.data.pull_request.head.sha, number: direct.data.pull_request.number };
    const run = WorkflowRunEvent.safeParse(payload);
    if (!run.success || run.data.workflow_run.event !== 'pull_request') return undefined;
    const { head_sha, pull_requests } = run.data.workflow_run;
    return { headSha: head_sha, number: pull_requests[0]?.number };
}
