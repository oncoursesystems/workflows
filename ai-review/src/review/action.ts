import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as core from '@actions/core';
import { context, getOctokit } from '@actions/github';
import { fetchPullRequest, parsePullRequestNumber, type Octokit } from '../github/client.ts';
import { runAgent, runAgentWithApiFallback, UsageLimitError } from './agent.ts';
import { postCheck } from './github.ts';
import { recordName, reviewRecord, type RecordedOutcome } from './record.ts';
import { renderAgentLog } from './report.ts';
import { ReviewFailedError } from './review.ts';
import { runReview, startsOver } from './run.ts';
import { canStartOver, startOverRequest, untick, type StartOverRequest } from './start-over.ts';
import { ANTHROPIC_AUDIENCE, exchangeIdentityToken, type Federation } from './wif.ts';

function readFederation(): Federation | undefined {
    const federation = {
        ruleId: core.getInput('anthropic-federation-rule-id'),
        organizationId: core.getInput('anthropic-organization-id'),
        serviceAccountId: core.getInput('anthropic-service-account-id'),
        workspaceId: core.getInput('anthropic-workspace-id'),
    };
    return Object.values(federation).every((value) => value !== '') ? federation : undefined;
}

async function apiToken(federation: Federation): Promise<string> {
    const token = await exchangeIdentityToken(federation, await core.getIDToken(ANTHROPIC_AUDIENCE));
    core.setSecret(token);
    core.info('Switched to the Claude API through workload identity federation.');
    return token;
}

async function acceptStartOver(octokit: Octokit, checksOctokit: Octokit): Promise<StartOverRequest | undefined> {
    const request = startOverRequest(context.payload);
    if (request === undefined) {
        core.info('The comment edit does not tick the start-over box in the AI review summary.');
        return undefined;
    }
    await octokit.rest.issues.updateComment({ ...context.repo, comment_id: request.commentId, body: untick(request.body) });
    if (!(await canStartOver(checksOctokit, context.repo, request.sender))) {
        core.notice(`${request.sender} ticked the start-over box but cannot write to the repository, so the review did not start over.`);
        return undefined;
    }
    return request;
}

async function run(): Promise<void> {
    const checksOctokit = getOctokit(core.getInput('github-token', { required: true }));
    const botToken = core.getInput('bot-token');
    const octokit = botToken === '' ? checksOctokit : getOctokit(botToken);
    const startOver = context.eventName === 'issue_comment' ? await acceptStartOver(octokit, checksOctokit) : undefined;
    if (context.eventName === 'issue_comment' && startOver === undefined) return;

    const input = core.getInput('pull-request');
    const eventNumber = context.payload.pull_request?.number ?? startOver?.number;
    if (eventNumber === undefined && input === '') {
        core.setFailed(`ai-review needs a pull_request event or the pull-request input, and got ${context.eventName} without it.`);
        return;
    }
    const number = eventNumber ?? parsePullRequestNumber(input);
    const fresh = startOver !== undefined || startsOver(context.eventName, core.getInput('start-over'));
    const federation = readFederation();
    const apiOnly = core.getInput('api-only') === 'true';
    if (apiOnly && federation === undefined) {
        core.setFailed('api-only needs the anthropic-federation-rule-id, -organization-id, -service-account-id and -workspace-id inputs.');
        return;
    }

    try {
        const outcome = await runReview({
            octokit,
            checksOctokit,
            repo: context.repo,
            number,
            cwd: process.env['GITHUB_WORKSPACE'] ?? process.cwd(),
            fresh,
            awaitRiskTier: context.eventName === 'pull_request',
            publish: true,
            runAgent: federation === undefined ? runAgent : runAgentWithApiFallback({ apiOnly, apiToken: () => apiToken(federation) }),
        });
        core.info(`#${number}: ${outcome.kind}`);
        if (outcome.kind === 'reviewed') {
            const agentLog = renderAgentLog(outcome.result.agents);
            core.info(agentLog);
            await core.summary.addRaw(outcome.summary).addCodeBlock(agentLog).write();
            await keepRecord(outcome);
        }
        if (outcome.kind === 'failed') {
            const agentLog = renderAgentLog(outcome.error.agents);
            core.info(agentLog);
            await core.summary.addCodeBlock(agentLog).write();
            await keepRecord(outcome);
            await reportFailure(checksOctokit, outcome.pr.headSha, outcome.error);
        }
    } catch (error) {
        const pr = await fetchPullRequest(checksOctokit, context.repo, number);
        await reportFailure(checksOctokit, pr.headSha, error);
    }
}

async function keepRecord(outcome: RecordedOutcome): Promise<void> {
    const dir = join(process.env['RUNNER_TEMP'] ?? tmpdir(), 'ai-review-record');
    const name = recordName(outcome);
    const path = join(dir, `${name}.json`);
    await mkdir(dir, { recursive: true });
    await writeFile(path, JSON.stringify(reviewRecord(outcome, new Date()), null, 2));
    core.setOutput('record', path);
    core.setOutput('record-name', name);
}

async function reportFailure(octokit: Octokit, headSha: string, error: unknown): Promise<void> {
    const message = error instanceof Error ? error.message : String(error);
    const cause = error instanceof ReviewFailedError ? error.cause : error;
    if (cause instanceof UsageLimitError) {
        await postCheck(octokit, context.repo, headSha, 'Claude usage limit', `The AI review did not run: ${message}`);
        core.warning(message);
        return;
    }
    await postCheck(octokit, context.repo, headSha, 'The review failed', `The AI review did not finish: ${message}`);
    core.setFailed(message);
}

void run();
