import type { AgentStats } from '../review/agent.ts';
import type { PlannedReview } from './handoff.ts';

export const stats = (model: string): AgentStats => ({
    model,
    billing: 'subscription',
    costUsd: 0.5,
    turns: 4,
    durationMs: 10,
    tools: { Read: 2 },
    denied: [],
});

export const item = (overrides: Partial<PlannedReview> = {}): PlannedReview => ({
    id: 'o/r#5',
    repo: 'o/r',
    number: 5,
    title: 'chore(deps): update dependency dapper to 2.1.100',
    url: 'https://github.com/o/r/pull/5',
    headSha: 'a'.repeat(40),
    branch: 'renovate/dapper-2.x',
    body: '### Release Notes\n\n<details>Dapper 2.1.100: fixes</details>\n\n---\n\n### Configuration\n\nSchedule',
    upgrades: [{ depName: 'Dapper', datasource: 'nuget', updateType: 'patch', from: '2.1.66', to: '2.1.100', packageFile: 'Directory.Packages.props' }],
    ci: { state: 'passed', failed: [], base: 'none' },
    files: [{ path: 'Directory.Packages.props', status: 'modified', additions: 1, deletions: 1, patch: '-2.1.66\n+2.1.100' }],
    reason: 'first review',
    key: { upgradesKey: 'k'.repeat(16), ciFailed: false },
    ...overrides,
});
