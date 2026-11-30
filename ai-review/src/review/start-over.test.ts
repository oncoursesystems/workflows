import { describe, expect, it } from 'vitest';
import type { Octokit } from '../github/client.ts';
import { renderFailed, renderRoundLimit, renderSummary } from './report.ts';
import { canStartOver, START_OVER_BOX, startOverRequest, untick } from './start-over.ts';

const state = { reviewedSha: 'abcdef1234567890', round: 3 };
const summary = renderSummary({
    repo: 'o/r',
    result: { tier: 'medium', findings: [], candidates: 0, agents: [], costUsd: 0, durationMs: 0 },
    state,
    inline: [],
    outsideDiff: [],
    scope: 'the whole pull request',
});
const tick = (body: string) => body.replace('- [ ] ', '- [x] ');

const edit = (overrides: Record<string, unknown> = {}) => ({
    action: 'edited',
    issue: { number: 2819, pull_request: { url: 'https://api.github.com/repos/o/r/pulls/2819' } },
    comment: { id: 42, body: tick(summary), user: { login: 'oc-bot-ross[bot]', type: 'Bot' } },
    changes: { body: { from: summary } },
    sender: { login: 'dev', type: 'User' },
    ...overrides,
});

describe('the start-over box', () => {
    it.each([
        ['a finished review', summary],
        ['a failed review', renderFailed(state, 'boom', undefined)],
        ['a review that hit the round limit', renderRoundLimit(state)],
    ])('ends the summary of %s', (_, body) => {
        expect(body).toContain(`\n${START_OVER_BOX}`);
    });

    it('starts the pull request over when a person ticks it', () => {
        expect(startOverRequest(edit())).toEqual({ number: 2819, commentId: 42, body: tick(summary), sender: 'dev' });
    });

    it('unticks the box and keeps the rest of the summary', () => {
        expect(untick(tick(summary))).toBe(summary);
    });

    it.each([
        ['the box was already ticked', { changes: { body: { from: tick(summary) } } }],
        ['the box is not ticked', { comment: { id: 42, body: summary, user: { type: 'Bot' } } }],
        ['a person wrote the comment', { comment: { id: 42, body: tick(summary), user: { type: 'User' } } }],
        ['the comment is not the summary', { comment: { id: 42, body: tick(START_OVER_BOX), user: { type: 'Bot' } } }],
        ['the comment is on an issue', { issue: { number: 2819 } }],
        ['the comment was created, not edited', { action: 'created' }],
        ['a bot ticked it', { sender: { login: 'oc-bot-ross[bot]', type: 'Bot' } }],
    ])('does nothing when %s', (_, overrides) => {
        expect(startOverRequest(edit(overrides))).toBeUndefined();
    });
});

describe('canStartOver', () => {
    const octokit = (answer: () => Promise<unknown>) =>
        ({ rest: { repos: { getCollaboratorPermissionLevel: answer } } }) as unknown as Octokit;
    const repo = { owner: 'o', repo: 'r' };
    const level = (permission: string, role_name: string) => octokit(async () => ({ data: { permission, role_name } }));

    it('lets a person who can write to the repository start over', async () => {
        expect(await canStartOver(level('write', 'write'), repo, 'dev')).toBe(true);
        expect(await canStartOver(level('write', 'maintain'), repo, 'dev')).toBe(true);
        expect(await canStartOver(level('admin', 'admin'), repo, 'dev')).toBe(true);
    });

    it('refuses a person who can only read or triage', async () => {
        expect(await canStartOver(level('read', 'triage'), repo, 'dev')).toBe(false);
        expect(await canStartOver(level('read', 'read'), repo, 'dev')).toBe(false);
        expect(await canStartOver(octokit(() => Promise.reject(Object.assign(new Error('Not Found'), { status: 404 }))), repo, 'x'))
            .toBe(false);
    });
});
