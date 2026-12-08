import * as core from '@actions/core';
import { ANTHROPIC_AUDIENCE, exchangeIdentityToken, type Federation } from './wif.ts';

export function readFederation(): Federation | undefined {
    const federation = {
        ruleId: core.getInput('anthropic-federation-rule-id'),
        organizationId: core.getInput('anthropic-organization-id'),
        serviceAccountId: core.getInput('anthropic-service-account-id'),
        workspaceId: core.getInput('anthropic-workspace-id'),
    };
    return Object.values(federation).every((value) => value !== '') ? federation : undefined;
}

export async function apiToken(federation: Federation): Promise<string> {
    const token = await exchangeIdentityToken(federation, await core.getIDToken(ANTHROPIC_AUDIENCE));
    core.setSecret(token);
    core.info('Switched to the Claude API through workload identity federation.');
    return token;
}
