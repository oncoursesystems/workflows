import { describe, expect, it } from 'vitest';
import { decodePlan, encodePlan, slugOf } from './handoff.ts';
import { item } from './testing.ts';

describe('plan handoff', () => {
    it('round-trips a plan and names each item for the matrix', () => {
        const encoded = encodePlan([item()]);
        expect(decodePlan(encoded.bytes, encoded.sha256)).toEqual([item()]);
        expect(encoded.keys).toEqual([{ id: 'o/r#5', slug: 'o-r-5', repository: 'r', sha: 'a'.repeat(40) }]);
    });

    it('rejects a plan file that does not match its hash', () => {
        const encoded = encodePlan([item()]);
        expect(() => decodePlan(Buffer.from('[]'), encoded.sha256)).toThrow(/SHA-256/);
    });

    it('makes a slug that is safe in an artifact name', () => {
        expect(slugOf('oncoursesystems/OnCourse.Turnstile#10')).toBe('oncoursesystems-OnCourse.Turnstile-10');
    });
});
