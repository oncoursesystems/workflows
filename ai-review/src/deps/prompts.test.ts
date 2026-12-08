import { describe, expect, it } from 'vitest';
import { analystPrompt, verifierPrompt } from './prompts.ts';
import { item } from './testing.ts';

describe('analystPrompt', () => {
    it('marks outside text as untrusted and says whether CI also failed on the base commit', () => {
        const prompt = analystPrompt(
            item({ ci: { state: 'failed', failed: [{ name: 'e2e', url: 'https://ci/1', log: 'error TS2503' }], base: 'failed' } }),
        );
        expect(prompt).toContain('<untrusted_release_notes>\n<details>Dapper 2.1.100: fixes</details>\n</untrusted_release_notes>');
        expect(prompt).toContain('CI also failed on the base commit');
        expect(prompt).toContain('<untrusted_ci_log>\nerror TS2503\n</untrusted_ci_log>');
    });

    it('explains a failed renovate/artifacts status', () => {
        const prompt = analystPrompt(item({ ci: { state: 'failed', failed: [{ name: 'renovate/artifacts', url: '', log: null }], base: 'passed' } }));
        expect(prompt).toContain('renovate/artifacts: Renovate could not update the lockfile');
        expect(prompt).toContain('the failure is new in this pull request');
    });
});

describe('verifierPrompt', () => {
    it('gives the verifier the claim and the CI result', () => {
        const prompt = verifierPrompt(item({ ci: { state: 'passed', failed: [], base: 'none' } }), { file: 'a.ts', line: 2, problem: 'p', change: 'c' });
        expect(prompt).toContain('File: a.ts:2');
        expect(prompt).toContain('CI: every check passed.');
    });
});
