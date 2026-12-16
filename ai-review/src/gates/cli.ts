import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { getOctokit } from '@actions/github';
import { parsePullRequestRef } from '../github/client.ts';
import { DEFAULT_POLICY_PATH } from '../risk/github.ts';
import { requiredBuilds } from './builds.ts';
import { evaluateApprovals, fetchWorkflowRuns } from './github.ts';
import { approvalOutput, buildsOutput } from './report.ts';

const USAGE = `Usage: npm run gates -- <owner/repo#number | pull request URL> [options]

Prints what the approval-policy and ci-required checks say about a pull request. Posts nothing.

  --not-required <name>  workflow that ci-required leaves out, repeatable
  --policy-path <path>   policy path on the base branch (default ${DEFAULT_POLICY_PATH})

Reads GH_TOKEN (or \`gh auth token\`). The token must be able to read the org's teams.`;

const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
        'not-required': { type: 'string', multiple: true, default: [] },
        'policy-path': { type: 'string', default: DEFAULT_POLICY_PATH },
        help: { type: 'boolean', default: false },
    },
});
const [target, ...extra] = positionals;
if (values.help || target === undefined || extra.length > 0) {
    console.log(USAGE);
    process.exit(values.help ? 0 : 2);
}

const { repo, number } = parsePullRequestRef(target);
const octokit = getOctokit(process.env['GH_TOKEN'] || execFileSync('gh', ['auth', 'token'], { encoding: 'utf8' }).trim());
const { pr, verdict } = await evaluateApprovals({ repo: octokit, members: octokit }, repo, number, values['policy-path']);
const builds = requiredBuilds(await fetchWorkflowRuns(octokit, repo, pr.headSha), values['not-required']);
console.log(`# approval-policy\n\n${approvalOutput(verdict).summary}\n# ci-required\n\n${buildsOutput(builds).summary}`);
