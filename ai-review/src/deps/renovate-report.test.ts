import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { prsInReport, reportFromZip } from './renovate-report.ts';

const report = {
    problems: [],
    repositories: {
        'o/r': {
            branches: [
                {
                    branchName: 'renovate/dapper-2.x',
                    prNo: 8,
                    result: 'done',
                    upgrades: [{ depName: 'Dapper', datasource: 'nuget', updateType: 'patch', currentVersion: '2.1.66', newVersion: '2.1.100', packageFile: 'a.props' }],
                },
                {
                    branchName: 'renovate/github-actions',
                    prNo: 7,
                    upgrades: [{ depName: 'actions/checkout', datasource: 'github-tags', updateType: 'pinDigest', currentValue: 'v4', newDigest: 'abc', packageFile: 'ci.yml' }],
                },
                { branchName: 'renovate/major-x', prNo: null, result: 'needs-approval', upgrades: [] },
            ],
        },
    },
};

describe('prsInReport', () => {
    it('maps each pull request to its upgrades and skips branches without one', () => {
        const prs = prsInReport(report, 'o/r');
        expect([...prs.keys()]).toEqual([8, 7]);
        expect(prs.get(8)?.upgrades).toEqual([
            { depName: 'Dapper', datasource: 'nuget', updateType: 'patch', from: '2.1.66', to: '2.1.100', packageFile: 'a.props' },
        ]);
        expect(prs.get(7)?.upgrades[0]).toMatchObject({ from: 'v4', to: 'abc' });
    });

    it('returns nothing for a repository the report lacks and rejects a broken report', () => {
        expect(prsInReport(report, 'o/other').size).toBe(0);
        expect(() => prsInReport({ repositories: 'x' }, 'o/r')).toThrow(/not valid/);
    });
});

describe('reportFromZip', () => {
    it('reads the report out of the artifact zip', () => {
        const zip = zipSync({ 'renovate-report.json': strToU8(JSON.stringify(report)) });
        expect(reportFromZip(zip)).toEqual(report);
        expect(() => reportFromZip(zipSync({ 'other.json': strToU8('{}') }))).toThrow(/no renovate-report.json/);
    });
});
