import { describe, expect, it } from 'vitest';
import { isDependencyUpdate } from './run.ts';

describe('isDependencyUpdate', () => {
    it('matches Renovate and Dependabot branches only', () => {
        expect(isDependencyUpdate('renovate/dapper-2.x')).toBe(true);
        expect(isDependencyUpdate('dependabot/npm_and_yarn/axios-1.8.0')).toBe(true);
        expect(isDependencyUpdate('sentry-fix/OC-123')).toBe(false);
        expect(isDependencyUpdate('feature/renovate/x')).toBe(false);
    });
});
