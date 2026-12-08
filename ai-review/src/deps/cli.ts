import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { getOctokit } from '@actions/github';
import { parsePullRequestRef, parseRepo } from '../github/client.ts';
import { DEFAULT_JEV_MODEL } from '../jev/transport.ts';
import { runAgent } from '../review/agent.ts';
import { agentEnv } from '../sentry/env.ts';
import { latestReport } from './github.ts';
import { askBreaking } from './jev.ts';
import { plan } from './plan.ts';
import { commentFor } from './publish.ts';
import { prsInReport } from './renovate-report.ts';
import { reviewItem } from './review.ts';
import { reviewId } from './handoff.ts';

const USAGE =
    'npm run deps -- --pr owner/repo#number --dir <checkout at the pull request head> [--store owner/repo | --report renovate-report.json] [--domains a.com,b.com]';

const { values } = parseArgs({
    options: {
        pr: { type: 'string' },
        dir: { type: 'string' },
        store: { type: 'string', default: 'oncoursesystems/renovate-config' },
        report: { type: 'string' },
        domains: { type: 'string', default: 'github.com,raw.githubusercontent.com' },
    },
});
if (values.pr === undefined || values.dir === undefined) {
    console.error(USAGE);
    process.exit(2);
}
const token = process.env['GITHUB_TOKEN'];
if (token === undefined) {
    console.error('Set GITHUB_TOKEN, for example GITHUB_TOKEN=$(gh auth token).');
    process.exit(2);
}

const ref = parsePullRequestRef(values.pr);
const octokit = getOctokit(token);
const store = parseRepo(values.store);
const reportFile = values.report;
const fullName = `${ref.repo.owner}/${ref.repo.repo}`;
const { planned, walk } = await plan({
    octokit,
    report: async (name) =>
        reportFile === undefined ? latestReport(octokit, store, ref.repo.owner, name) : prsInReport(JSON.parse(await readFile(reportFile, 'utf8')), fullName),
    owner: ref.repo.owner,
    repositories: [ref.repo.repo],
    limit: 1,
    now: new Date(),
    log: console.warn,
    only: new Set([reviewId(fullName, ref.number)]),
});
console.log(walk);
const item = planned[0];
if (item === undefined) process.exit(1);

const jevKey = process.env['TYPESAFE_AI_KEY'];
const result = await reviewItem(item, {
    cwd: values.dir,
    runAgent,
    env: agentEnv(process.env),
    allowedDomains: values.domains.split(',').filter(Boolean),
    askJev: async () =>
        jevKey === undefined ? { ok: false, error: 'TYPESAFE_AI_KEY is not set' } : askBreaking(item, { apiKey: jevKey, model: DEFAULT_JEV_MODEL }),
});
console.log(JSON.stringify(result, null, 2));
if (result.status !== 'usage-limit') console.log(`\n${commentFor(item, result)}`);
