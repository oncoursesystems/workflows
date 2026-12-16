import type { ChangedFile } from '../github/pull-request.ts';
import { globMatcher, type Policy } from '../risk/policy.ts';
import type { Tier } from '../risk/tier.ts';
import { ownersOf, type OwnerRule } from './codeowners.ts';

export type Review = { login: string; isBot: boolean; state: string };

export type Need =
    | { kind: 'any-dev' }
    | { kind: 'owner'; owners: string[]; paths: string[] }
    | { kind: 'author-owned'; paths: string[] };

export type NeedStatus = { kind: 'met'; by: string } | { kind: 'waiting' };

export type Verdict = { tier: Tier; needs: { need: Need; status: NeedStatus }[] };

export type ApprovalInput = {
    tier: Tier;
    author: string;
    trustedAuthor: boolean;
    files: readonly ChangedFile[];
    policy: Policy;
    /** Owners are user logins. Expand teams before this. */
    ownerRules: readonly OwnerRule[];
    approvers: readonly string[];
};

const DECISIVE = new Set(['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED']);

/** Takes reviews in the order GitHub lists them, oldest first. */
export function approversIn(reviews: readonly Review[], author: string): string[] {
    const latest = new Map<string, string>();
    for (const review of reviews) {
        const login = review.login.toLowerCase();
        if (review.isBot || login === author.toLowerCase() || !DECISIVE.has(review.state)) continue;
        latest.set(login, review.state);
    }
    return [...latest].filter(([, state]) => state === 'APPROVED').map(([login]) => login);
}

const pathsOf = (file: ChangedFile): string[] => (file.previousPath === undefined ? [file.path] : [file.path, file.previousPath]);

function ownerNeeds({ author, files, policy, ownerRules }: ApprovalInput): Need[] {
    const isHigh = globMatcher(policy.minimumRisk.high ?? []);
    const paths = files.flatMap(pathsOf);
    const highPaths = paths.filter(isHigh);
    const areas = new Map<string, { owners: string[]; paths: string[] }>();
    // Without a high path, the content of the change made it High, so every owned area in it counts.
    for (const path of highPaths.length > 0 ? highPaths : paths) {
        const owners = ownersOf(ownerRules, path).toSorted();
        if (owners.length === 0) continue;
        const key = owners.join(' ');
        const area = areas.get(key);
        if (area === undefined) areas.set(key, { owners, paths: [path] });
        else area.paths.push(path);
    }
    return [...areas.values()].map(({ owners, paths }): Need => {
        const others = owners.filter((owner) => owner !== author.toLowerCase());
        return others.length > 0 ? { kind: 'owner', owners: others, paths } : { kind: 'author-owned', paths };
    });
}

function needsFor(input: ApprovalInput): Need[] {
    switch (input.tier) {
        case 'low':
            return input.trustedAuthor ? [] : [{ kind: 'any-dev' }];
        case 'medium':
            return [{ kind: 'any-dev' }];
        case 'high': {
            const owners = ownerNeeds(input);
            return owners.length > 0 ? owners : [{ kind: 'any-dev' }];
        }
    }
}

function statusOf(need: Need, approvers: readonly string[]): NeedStatus {
    const by = need.kind === 'owner' ? approvers.find((login) => need.owners.includes(login)) : approvers[0];
    return by === undefined ? { kind: 'waiting' } : { kind: 'met', by };
}

export function decide(input: ApprovalInput): Verdict {
    return {
        tier: input.tier,
        needs: needsFor(input).map((need) => ({ need, status: statusOf(need, input.approvers) })),
    };
}

export const passes = (verdict: Verdict): boolean => verdict.needs.every(({ status }) => status.kind === 'met');
