import { strFromU8, unzipSync } from 'fflate';
import { z } from 'zod';
import { describeIssues } from '../jev/response.ts';

export const REPORT_FILE = 'renovate-report.json';

export type Upgrade = {
    depName: string;
    datasource: string;
    updateType: string;
    from: string;
    to: string;
    packageFile: string;
};

export type RenovatePr = { branchName: string; upgrades: Upgrade[] };

const optionalText = z.string().nullish();

const ReportUpgrade = z.object({
    depName: optionalText,
    packageName: optionalText,
    datasource: optionalText,
    updateType: optionalText,
    currentVersion: optionalText,
    currentValue: optionalText,
    currentDigest: optionalText,
    newVersion: optionalText,
    newValue: optionalText,
    newDigest: optionalText,
    packageFile: optionalText,
});

const ReportBranch = z.object({
    branchName: z.string(),
    prNo: z.number().int().positive().nullish(),
    upgrades: z.array(ReportUpgrade).default([]),
});

const Report = z.object({
    repositories: z.record(z.string(), z.object({ branches: z.array(ReportBranch).default([]) })),
});

const upgrade = (raw: z.infer<typeof ReportUpgrade>): Upgrade => ({
    depName: raw.depName ?? raw.packageName ?? 'unknown',
    datasource: raw.datasource ?? 'unknown',
    updateType: raw.updateType ?? 'unknown',
    from: raw.currentVersion ?? raw.currentValue ?? raw.currentDigest ?? '',
    to: raw.newVersion ?? raw.newValue ?? raw.newDigest ?? '',
    packageFile: raw.packageFile ?? '',
});

export function prsInReport(body: unknown, repository: string): Map<number, RenovatePr> {
    const parsed = Report.safeParse(body);
    if (!parsed.success) throw new Error(`the Renovate report is not valid: ${describeIssues(parsed.error, 'report')}`);
    const prs = new Map<number, RenovatePr>();
    for (const branch of parsed.data.repositories[repository]?.branches ?? []) {
        if (branch.prNo == null) continue;
        prs.set(branch.prNo, { branchName: branch.branchName, upgrades: branch.upgrades.map(upgrade) });
    }
    return prs;
}

export function reportFromZip(zip: Uint8Array): unknown {
    const entry = unzipSync(zip)[REPORT_FILE];
    if (entry === undefined) throw new Error(`the artifact has no ${REPORT_FILE}`);
    return JSON.parse(strFromU8(entry));
}
