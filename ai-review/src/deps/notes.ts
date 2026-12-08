import picomatch from 'picomatch';
import type { ChangedFile } from '../github/pull-request.ts';

export const RELEASE_NOTES_LIMIT = 40_000;
export const PATCH_BUDGET_CHARS = 30_000;

const LOCKFILES = [
    '**/package-lock.json',
    '**/npm-shrinkwrap.json',
    '**/yarn.lock',
    '**/pnpm-lock.yaml',
    '**/bun.lock',
    '**/bun.lockb',
    '**/packages.lock.json',
    '**/composer.lock',
    '**/Gemfile.lock',
    '**/poetry.lock',
    '**/uv.lock',
    '**/Cargo.lock',
    '**/go.sum',
];

export const isLockfile = picomatch(LOCKFILES, { dot: true, nocase: true });

const NOTES_HEADING = '### Release Notes';
const NOTES_END = /\n(?:---\s*\n|### Configuration)/;

export function releaseNotes(body: string, limit = RELEASE_NOTES_LIMIT): string | undefined {
    const start = body.indexOf(NOTES_HEADING);
    if (start === -1) return undefined;
    const rest = body.slice(start + NOTES_HEADING.length);
    const end = rest.search(NOTES_END);
    const notes = (end === -1 ? rest : rest.slice(0, end)).trim();
    if (notes === '') return undefined;
    return notes.length > limit ? `${notes.slice(0, limit)}\n[release notes truncated at ${limit} characters]` : notes;
}

export function diffText(files: readonly ChangedFile[], budget = PATCH_BUDGET_CHARS): string {
    const lockfiles = files.filter((file) => isLockfile(file.path)).map((file) => file.path);
    const patches: string[] = [];
    const omitted: string[] = [];
    let used = 0;
    for (const file of files.filter((candidate) => !isLockfile(candidate.path))) {
        const patch = file.patch === undefined ? undefined : `--- ${file.path}\n${file.patch}`;
        if (patch === undefined || used + patch.length > budget) {
            omitted.push(file.path);
            continue;
        }
        patches.push(patch);
        used += patch.length;
    }
    return [
        patches.join('\n\n'),
        lockfiles.length > 0 ? `Lockfiles changed, not shown: ${lockfiles.join(', ')}` : '',
        omitted.length > 0 ? `Changed files without a patch here: ${omitted.join(', ')}` : '',
    ]
        .filter(Boolean)
        .join('\n\n');
}
