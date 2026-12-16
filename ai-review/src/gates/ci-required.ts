import * as core from '@actions/core';
import { context, getOctokit } from '@actions/github';
import { requiredBuilds } from './builds.ts';
import { fetchWorkflowRuns, postReportOnlyCheck } from './github.ts';
import { targetOf } from './payload.ts';
import { buildsOutput } from './report.ts';

async function run(): Promise<void> {
    const target = targetOf(context.payload);
    if (target === undefined) {
        core.info(`This ${context.eventName} event is not about a pull request, so there is nothing to check.`);
        return;
    }
    const octokit = getOctokit(core.getInput('github-token', { required: true }));
    const notRequired = [context.workflow, ...core.getMultilineInput('not-required')];
    const builds = requiredBuilds(await fetchWorkflowRuns(octokit, context.repo, target.headSha), notRequired);
    const output = buildsOutput(builds);
    await postReportOnlyCheck(octokit, context.repo, 'ci-required', target.headSha, output);
    await core.summary.addRaw(output.summary).write();
    core.info(`${target.headSha}: ${output.title}`);
}

run().catch((error: unknown) => core.setFailed(error instanceof Error ? error.message : String(error)));
