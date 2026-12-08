import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AgentError, SessionLimitError, UsageLimitError, type AgentRequest, type AgentRun, type RunAgent } from '../review/agent.ts';
import { MODELS } from '../review/plan.ts';
import type { RepoRules } from '../review/prompts.ts';
import type { AgentReport } from '../review/review.ts';
import {
    Analysis,
    confirmed,
    finalVerdict,
    ImpactVote,
    MAX_IMPACTS_CHECKED,
    VERIFIERS_PER_IMPACT,
    type ReviewedImpact,
    type ReviewResult,
    type Route,
} from './analysis.ts';
import type { PlannedReview } from './handoff.ts';
import type { JevTriage } from './jev.ts';
import { analystPrompt, analystSystemPrompt, verifierPrompt, verifierSystemPrompt } from './prompts.ts';

export const JEV_SAFE_BELOW = 0.2;
// Haiku dropped real peer-range and missing-type breaks that CI had already shown, so the verifiers run on Sonnet.
export const VERIFIER_MODEL = MODELS.sonnet;
export const ANALYST_MAX_TURNS = 120;
export const ANALYST_BUDGET_USD = 8;
export const VERIFIER_MAX_TURNS = 25;
export const VERIFIER_BUDGET_USD = 1;

const PIN_UPDATES = new Set(['pin', 'pinDigest']);
const GIT_COMMANDS = ['Bash(git log:*)', 'Bash(git show:*)', 'Bash(git diff:*)', 'Bash(git blame:*)'];

export async function chooseRoute(item: PlannedReview, askJev: () => Promise<JevTriage>): Promise<Route> {
    if (item.upgrades.length > 0 && item.upgrades.every((upgrade) => PIN_UPDATES.has(upgrade.updateType))) return { kind: 'pins-only' };
    if (item.upgrades.some((upgrade) => upgrade.updateType === 'major')) return { kind: 'claude', model: MODELS.opus, why: 'It is a major update.' };
    if (item.ci.state === 'failed') return { kind: 'claude', model: MODELS.sonnet, why: 'CI failed.' };
    const jev = await askJev();
    if (!jev.ok) return { kind: 'claude', model: MODELS.sonnet, why: `Jev could not answer (${jev.error}).` };
    if (jev.breaking >= JEV_SAFE_BELOW) {
        return { kind: 'claude', model: MODELS.sonnet, why: `Jev rates a breaking change at ${jev.breaking.toFixed(2)}.` };
    }
    return { kind: 'jev-only', breaking: jev.breaking };
}

export async function readRules(cwd: string): Promise<RepoRules> {
    const read = (name: string) => readFile(join(cwd, name), 'utf8').catch(() => undefined);
    const [claudeMd, reviewMd] = await Promise.all([read('CLAUDE.md'), read('REVIEW.md')]);
    return { ...(claudeMd === undefined ? {} : { claudeMd }), ...(reviewMd === undefined ? {} : { reviewMd }) };
}

export type ReviewContext = {
    cwd: string;
    runAgent: RunAgent;
    env: Readonly<Record<string, string>>;
    allowedDomains: readonly string[];
    askJev: () => Promise<JevTriage>;
};

const PINS_SUMMARY = 'The update only pins versions or digests that the repository already uses, so nothing changes at runtime.';

const jevSummary = (breaking: number): string =>
    `Jev found no breaking change in the release notes (${breaking.toFixed(2)}), and CI did not fail.`;

export async function reviewItem(item: PlannedReview, context: ReviewContext): Promise<ReviewResult> {
    const route = await chooseRoute(item, context.askJev);
    const quick = (summary: string): ReviewResult => ({
        status: 'done',
        route,
        verdict: 'safe',
        summary,
        note: null,
        notableChanges: [],
        impacts: [],
        ciFailure: null,
        agents: [],
    });
    if (route.kind === 'pins-only') return quick(PINS_SUMMARY);
    if (route.kind === 'jev-only') return quick(jevSummary(route.breaking));

    const agents: AgentReport[] = [];
    const rules = await readRules(context.cwd);
    const run = async <T>(role: string, request: AgentRequest<T>): Promise<AgentRun<T> | undefined> => {
        try {
            const result = await context.runAgent({ ...request, env: context.env });
            agents.push({ role, ...result.stats });
            return result;
        } catch (error) {
            if (error instanceof SessionLimitError) {
                agents.push({ role, ...error.stats, limit: error.limit });
                return undefined;
            }
            if (error instanceof AgentError) agents.push({ role, ...error.stats });
            throw error;
        }
    };

    try {
        const analyst = await run('analyst', {
            model: route.model,
            systemPrompt: analystSystemPrompt(rules, context.allowedDomains),
            prompt: analystPrompt(item),
            schema: Analysis,
            cwd: context.cwd,
            effort: 'high',
            maxTurns: ANALYST_MAX_TURNS,
            maxBudgetUsd: ANALYST_BUDGET_USD,
            tools: ['Read', 'Grep', 'Glob', 'Bash', ...(context.allowedDomains.length > 0 ? ['WebFetch'] : [])],
            allowedTools: [...GIT_COMMANDS, ...context.allowedDomains.map((domain) => `WebFetch(domain:${domain})`)],
        });
        if (analyst === undefined) {
            return { status: 'failed', error: 'Claude ran out of turns or budget before it finished the review.', agents };
        }
        const analysis = analyst.output;
        const impacts: ReviewedImpact[] = [];
        for (const impact of analysis.impacts.slice(0, MAX_IMPACTS_CHECKED)) {
            const runs = await Promise.all(
                    Array.from({ length: VERIFIERS_PER_IMPACT }, () =>
                        run(`verifier: ${impact.file}:${impact.line}`, {
                            model: VERIFIER_MODEL,
                            systemPrompt: verifierSystemPrompt(rules),
                            prompt: verifierPrompt(item, impact),
                            schema: ImpactVote,
                            cwd: context.cwd,
                            effort: 'medium',
                            maxTurns: VERIFIER_MAX_TURNS,
                            maxBudgetUsd: VERIFIER_BUDGET_USD,
                            tools: ['Read', 'Grep', 'Glob', 'Bash'],
                            allowedTools: GIT_COMMANDS,
                        }),
                    ),
                );
            const votes = runs.flatMap((vote) => (vote === undefined ? [] : [vote.output]));
            impacts.push({ ...impact, votes, confirmed: confirmed(votes) });
        }
        const { verdict, note } = finalVerdict(analysis, impacts);
        return {
            status: 'done',
            route,
            verdict,
            summary: analysis.summary,
            note,
            notableChanges: analysis.notableChanges,
            impacts,
            ciFailure: analysis.ciFailure,
            agents,
        };
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (error instanceof UsageLimitError) return { status: 'usage-limit', error: message };
        return { status: 'failed', error: message, agents };
    }
}
