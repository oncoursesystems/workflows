import { describe, expect, it } from 'vitest';
import { logExcerpt } from './github.ts';

describe('logExcerpt', () => {
    it('keeps the lines around an early error and the tail, without timestamps or colors', () => {
        const lines = [
            '2026-12-08T14:00:00.1234567Z ##[error]\x1b[31mnpm error ERESOLVE could not resolve\x1b[0m',
            ...Array.from({ length: 50 }, (_, index) => `noise ${index}`),
            'last',
        ];
        const excerpt = logExcerpt(lines.join('\n'), 2);
        expect(excerpt.split('\n')).toEqual(['npm error ERESOLVE could not resolve', 'noise 0', 'noise 1', 'noise 2', '[...]', 'noise 49', 'last']);
    });

    it('caps the excerpt', () => {
        expect(logExcerpt('x'.repeat(50), 1, 10)).toBe(`${'x'.repeat(10)}\n[log excerpt truncated]`);
    });
});
