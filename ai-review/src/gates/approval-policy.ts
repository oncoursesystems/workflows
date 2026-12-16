import * as core from '@actions/core';
import { context, getOctokit } from '@actions/github';
import { parsePullRequestNumber } from '../github/client.ts';
import { DEFAULT_POLICY_PATH } from '../risk/github.ts';
import { evaluateApprovals, postReportOnlyCheck } from './github.ts';
import { targetOf } from './payload.ts';
import { approvalOutput } from './report.ts';

async function run(): Promise<void> {
    const input = core.getInput('pull-request');
    const number = input === '' ? targetOf(context.payload)?.number : parsePullRequestNumber(input);
    if (number === undefined) {
        core.info(`This ${context.eventName} event names no open pull request, so there is nothing to check.`);
        return;
    }
    const clients = {
        repo: getOctokit(core.getInput('github-token', { required: true })),
        members: getOctokit(core.getInput('members-token', { required: true })),
    };
    const { pr, verdict } = await evaluateApprovals(clients, context.repo, number, core.getInput('policy-path') || DEFAULT_POLICY_PATH);
    if (pr.draft) {
        core.info(`#${number} is a draft, so it is not checked.`);
        return;
    }
    const output = approvalOutput(verdict);
    await postReportOnlyCheck(clients.repo, context.repo, 'approval-policy', pr.headSha, output);
    await core.summary.addRaw(output.summary).write();
    core.info(`#${number}: ${output.title}`);
}

run().catch((error: unknown) => core.setFailed(error instanceof Error ? error.message : String(error)));
