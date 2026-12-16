import { describe, expect, it } from 'vitest';
import { EMPTY_POLICY } from '../risk/policy.ts';
import { approversIn, decide, passes, type ApprovalInput } from './approvals.ts';
import { parseCodeowners } from './codeowners.ts';

const file = (path: string, previousPath?: string) => ({
    path,
    status: 'modified',
    additions: 1,
    deletions: 0,
    ...(previousPath === undefined ? {} : { previousPath }),
});

const input = (overrides: Partial<ApprovalInput>): ApprovalInput => ({
    tier: 'medium',
    author: 'Author',
    trustedAuthor: true,
    files: [file('src/grades/a.cs')],
    policy: { ...EMPTY_POLICY, minimumRisk: { high: ['src/auth/**', 'src/sso/**', 'deploy/**'] } },
    ownerRules: parseCodeowners('/src/grades/ @grader\n/src/auth/ @author @backup\n/src/sso/ @author'),
    approvers: [],
    ...overrides,
});
const statuses = (overrides: Partial<ApprovalInput>) => decide(input(overrides)).needs.map(({ status }) => status.kind);
const passing = (overrides: Partial<ApprovalInput>) => passes(decide(input(overrides)));

describe('low risk', () => {
    it('needs no approval from a trusted author', () => {
        expect(passing({ tier: 'low' })).toBe(true);
    });

    it('needs one developer when the author is not trusted', () => {
        expect(passing({ tier: 'low', trustedAuthor: false })).toBe(false);
        expect(passing({ tier: 'low', trustedAuthor: false, approvers: ['dev'] })).toBe(true);
    });
});

describe('medium risk', () => {
    it('needs one developer, who does not have to be an owner', () => {
        expect(passing({})).toBe(false);
        expect(passing({ approvers: ['dev'] })).toBe(true);
    });
});

describe('high risk', () => {
    it('needs one developer when nobody owns the files', () => {
        expect(passing({ tier: 'high', files: [file('deploy/a.yml')] })).toBe(false);
        expect(passing({ tier: 'high', files: [file('deploy/a.yml')], approvers: ['dev'] })).toBe(true);
    });

    it('needs an owner of the high-risk files, not any developer', () => {
        const files = [file('src/auth/login.cs')];
        expect(statuses({ tier: 'high', files, approvers: ['dev'] })).toEqual(['waiting']);
        expect(passing({ tier: 'high', files, approvers: ['dev', 'backup'] })).toBe(true);
    });

    it('does not ask the owners of files that are not high risk', () => {
        const files = [file('src/auth/login.cs'), file('src/grades/a.cs')];
        expect(passing({ tier: 'high', files, approvers: ['backup'] })).toBe(true);
    });

    it('asks every owner when no path made the change high risk', () => {
        expect(statuses({ tier: 'high', approvers: ['dev'] })).toEqual(['waiting']);
        expect(passing({ tier: 'high', approvers: ['grader'] })).toBe(true);
    });

    it('needs one owner from each area', () => {
        const files = [file('src/auth/login.cs'), file('src/sso/saml.cs')];
        expect(statuses({ tier: 'high', author: 'dev', files, approvers: ['backup'] })).toEqual(['met', 'waiting']);
        expect(passing({ tier: 'high', author: 'dev', files, approvers: ['author'] })).toBe(true);
    });

    it('accepts any developer when the author is the only owner', () => {
        const files = [file('src/sso/saml.cs')];
        expect(passing({ tier: 'high', files })).toBe(false);
        expect(passing({ tier: 'high', files, approvers: ['dev'] })).toBe(true);
    });

    it('still needs the other owner when the author is one of two', () => {
        const files = [file('src/sso/saml.cs'), file('src/auth/login.cs')];
        expect(statuses({ tier: 'high', files, approvers: ['dev'] })).toEqual(['met', 'waiting']);
        expect(passing({ tier: 'high', files, approvers: ['backup'] })).toBe(true);
    });

    it('counts the path a file was moved from', () => {
        const files = [file('src/grades/login.cs', 'src/auth/login.cs')];
        expect(statuses({ tier: 'high', files, approvers: ['dev'] })).toEqual(['waiting']);
    });
});

describe('approversIn', () => {
    const review = (login: string, state: string, isBot = false) => ({ login, state, isBot });

    it('keeps an approval when the same person comments later', () => {
        expect(approversIn([review('Dev', 'APPROVED'), review('Dev', 'COMMENTED')], 'author')).toEqual(['dev']);
    });

    it.each(['CHANGES_REQUESTED', 'DISMISSED'])('drops an approval that ends as %s', (state) => {
        expect(approversIn([review('dev', 'APPROVED'), review('dev', state)], 'author')).toEqual([]);
    });

    it('ignores bots and the author', () => {
        expect(approversIn([review('bot', 'APPROVED', true), review('Author', 'APPROVED')], 'author')).toEqual([]);
    });
});
