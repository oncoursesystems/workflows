import type { NotableChange, ReviewedImpact, ReviewResult, Route, Verdict } from './analysis.ts';
import type { PlannedReview } from './handoff.ts';
import { renderState, SUMMARY_MARKER, type ReviewState } from './state.ts';

type Done = Extract<ReviewResult, { status: 'done' }>;

const HEADINGS: Record<Verdict, string> = {
    safe: '✅ Safe to merge',
    'needs-changes': '🛠️ Needs changes',
    blocked: '⛔ Blocked',
};

export const CHECK_TITLES: Record<Verdict, string> = {
    safe: 'Safe to merge',
    'needs-changes': 'Needs changes',
    blocked: 'Blocked',
};

const ZERO_WIDTH_JOINER = '\u{200d}';
const ZERO_WIDTH_SPACE = '\u{200b}';

const RUNNER_COMMAND = /##\[[a-z-]+\]/g;
const CODE = /(```[\s\S]*?```|`[^`\n]*`)/;

// GitHub sends no notification for a mention inside code, so package names such as @types/node stay as they are there.
export function neutralize(text: string): string {
    return text
        .replaceAll(RUNNER_COMMAND, '')
        .replaceAll('<!--', `<${ZERO_WIDTH_JOINER}!--`)
        .split(CODE)
        .map((part, index) => (index % 2 === 1 ? part : part.replaceAll(/@(?=[A-Za-z0-9])/g, `@${ZERO_WIDTH_SPACE}`)))
        .join('');
}

const blobLink = (item: PlannedReview, file: string, line: number): string =>
    `[\`${file}:${line}\`](https://github.com/${item.repo}/blob/${item.headSha}/${encodeURI(file)}#L${line})`;

function upgradesTable(item: PlannedReview): string {
    if (item.upgrades.length === 0) return '';
    return [
        '| Package | Change | Type |',
        '| --- | --- | --- |',
        ...item.upgrades.map((upgrade) => `| \`${upgrade.depName}\` | \`${upgrade.from}\` → \`${upgrade.to}\` | ${upgrade.updateType} |`),
    ].join('\n');
}

function impactsSection(item: PlannedReview, impacts: readonly ReviewedImpact[]): string {
    const kept = impacts.filter((impact) => impact.confirmed);
    if (kept.length === 0) return '';
    return [
        '### What needs changing',
        ...kept.map((impact) => `${blobLink(item, impact.file, impact.line)}: ${neutralize(impact.problem)}\n\n${neutralize(impact.change)}`),
    ].join('\n\n');
}

const changeLine = (change: NotableChange): string => `- **${neutralize(change.change)}** ${neutralize(change.evidence)}`;

function changesSection(changes: readonly NotableChange[]): string {
    const affecting = changes.filter((change) => change.affectsUs);
    const others = changes.filter((change) => !change.affectsUs);
    return [
        affecting.length === 0 ? '' : ['### Changes that need action here', ...affecting.map(changeLine)].join('\n'),
        others.length === 0
            ? ''
            : [`<details><summary>${others.length} other change(s) checked that need no action</summary>`, '', ...others.map(changeLine), '', '</details>'].join('\n'),
    ]
        .filter(Boolean)
        .join('\n\n');
}

function ciSection(item: PlannedReview, result: Done): string {
    if (result.ciFailure !== null) {
        const cause = result.ciFailure.causedByUpdate ? 'The update caused it.' : 'The update did not cause it.';
        return `### CI\n\n${neutralize(result.ciFailure.explanation)} ${cause}`;
    }
    if (item.ci.state === 'failed') return `### CI\n\n${item.ci.failed.map((job) => `[${job.name}](${job.url})`).join(', ')} failed.`;
    return '';
}

const routeLine = (route: Route, impacts: number): string => {
    switch (route.kind) {
        case 'pins-only':
            return 'No AI ran, because the update only pins versions.';
        case 'jev-only':
            return `Jev triaged the release notes (breaking change: ${route.breaking.toFixed(2)}), so Claude did not run.`;
        case 'claude':
            return [`\`${route.model}\` reviewed it. ${route.why}`, impacts === 0 ? '' : 'Three reviewers checked each place to change, and a place stays when 2 of them agree.'].filter(Boolean).join(' ');
    }
};

const costText = (usd: number): string => (usd > 0 && usd < 0.01 ? 'under $0.01' : `$${usd.toFixed(2)}`);

function detailsSection(item: PlannedReview, result: Done): string {
    const agents = result.agents.map(
        (agent) =>
            `| ${agent.role} | \`${agent.model}\` | ${agent.billing} | ${agent.turns}${agent.limit === undefined ? '' : ` (stopped: ${agent.limit})`} | ${costText(agent.costUsd)} |`,
    );
    const dropped = result.impacts.filter((impact) => !impact.confirmed);
    return [
        '<details><summary>How this was reviewed</summary>',
        '',
        `Reviewed commit \`${item.headSha.slice(0, 7)}\` (${item.reason}). ${routeLine(result.route, result.impacts.length)}`,
        ...(agents.length === 0 ? [] : ['', '| Agent | Model | Billing | Turns | Cost |', '| --- | --- | --- | --- | --- |', ...agents]),
        ...(dropped.length === 0
            ? []
            : [
                  '',
                  'Places that did not hold up:',
                  ...dropped.map(
                      (impact) =>
                          `- \`${impact.file}:${impact.line}\` ${neutralize(impact.problem)} (${impact.votes.filter((vote) => vote.real).length} of ${impact.votes.length} agreed)`,
                  ),
              ]),
        '',
        '</details>',
    ].join('\n');
}

export function renderSummary(item: PlannedReview, result: Done, state: ReviewState): string {
    return [
        SUMMARY_MARKER,
        `## Renovate review: ${HEADINGS[result.verdict]}`,
        neutralize(result.summary),
        result.note === null ? '' : `_${neutralize(result.note)}_`,
        upgradesTable(item),
        impactsSection(item, result.impacts),
        changesSection(result.notableChanges),
        ciSection(item, result),
        detailsSection(item, result),
        renderState(state),
    ]
        .filter(Boolean)
        .join('\n\n');
}

export function renderFailed(item: PlannedReview, error: string, state: ReviewState): string {
    return [
        SUMMARY_MARKER,
        '## Renovate review: ⚠️ The review failed',
        `The review of \`${item.headSha.slice(0, 7)}\` did not finish: ${neutralize(error)}`,
        'The next run tries again.',
        upgradesTable(item),
        renderState(state),
    ]
        .filter(Boolean)
        .join('\n\n');
}

export const checkTitle = (result: ReviewResult): string => (result.status === 'done' ? CHECK_TITLES[result.verdict] : 'The review failed');
