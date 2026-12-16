import type { AgentRequest, AgentStats, RunAgent } from '../review/agent.ts';
import type { CurrentStandard, Standard } from './standards.ts';

export const standard = (guid: string, fields: Partial<Standard> = {}): Standard => ({
    guid,
    parent: null,
    section: 'Grade 4',
    label: null,
    number: null,
    text: `Text of ${guid}`,
    ...fields,
});

export const current = (guid: string, fields: Partial<CurrentStandard> = {}): CurrentStandard => ({
    ...standard(guid),
    selectable: true,
    ...fields,
});

export const stats: AgentStats = { model: 'fake', billing: 'subscription', costUsd: 0.5, turns: 1, durationMs: 1, tools: {}, denied: [] };

export function fakeAgent(answer: (request: AgentRequest<unknown>) => unknown): { runAgent: RunAgent; requests: AgentRequest<unknown>[] } {
    const requests: AgentRequest<unknown>[] = [];
    const runAgent: RunAgent = async (request) => {
        requests.push(request as AgentRequest<unknown>);
        return { output: request.schema.parse(await answer(request as AgentRequest<unknown>)), stats };
    };
    return { runAgent, requests };
}
