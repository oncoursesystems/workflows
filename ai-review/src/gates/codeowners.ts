import picomatch from 'picomatch';

export type OwnerRule = { pattern: string; matches: (path: string) => boolean; owners: string[] };

const OPTIONS = { dot: true, nobrace: true, nobracket: true, noextglob: true, nonegate: true };

function globsFor(pattern: string): string[] {
    const anchored = pattern.slice(0, -1).includes('/');
    const body = pattern.replace(/^\//, '');
    const glob = anchored ? body : `**/${body}`;
    if (glob.endsWith('/')) return [`${glob}**`];
    // GitHub matches `docs/*` against the files directly in docs, and `docs` against everything under it.
    return glob.endsWith('/*') && anchored ? [glob] : [glob, `${glob}/**`];
}

export function parseCodeowners(text: string): OwnerRule[] {
    return text.split(/\r?\n/).flatMap((line): OwnerRule[] => {
        const [pattern, ...owners] = line.replace(/(^|\s)#.*$/, '').trim().split(/\s+/);
        if (!pattern) return [];
        return [{ pattern, matches: picomatch(globsFor(pattern), OPTIONS), owners: owners.map((owner) => owner.replace(/^@/, '').toLowerCase()) }];
    });
}

export const ownersOf = (rules: readonly OwnerRule[], path: string): string[] =>
    rules.findLast((rule) => rule.matches(path))?.owners ?? [];
