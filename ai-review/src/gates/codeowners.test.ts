import { describe, expect, it } from 'vitest';
import { ownersOf, parseCodeowners } from './codeowners.ts';

const owners = (codeowners: string, path: string) => ownersOf(parseCodeowners(codeowners), path);

describe('ownersOf', () => {
    it.each([
        ['a folder', '/src/app/ @a', 'src/app/deep/file.js'],
        ['a folder without its trailing slash', '/src/app @a', 'src/app/deep/file.js'],
        ['a file', '/src/Service.cs @a', 'src/Service.cs'],
        ['a wildcard inside a name', '/src/Lti*.cs @a', 'src/LtiController.cs'],
        ['a name at any depth', '*.js @a', 'src/deep/file.js'],
        ['a folder name at any depth', 'docs/ @a', 'src/docs/page.md'],
        ['a double star', '/src/**/overrides/ @a', 'src/one/two/overrides/x.js'],
        ['a dot folder', '/.github/workflows/ @a', '.github/workflows/ci.yml'],
        ['everything', '* @a', 'src/deep/file.js'],
    ])('matches %s', (_, codeowners, path) => {
        expect(owners(codeowners, path)).toEqual(['a']);
    });

    it.each([
        ['a folder that only starts with the same name', '/src/app/ @a', 'src/application/file.js'],
        ['an anchored pattern deeper in the tree', '/src/app/ @a', 'client/src/app/file.js'],
        ['a single star across folders', '/src/* @a', 'src/deep/file.js'],
        ['a different case', '/src/app/ @a', 'src/App/file.js'],
    ])('does not match %s', (_, codeowners, path) => {
        expect(owners(codeowners, path)).toEqual([]);
    });

    it('uses the last line that matches', () => {
        const codeowners = '/src/ @a\n/src/auth/ @b @Org/Team';
        expect(owners(codeowners, 'src/auth/login.cs')).toEqual(['b', 'org/team']);
        expect(owners(codeowners, 'src/other.cs')).toEqual(['a']);
    });

    it('lets a later line without owners clear the owner', () => {
        expect(owners('/src/ @a\n/src/generated/', 'src/generated/x.ts')).toEqual([]);
    });

    it('ignores comments and blank lines', () => {
        expect(owners('# heading\n\n/src/ @a # why @b', 'src/x.cs')).toEqual(['a']);
    });
});
