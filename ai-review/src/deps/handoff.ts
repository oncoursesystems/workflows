import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import type { ChangedFile } from '../github/pull-request.ts';
import { parseJson, sha256 } from '../sentry/handoff.ts';
import type { CiState } from './ci.ts';
import type { Upgrade } from './renovate-report.ts';
import type { ReviewKey } from './state.ts';

export const PLAN_FILE = 'plan.json';
export const RESULT_FILE = 'result.json';

export type FailedJob = { name: string; url: string; log: string | null };

export type PlannedReview = {
    id: string;
    repo: string;
    number: number;
    title: string;
    url: string;
    headSha: string;
    branch: string;
    body: string;
    upgrades: Upgrade[];
    ci: { state: CiState; failed: FailedJob[]; base: CiState };
    files: ChangedFile[];
    reason: string;
    key: ReviewKey;
};

const UpgradeData = z.object({
    depName: z.string(),
    datasource: z.string(),
    updateType: z.string(),
    from: z.string(),
    to: z.string(),
    packageFile: z.string(),
}) satisfies z.ZodType<Upgrade>;

const ChangedFileData = z.object({
    path: z.string(),
    previousPath: z.string().exactOptional(),
    status: z.string(),
    additions: z.number(),
    deletions: z.number(),
    patch: z.string().exactOptional(),
}) satisfies z.ZodType<ChangedFile>;

export const PlannedReview = z.object({
    id: z.string().regex(/^[\w.-]+\/[\w.-]+#\d+$/),
    repo: z.string(),
    number: z.number().int().positive(),
    title: z.string(),
    url: z.string(),
    headSha: z.string().regex(/^[0-9a-f]{40}$/),
    branch: z.string(),
    body: z.string(),
    upgrades: z.array(UpgradeData),
    ci: z.object({
        state: z.enum(['none', 'running', 'passed', 'failed']),
        failed: z.array(z.object({ name: z.string(), url: z.string(), log: z.string().nullable() })),
        base: z.enum(['none', 'running', 'passed', 'failed']),
    }),
    files: z.array(ChangedFileData),
    reason: z.string(),
    key: z.object({ upgradesKey: z.string(), ciFailed: z.boolean() }),
}) satisfies z.ZodType<PlannedReview>;

export type PlanKey = { id: string; slug: string; repository: string; sha: string };

export const reviewId = (repo: string, number: number): string => `${repo}#${number}`;

export const slugOf = (id: string): string => id.replace('/', '-').replace('#', '-');

export function encodePlan(planned: readonly PlannedReview[]): { bytes: Buffer; sha256: string; keys: PlanKey[] } {
    const bytes = Buffer.from(JSON.stringify(planned), 'utf8');
    return {
        bytes,
        sha256: sha256(bytes),
        keys: planned.map(({ id, repo, headSha }) => ({ id, slug: slugOf(id), repository: repo.split('/')[1] ?? repo, sha: headSha })),
    };
}

export function decodePlan(bytes: Uint8Array, expected: string): PlannedReview[] {
    const actual = sha256(bytes);
    if (actual !== expected.toLowerCase()) throw new Error(`the plan file has SHA-256 ${actual}, but the plan job wrote ${expected}`);
    return parseJson(Buffer.from(bytes).toString('utf8'), z.array(PlannedReview), 'the plan file');
}

export const readPlan = async (path: string, expected: string): Promise<PlannedReview[]> => decodePlan(await readFile(path), expected);

export function plannedReview(plan: readonly PlannedReview[], id: string): PlannedReview {
    const found = plan.find((planned) => planned.id === id);
    if (found === undefined) throw new Error(`the plan has no pull request ${id}`);
    return found;
}
