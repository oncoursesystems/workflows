import { describe, expect, it } from 'vitest';
import { hasWriteAccess, type Octokit } from './client.ts';

describe('hasWriteAccess', () => {
    const octokit = (answer: () => Promise<unknown>) =>
        ({ rest: { repos: { getCollaboratorPermissionLevel: answer } } }) as unknown as Octokit;
    const repo = { owner: 'o', repo: 'r' };
    const level = (permission: string, role_name: string) => octokit(async () => ({ data: { permission, role_name } }));

    it('accepts a person who can write to the repository', async () => {
        expect(await hasWriteAccess(level('write', 'write'), repo, 'dev')).toBe(true);
        expect(await hasWriteAccess(level('write', 'maintain'), repo, 'dev')).toBe(true);
        expect(await hasWriteAccess(level('admin', 'admin'), repo, 'dev')).toBe(true);
    });

    it('refuses a person who can only read or triage', async () => {
        expect(await hasWriteAccess(level('read', 'triage'), repo, 'dev')).toBe(false);
        expect(await hasWriteAccess(level('read', 'read'), repo, 'dev')).toBe(false);
        expect(await hasWriteAccess(octokit(() => Promise.reject(Object.assign(new Error('Not Found'), { status: 404 }))), repo, 'x'))
            .toBe(false);
    });
});
