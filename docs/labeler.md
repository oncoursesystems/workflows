# labeler

The `labeler` workflow is located at [.github/workflows/labeler.yml](/oncoursesystems/workflows/tree/main/.github/workflows/labeler.yml).

The workflow labels a pull request in two jobs. The `label` job runs [actions/labeler](https://github.com/actions/labeler) with the base branch's `.github/labeler.yml` and `sync-labels`. The `ai-labels` job then runs the [ai-labeler](ai-labeler.md) action.

## Behavior

- **Base branch config.** The `label` job checks out only `.github/labeler.yml` from the base branch. Self-hosted runners keep the files of the last job they ran, and actions/labeler reads a local file before it calls the API, so a stale file would apply old rules.
- **AI labels run second.** actions/labeler replaces the whole label list. An AI label added while it runs would be lost, so `ai-labels` waits for `label`. It still runs when `label` fails.
- **No pull request code.** Neither job checks out the pull request, so the caller can run it on `pull_request_target`.
- **Backfill.** With `pull-request` set, both jobs label that pull request.

## Inputs

### `pull-request`

**Optional** Number of the pull request to label. Leave it empty on a `pull_request_target` run.

### `runs-on`

**Optional** Runner label for both jobs.

**Default** `linux`

## Secrets

### `typesafe-api-key`

**Required** TypeSafe API key for Jev.

## Usage

The calling job needs the `contents: read`, `issues: write` and `pull-requests: write` permissions.

```yaml
name: labeler

on:
  pull_request_target:
    types: [opened, synchronize, reopened]
  workflow_dispatch:
    inputs:
      pull-request:
        description: Number of the PR to label
        required: true
        type: number

jobs:
  labeler:
    uses: oncoursesystems/workflows/.github/workflows/labeler.yml@main
    permissions:
      contents: read
      issues: write
      pull-requests: write
    with:
      pull-request: ${{ inputs.pull-request }}
    secrets:
      typesafe-api-key: ${{ secrets.TYPESAFE_AI_KEY }}
```
