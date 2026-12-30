import { z } from 'zod';

const Standard = z.object({
    guid: z.string().min(1),
    parent: z.string().nullable(),
    section: z.string(),
    label: z.string().nullable(),
    number: z.string().nullable(),
    text: z.string(),
});

export type Standard = z.infer<typeof Standard>;

export const CrosswalkInput = z
    .object({
        crosswalk: z.number().int().optional(),
        retired: z.array(Standard),
        current: z.array(Standard.extend({ selectable: z.boolean().default(true) })).min(1),
        unmatched: z.array(z.string()),
    })
    .superRefine(({ retired, unmatched }, context) => {
        const known = new Set(retired.map(({ guid }) => guid));
        for (const guid of unmatched) {
            if (!known.has(guid)) context.addIssue({ code: 'custom', path: ['unmatched'], message: `${guid} is not in retired` });
        }
    });

export type CrosswalkInput = z.infer<typeof CrosswalkInput>;

export type CurrentStandard = CrosswalkInput['current'][number];

const name = ({ label, number, text }: Standard): string => [label, number].filter(Boolean).concat(text).join(' | ');

export function ancestors(standard: Standard, byGuid: ReadonlyMap<string, Standard>): string[] {
    const path: string[] = [];
    const seen = new Set([standard.guid]);
    let parent = standard.parent === null ? undefined : byGuid.get(standard.parent);
    while (parent !== undefined && !seen.has(parent.guid)) {
        seen.add(parent.guid);
        path.unshift(name(parent));
        parent = parent.parent === null ? undefined : byGuid.get(parent.parent);
    }
    return path;
}

export type Numbered = { id: string; standard: Standard };

export const numbered = (prefix: string, standards: readonly Standard[]): Numbered[] =>
    standards.map((standard, index) => ({ id: `${prefix}${index + 1}`, standard }));

export function outline(standards: readonly Standard[], selectable: readonly Numbered[]): string {
    const byGuid = new Map(standards.map((standard) => [standard.guid, standard]));
    const idOf = new Map(selectable.map(({ id, standard }) => [standard.guid, id]));
    let section: string | undefined;
    return standards
        .flatMap((standard) => {
            const line = `${'  '.repeat(ancestors(standard, byGuid).length)}${idOf.get(standard.guid) ?? '-'}: ${name(standard)}`;
            if (standard.section === section) return [line];
            section = standard.section;
            return [`## ${section}`, line];
        })
        .join('\n');
}

export const byGuid = (standards: readonly Standard[]): Map<string, Standard> =>
    new Map(standards.map((standard) => [standard.guid, standard]));
