import { describe, expect, it } from 'vitest';
import { diffText, releaseNotes } from './notes.ts';

describe('releaseNotes', () => {
    it('takes the release notes section of a Renovate body', () => {
        const body = 'intro\n\n### Release Notes\n\n<details>v2: removed Foo</details>\n\n---\n\n### Configuration\n\nSchedule';
        expect(releaseNotes(body)).toBe('<details>v2: removed Foo</details>');
    });

    it('returns nothing without the section and truncates long notes', () => {
        expect(releaseNotes('no notes here')).toBeUndefined();
        expect(releaseNotes('### Release Notes\n\nabcdefghij', 4)).toBe('abcd\n[release notes truncated at 4 characters]');
    });
});

describe('diffText', () => {
    it('shows manifest patches, names lockfiles, and lists what does not fit', () => {
        const text = diffText(
            [
                { path: 'package.json', status: 'modified', additions: 1, deletions: 1, patch: '-1\n+2' },
                { path: 'pnpm-lock.yaml', status: 'modified', additions: 900, deletions: 900, patch: 'huge' },
                { path: 'big.props', status: 'modified', additions: 1, deletions: 1, patch: 'x'.repeat(100) },
            ],
            40,
        );
        expect(text).toContain('--- package.json\n-1\n+2');
        expect(text).toContain('Lockfiles changed, not shown: pnpm-lock.yaml');
        expect(text).toContain('Changed files without a patch here: big.props');
        expect(text).not.toContain('huge');
    });
});
