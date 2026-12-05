# nuget-push

The `nuget-push` action is located at [.github/actions/nuget-push/action.yml](/oncoursesystems/workflows/tree/main/.github/actions/nuget-push/action.yml).

The action downloads the `nuget-packages` artifact that [dotnet-ci](dotnet-ci.md) uploaded in the same run, and pushes every package in it with `--skip-duplicate`. For nuget.org, it gets a short-lived API key through trusted publishing. For another feed, it uses `api-key`. When the runner has no .NET SDK, the action installs one.

## Run it in the caller's own job

nuget.org checks the token's `job_workflow_ref` claim against the trusted publishing policy. That claim names the workflow file that defines the job. A job inside a reusable workflow names the reusable's file in this repository, so nuget.org refuses it. Run this action in a job that the repository's own release workflow defines. The policy then names that workflow file, such as `release.yml`.

## Inputs

### `nuget-user`

**Optional** nuget.org user that created the trusted publishing policy. This is the personal account, not the organization that owns the policy. Required for nuget.org. The job needs the `id-token: write` permission.

### `source`

**Optional** Feed to push to.

**Default** `https://api.nuget.org/v3/index.json`

### `api-key`

**Optional** API key for a feed other than nuget.org. For GitHub Packages, pass `${{ secrets.GITHUB_TOKEN }}` and give the job the `packages: write` permission. Leave it empty for nuget.org.

## Usage

Publish to nuget.org when a release is published. A manual run with `version` publishes again without a new release.

```yaml
name: Release Package

on:
  release:
    types: [published]
  workflow_dispatch:
    inputs:
      version:
        description: Package version to build and publish, such as 2.1.0
        required: true

permissions:
  contents: read

jobs:
  pack:
    uses: oncoursesystems/workflows/.github/workflows/dotnet-ci.yml@main
    with:
      dotnet-version: 8.0.x
      version: ${{ inputs.version || github.ref_name }}

  publish:
    needs: pack
    runs-on: ubuntu-latest
    environment: nuget-publish
    permissions:
      contents: read
      id-token: write
    steps:
      - uses: oncoursesystems/workflows/.github/actions/nuget-push@main
        with:
          nuget-user: ${{ vars.NUGET_USER }}
```
