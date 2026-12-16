# approval-policy

The `approval-policy` action is located at [.github/actions/approval-policy/action.yml](/oncoursesystems/workflows/tree/main/.github/actions/approval-policy/action.yml). Its source is the `ai-review` package, under [ai-review/src/gates](/oncoursesystems/workflows/tree/main/ai-review/src/gates).

The action compares the approvals on a pull request with the ones its risk tier needs. It is report-only: its `approval-policy` check always concludes `neutral`, and its title says what an enforced check would do.

## Approvals by tier

The tier comes from the `risk:` label that [risk-tier](risk-tier.md) sets. Without a label, the tier is medium.

| Tier | Approval needed |
| --- | --- |
| Low | None when the author is on the `trusted_team` of the review policy. Otherwise one developer. |
| Medium | One developer |
| High | One owner from each owned area, or one developer when nobody owns the files |

- The author and bots never count. A developer needs write access to the repository.
- A person's newest approval, change request, or dismissal counts. A later comment does not remove an approval.
- An owned area is a set of files with the same owners in `.github/CODEOWNERS`. On a High pull request, the action looks at the files that match a `minimum_risk.high` glob of the review policy. When no file matches one, the content of the change made it High, and the action looks at every file.
- The author's own name on an owner line does not count. When the author is the only owner of an area, one developer can approve it.

The action reads `review-policy.yml` and `.github/CODEOWNERS` from the base branch, so a pull request cannot change its own rules.

**Turn on "Dismiss stale pull request approvals when new commits are pushed" in the repository.** The action does not compare commits. It relies on GitHub to dismiss an approval after a push.

## Inputs

### `github-token`

**Required** Workflow token. The job needs the `contents: read`, `pull-requests: read`, and `checks: write` permissions.

### `members-token`

**Required** GitHub App token with the organization's `members: read` permission. The action uses it to read the trusted team and the teams in CODEOWNERS.

### `pull-request`

**Optional** Number of the pull request to check. Without it, the action uses the pull request of the event.

### `policy-path`

**Optional** Path of the review policy on the base branch. Default `review-policy.yml`.

## Usage

The workflow runs after `risk-tier` finishes, so the label is current, and after each review.

```yaml
name: approval-policy

on:
  workflow_run:
    workflows: [risk-tier]
    types: [completed]
  pull_request_review:
    types: [submitted, dismissed]
  workflow_dispatch:
    inputs:
      pull-request:
        description: Number of the pull request to check
        required: true
        type: number

concurrency:
  group: ${{ github.workflow }}-${{ github.event.pull_request.number || github.event.workflow_run.pull_requests[0].number || inputs.pull-request || github.run_id }}
  cancel-in-progress: true

permissions:
  contents: read
  pull-requests: read
  checks: write

jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/create-github-app-token@f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc # v3
        id: app
        with:
          client-id: ${{ vars.APP_CLIENT_ID }}
          private-key: ${{ secrets.APP_PRIVATE_KEY }}
          permission-members: read
      - uses: oncoursesystems/workflows/.github/actions/approval-policy@main
        with:
          github-token: ${{ github.token }}
          members-token: ${{ steps.app.outputs.token }}
          pull-request: ${{ inputs.pull-request }}
```

GitHub runs a `workflow_run` workflow only from the default branch, so that trigger starts to work after the workflow file merges.

## Dry run

The `gates` command prints what this check and [ci-required](ci-required.md) say about a pull request. It posts nothing.

```bash
cd ai-review
npm ci
npm run gates -- example-org/example-repo#123 --not-required ai-review --not-required risk-tier
```
