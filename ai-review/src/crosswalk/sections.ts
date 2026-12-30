import { tmpdir } from 'node:os';
import { z } from 'zod';
import type { AgentStats, RunAgent } from '../review/agent.ts';
import type { CurrentStandard, Standard } from './standards.ts';

const SYSTEM_PROMPT = `You line up the sections of two editions of a set of education standards. A section is a course or a grade band.

For each retired section, list every current section that could hold the replacement of one of its standards: the same course, also under a new name, the same grade, and every grade band that includes the grade. Copy the section names exactly. List only plausible sections, usually one to three.`;

const Sections = z.object({ sections: z.array(z.object({ retired: z.string(), current: z.array(z.string()) })) });

const namesOf = (standards: readonly Standard[]): string[] => [...new Set(standards.map(({ section }) => section))];

export type SectionMap = ReadonlyMap<string, readonly CurrentStandard[]>;

export async function alignSections(
    retired: readonly Standard[],
    current: readonly CurrentStandard[],
    { runAgent, model }: { runAgent: RunAgent; model: string },
): Promise<{ sections: SectionMap; agents: AgentStats[] }> {
    const currentNames = new Set(namesOf(current));
    const retiredNames = namesOf(retired);
    const agents: AgentStats[] = [];
    const aligned = new Map<string, string[]>();
    for (const name of retiredNames) aligned.set(name, currentNames.has(name) ? [name] : []);
    if (currentNames.size === 1) {
        for (const name of retiredNames) aligned.set(name, [...currentNames]);
    } else if (retiredNames.length > 0) {
        const { output, stats } = await runAgent({
            model,
            systemPrompt: SYSTEM_PROMPT,
            prompt: `<retired_sections>\n${retiredNames.join('\n')}\n</retired_sections>\n\n<current_sections>\n${[...currentNames].join('\n')}\n</current_sections>`,
            schema: Sections,
            cwd: tmpdir(),
            effort: 'low',
            maxTurns: 4,
            maxBudgetUsd: 1,
            tools: [],
            allowedTools: [],
        });
        agents.push(stats);
        for (const { retired: name, current: names } of output.sections) {
            const sameName = aligned.get(name);
            if (sameName === undefined) continue;
            aligned.set(name, [...new Set([...sameName, ...names.filter((candidate) => currentNames.has(candidate))])]);
        }
    }
    const sections = new Map(
        [...aligned].map(([name, names]) => [name, current.filter(({ section }) => names.includes(section))] as const),
    );
    return { sections, agents };
}
