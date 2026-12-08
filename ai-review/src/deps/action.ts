import { access, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as core from '@actions/core';
import { context, getOctokit } from '@actions/github';
import { DEFAULT_JEV_MODEL } from '../jev/transport.ts';
import { runAgent, runAgentWithApiFallback } from '../review/agent.ts';
import { apiToken, readFederation } from '../review/federation.ts';
import { agentEnv, CLAUDE_AUTH_VARIABLE } from '../sentry/env.ts';
import { readJson } from '../sentry/handoff.ts';
import { ReviewResult } from './analysis.ts';
import { encodePlan, PLAN_FILE, plannedReview, readPlan, RESULT_FILE, slugOf } from './handoff.ts';
import { latestReport } from './github.ts';
import { askBreaking } from './jev.ts';
import { DEFAULT_LIMIT, plan, renderWalk } from './plan.ts';
import { publish } from './publish.ts';
import { reviewItem } from './review.ts';

const resultFolder = (id: string): string => `renovate-review-result-${slugOf(id)}`;

const readPlanInput = () => readPlan(core.getInput('plan-file', { required: true }), core.getInput('plan-sha256', { required: true }));

export const listInput = (text: string): string[] =>
    text
        .split(/[\s,]+/)
        .map((entry) => entry.trim())
        .filter(Boolean);

function repositoriesInput(): string[] {
    const parsed: unknown = JSON.parse(core.getInput('repositories', { required: true }));
    if (!Array.isArray(parsed) || !parsed.every((name) => typeof name === 'string')) throw new Error('repositories must be a JSON array of names');
    return parsed;
}

async function planCommand(): Promise<void> {
    const limitText = core.getInput('limit');
    const limit = limitText === '' ? DEFAULT_LIMIT : Number(limitText);
    if (!Number.isInteger(limit) || limit < 0) throw new Error(`limit must be a whole number, got "${limitText}"`);
    const only = listInput(core.getInput('only'));
    const artifacts = getOctokit(core.getInput('artifacts-token', { required: true }));
    const owner = core.getInput('owner') || context.repo.owner;
    const result = await plan({
        octokit: getOctokit(core.getInput('github-token', { required: true })),
        report: (name) => latestReport(artifacts, context.repo, owner, name),
        owner,
        repositories: repositoriesInput(),
        limit,
        now: new Date(),
        log: (message) => core.warning(message),
        ...(only.length === 0 ? {} : { only: new Set(only) }),
    });
    const table = renderWalk(result.walk, core.getInput('dry-run') === 'true');
    core.info(table);
    await core.summary.addRaw(table).write();
    const encoded = encodePlan(result.planned);
    const dir = core.getInput('plan-dir', { required: true });
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, PLAN_FILE), encoded.bytes);
    core.setOutput('plan-sha256', encoded.sha256);
    core.setOutput('items', JSON.stringify(encoded.keys));
    core.setOutput('count', String(encoded.keys.length));
}

async function reviewCommand(): Promise<void> {
    const item = plannedReview(await readPlanInput(), core.getInput('item-id', { required: true }));
    const token = process.env[CLAUDE_AUTH_VARIABLE] ?? '';
    if (token === '') throw new Error(`${CLAUDE_AUTH_VARIABLE} is not set`);
    core.setSecret(token);
    const apiKey = core.getInput('typesafe-api-key', { required: true });
    core.setSecret(apiKey);
    const federation = readFederation();
    const result = await reviewItem(item, {
        cwd: process.env['GITHUB_WORKSPACE'] ?? process.cwd(),
        runAgent:
            federation === undefined
                ? runAgent
                : runAgentWithApiFallback({ apiOnly: core.getInput('api-only') === 'true', apiToken: () => apiToken(federation) }),
        env: agentEnv(process.env),
        allowedDomains: listInput(core.getInput('allowed-domains')),
        askJev: () => askBreaking(item, { apiKey, model: core.getInput('jev-model') || DEFAULT_JEV_MODEL }),
    });
    const text = JSON.stringify(result);
    if (text.includes(token) || text.includes(apiKey)) throw new Error('the review output holds a secret, so it is not kept');
    const out = join(core.getInput('out-dir', { required: true }), resultFolder(item.id));
    await mkdir(out, { recursive: true });
    await writeFile(join(out, RESULT_FILE), text);
    if (result.status === 'done') core.info(`${item.id}: ${result.verdict} (${result.route.kind})`);
    else if (result.status === 'usage-limit') core.warning(`${item.id}: ${result.error}`);
    else core.warning(`${item.id}: the review failed: ${result.error}`);
}

async function publishCommand(): Promise<void> {
    const octokit = getOctokit(core.getInput('bot-token', { required: true }));
    const dryRun = core.getInput('dry-run') === 'true';
    const dir = core.getInput('results-dir', { required: true });
    const sections: string[] = [];
    let failures = 0;
    for (const item of await readPlanInput()) {
        const path = join(dir, resultFolder(item.id), RESULT_FILE);
        try {
            const exists = await access(path).then(() => true, () => false);
            const published = await publish(octokit, item, exists ? await readJson(path, ReviewResult) : undefined, dryRun);
            if (published.kind === 'skipped') sections.push(`### ${item.id}\n\nNot published, because ${published.reason}.`);
            else if (published.kind === 'dry-run') sections.push(`### ${item.id} (dry run)\n\n${published.body}`);
            else sections.push(`### ${item.id}\n\nPosted on ${item.url}.`);
        } catch (error) {
            failures++;
            core.error(`${item.id}: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    const summary = ['## Renovate review results', '', ...(sections.length === 0 ? ['No reviews.'] : sections), ''].join('\n\n');
    core.info(summary);
    await core.summary.addRaw(summary).write();
    if (failures > 0) core.setFailed(`${failures} review(s) failed to publish.`);
}

const COMMANDS: Record<string, () => Promise<void>> = { plan: planCommand, review: reviewCommand, publish: publishCommand };

const command = COMMANDS[core.getInput('command', { required: true })];
if (command === undefined) core.setFailed(`unknown command ${core.getInput('command')}; expected one of ${Object.keys(COMMANDS).join(', ')}`);
else command().catch((error: unknown) => core.setFailed(error instanceof Error ? error.message : String(error)));
