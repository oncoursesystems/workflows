import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Upgrade } from './renovate-report.ts';

export const SUMMARY_MARKER = '<!-- renovate-review:summary -->';

export type ReviewKey = { upgradesKey: string; ciFailed: boolean };

const ReviewState = z.object({
    upgradesKey: z.string().min(1),
    ciFailed: z.boolean(),
    outcome: z.enum(['reviewed', 'failed']),
    sha: z.string().min(1),
});
export type ReviewState = z.infer<typeof ReviewState>;

export function upgradesKey(upgrades: readonly Upgrade[]): string {
    const lines = upgrades.map((upgrade) => `${upgrade.packageFile}:${upgrade.depName}:${upgrade.from}->${upgrade.to}`).sort();
    return createHash('sha256').update(lines.join('\n')).digest('hex').slice(0, 16);
}

export function reviewReason(previous: ReviewState | undefined, current: ReviewKey): string | undefined {
    if (previous === undefined) return 'first review';
    if (previous.upgradesKey !== current.upgradesKey) return 'the versions changed';
    if (previous.outcome === 'failed') return 'the last review failed';
    if (!previous.ciFailed && current.ciFailed) return 'CI started failing';
    return undefined;
}

const STATE_PATTERN = /<!-- renovate-review:state (\{.*?\}) -->/;

export function readState(body: string | undefined): ReviewState | undefined {
    const match = body?.match(STATE_PATTERN);
    if (match?.[1] === undefined) return undefined;
    try {
        const parsed = ReviewState.safeParse(JSON.parse(match[1]));
        return parsed.success ? parsed.data : undefined;
    } catch {
        return undefined;
    }
}

export const renderState = (state: ReviewState): string => `<!-- renovate-review:state ${JSON.stringify(state)} -->`;
