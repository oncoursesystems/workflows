import { z } from 'zod';
import type { AgentReport } from '../review/review.ts';

export const VERDICTS = ['safe', 'needs-changes', 'blocked'] as const;
export type Verdict = (typeof VERDICTS)[number];

export const Impact = z.object({
    file: z.string().min(1).describe('Repository path of the code that must change'),
    line: z.number().int().positive().describe('Line in the current code'),
    problem: z.string().min(1).describe('What breaks there with the new version, in one or two sentences'),
    change: z.string().min(1).describe('The change it needs, as a short code snippet in a Markdown code block'),
});
export type Impact = z.infer<typeof Impact>;

export const NotableChange = z.object({
    change: z.string().min(1).describe('A change in the new version that can affect a project using the package'),
    affectsUs: z.boolean().describe('True only when code or configuration in this repository must change because of it'),
    evidence: z.string().min(1).describe('Where the repository uses what changed, as file:line, and why it does or does not need a change'),
});
export type NotableChange = z.infer<typeof NotableChange>;

export const CiFailure = z.object({
    causedByUpdate: z.boolean(),
    explanation: z.string().min(1).describe('What failed and why, in one or two sentences'),
});
export type CiFailure = z.infer<typeof CiFailure>;

export const Analysis = z.object({
    verdict: z.enum(VERDICTS),
    summary: z.string().min(1).describe('Two to four sentences for the reviewer: what the update changes and why the verdict holds'),
    notableChanges: z.array(NotableChange),
    impacts: z.array(Impact),
    ciFailure: CiFailure.nullable().describe('Only when CI failed, otherwise null'),
});
export type Analysis = z.infer<typeof Analysis>;

export const ImpactVote = z.object({ real: z.boolean(), reason: z.string().min(1) });
export type ImpactVote = z.infer<typeof ImpactVote>;

export type ReviewedImpact = Impact & { votes: ImpactVote[]; confirmed: boolean };

export const VERIFIERS_PER_IMPACT = 3;
export const VOTES_TO_CONFIRM = 2;
export const MAX_IMPACTS_CHECKED = 6;

export const confirmed = (votes: readonly ImpactVote[]): boolean => votes.filter((vote) => vote.real).length >= VOTES_TO_CONFIRM;

export type Final = { verdict: Verdict; note: string | null };

export function finalVerdict(analysis: Analysis, impacts: readonly ReviewedImpact[]): Final {
    const raised = analysis.impacts.length;
    const kept = impacts.filter((impact) => impact.confirmed).length;
    if (analysis.verdict === 'needs-changes' && kept === 0 && analysis.ciFailure?.causedByUpdate !== true) {
        return { verdict: 'safe', note: `Claude raised ${raised} place(s) to change, and none held up when checked.` };
    }
    const unchecked = raised - impacts.length;
    const dropped = impacts.length - kept;
    const notes = [
        dropped > 0 ? `${dropped} place(s) Claude raised did not hold up when checked and are left out.` : '',
        unchecked > 0 ? `${unchecked} more place(s) were not checked, because a review checks at most ${MAX_IMPACTS_CHECKED}.` : '',
    ].filter(Boolean);
    return { verdict: analysis.verdict, note: notes.length === 0 ? null : notes.join(' ') };
}

export type Route =
    | { kind: 'pins-only' }
    | { kind: 'jev-only'; breaking: number }
    | { kind: 'claude'; model: string; why: string };

export type ReviewResult =
    | { status: 'usage-limit'; error: string }
    | { status: 'failed'; error: string; agents: AgentReport[] }
    | {
          status: 'done';
          route: Route;
          verdict: Verdict;
          summary: string;
          note: string | null;
          notableChanges: NotableChange[];
          impacts: ReviewedImpact[];
          ciFailure: CiFailure | null;
          agents: AgentReport[];
      };

const AgentReportData = z.object({
    role: z.string(),
    model: z.string(),
    billing: z.enum(['subscription', 'api']),
    costUsd: z.number(),
    turns: z.number(),
    durationMs: z.number(),
    tools: z.record(z.string(), z.number()),
    denied: z.array(z.string()),
    limit: z.enum(['turns', 'budget']).exactOptional(),
}) satisfies z.ZodType<AgentReport>;

const RouteData = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('pins-only') }),
    z.object({ kind: z.literal('jev-only'), breaking: z.number() }),
    z.object({ kind: z.literal('claude'), model: z.string(), why: z.string() }),
]) satisfies z.ZodType<Route>;

export const ReviewResult = z.discriminatedUnion('status', [
    z.object({ status: z.literal('usage-limit'), error: z.string() }),
    z.object({ status: z.literal('failed'), error: z.string(), agents: z.array(AgentReportData) }),
    z.object({
        status: z.literal('done'),
        route: RouteData,
        verdict: z.enum(VERDICTS),
        summary: z.string(),
        note: z.string().nullable(),
        notableChanges: z.array(NotableChange),
        impacts: z.array(Impact.extend({ votes: z.array(ImpactVote), confirmed: z.boolean() })),
        ciFailure: CiFailure.nullable(),
        agents: z.array(AgentReportData),
    }),
]) satisfies z.ZodType<ReviewResult>;
