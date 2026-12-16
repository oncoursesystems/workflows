import { cell } from '../jev/report.ts';
import { passes, type Need, type NeedStatus, type Verdict } from './approvals.ts';
import type { Build } from './builds.ts';

export type CheckOutput = { title: string; summary: string };

const REPORT_ONLY = 'This check is report-only. It blocks nothing.';
const PATHS_SHOWN = 5;

const logins = (owners: readonly string[]): string => owners.map((owner) => `\`${owner}\``).join(' or ');

function needText(need: Need): string {
    if (need.kind === 'any-dev') return 'One developer other than the author';
    const shown = need.paths.slice(0, PATHS_SHOWN).map((path) => `\`${path}\``).join(', ');
    const more = need.paths.length - PATHS_SHOWN;
    return `An owner (${logins(need.owners)}) of ${shown}${more > 0 ? ` and ${more} more` : ''}`;
}

function statusText(status: NeedStatus): string {
    switch (status.kind) {
        case 'met':
            return `Approved by \`${status.by}\``;
        case 'waiting':
            return 'Waiting';
        case 'no-other-owner':
            return 'Nobody can approve, because the author is the only owner';
    }
}

function approvalTitle(verdict: Verdict): string {
    if (passes(verdict)) return 'Would pass';
    const open = verdict.needs.filter(({ status }) => status.kind !== 'met');
    if (open.some(({ status }) => status.kind === 'no-other-owner')) return 'Would block: the author is the only owner';
    if (open.some(({ need }) => need.kind === 'owner')) return 'Would wait for an owner to approve';
    return 'Would wait for a developer to approve';
}

export function approvalOutput(verdict: Verdict): CheckOutput {
    const rows =
        verdict.needs.length === 0
            ? ['No approval is needed, because the risk is low and the author is on the trusted team.']
            : [
                  '| Approval needed | Status |',
                  '| --- | --- |',
                  ...verdict.needs.map(({ need, status }) => `| ${cell(needText(need))} | ${statusText(status)} |`),
              ];
    const title = approvalTitle(verdict);
    return { title, summary: [`## ${title}`, '', `Risk tier: ${verdict.tier}.`, '', ...rows, '', REPORT_ONLY, ''].join('\n') };
}

function buildsTitle(builds: readonly Build[]): string {
    const named = (state: Build['state']) => builds.filter((build) => build.state === state).map((build) => build.name);
    const failed = named('failed');
    if (failed.length > 0) return `Would block: ${failed.join(', ')} failed`;
    const running = named('running');
    if (running.length > 0) return `Would wait for ${running.join(', ')}`;
    return builds.length === 0 ? 'Would pass: no build ran' : 'Would pass';
}

export function buildsOutput(builds: readonly Build[]): CheckOutput {
    const rows =
        builds.length === 0
            ? ['No required build runs for the files in this pull request.']
            : ['| Build | Result |', '| --- | --- |', ...builds.map((build) => `| [${cell(build.name)}](${build.url}) | ${build.state} |`)];
    const title = buildsTitle(builds);
    return { title, summary: [`## ${title}`, '', ...rows, '', REPORT_ONLY, ''].join('\n') };
}
