# ci-required

The `ci-required` action is located at [.github/actions/ci-required/action.yml](/oncoursesystems/workflows/tree/main/.github/actions/ci-required/action.yml). Its source is the `ai-review` package, under [ai-review/src/gates](/oncoursesystems/workflows/tree/main/ai-review/src/gates).

GitHub cannot require a check from a workflow with a `paths` filter, because a pull request that does not match the filter waits for the check forever. This action combines the builds that did run for the head commit into one check that every pull request gets. It is report-only: its `ci-required` check always concludes `neutral`, and its title says what an enforced check would do.

## What counts

- Every workflow that ran on the `pull_request` event for the head commit counts, except the calling workflow and the ones in `not-required`. A new build therefore counts without a change here.
- The newest run of each workflow counts.
- The conclusions `success`, `skipped`, and `neutral` pass. Every other conclusion fails, `cancelled` included.
- A pull request that starts no build passes.

## Inputs

### `github-token`

**Required** Workflow token. The job needs the `actions: read` and `checks: write` permissions.

### `not-required`

**Optional** Names of the `pull_request` workflows to leave out, one per line. List the ones that are not builds, such as labels, reviews, and previews.

## Usage

Under `workflow_run`, list every build. The check updates each time one of them finishes. If you leave a build out of that list, the check keeps waiting for it when it finishes last.

```yaml
name: ci-required

on:
  pull_request:
    types: [opened, synchronize, reopened]
  workflow_run:
    workflows: [web-ci, api-ci]
    types: [completed]

concurrency:
  group: ${{ github.workflow }}-${{ github.event.workflow_run.head_sha || github.event.pull_request.head.sha }}
  cancel-in-progress: false

permissions:
  actions: read
  checks: write

jobs:
  check:
    if: github.event_name == 'pull_request' || github.event.workflow_run.event == 'pull_request'
    runs-on: ubuntu-latest
    steps:
      - uses: oncoursesystems/workflows/.github/actions/ci-required@main
        with:
          github-token: ${{ github.token }}
          not-required: |
            ai-review
            risk-tier
```

Keep `cancel-in-progress` set to `false`. With `true`, a build that finishes while the pull request's own run waits for a runner cancels that run, and the pull request keeps a failed check.

GitHub runs a `workflow_run` workflow only from the default branch, so that trigger starts to work after the workflow file merges.

To try it on a pull request without posting anything, use the [dry run](approval-policy.md#dry-run).
