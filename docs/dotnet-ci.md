# dotnet-ci

The `dotnet-ci` workflow is located at [.github/workflows/dotnet-ci.yml](/oncoursesystems/workflows/tree/main/.github/workflows/dotnet-ci.yml).

The workflow restores, builds and tests a .NET solution in the `Release` configuration. With a `version`, it also packs the solution and uploads the packages as the `nuget-packages` artifact. Publish that artifact with the [nuget-push](nuget-push.md) action.

## Inputs

### `runs-on`

**Optional** Runner label for the job.

**Default** `ubuntu-latest`

### `dotnet-version`

**Optional** SDK versions to install, one per line. Set this input or `global-json-file`.

### `global-json-file`

**Optional** Path of the `global.json` that pins the SDK.

### `solution`

**Optional** Solution or project to build. Empty builds the project or solution in the repository root.

### `build-args`

**Optional** Extra arguments for `dotnet build`, such as `-warnaserror`.

### `test`

**Optional** Run `dotnet test` after the build. Set it to `false` when the solution has no test project.

**Default** `true`

### `test-args`

**Optional** Extra arguments for `dotnet test`, such as `--filter` or `--collect`. Test results go to `./TestResults`, and the job uploads them as the `test-results` artifact.

### `coverage-floor`

**Optional** Lowest line coverage, as a percent. The job reads the first `coverage.cobertura.xml` under `./TestResults` and fails below the floor. Collect the report with `test-args`. `0` turns the check off.

**Default** `0`

### `version`

**Optional** Package version, or a release tag such as `v1.2.0`. The job removes a leading `v` and fails when the rest is not a NuGet version. When set, the job packs the solution and uploads the `nuget-packages` artifact.

## Outputs

### `version`

The package version that the job packed, without a leading `v`.

## Usage

CI on every push and pull request:

```yaml
name: CI

on:
  push:
    branches: [master]
  pull_request:
    branches: [master]
  workflow_dispatch:

permissions:
  contents: read

jobs:
  ci:
    uses: oncoursesystems/workflows/.github/workflows/dotnet-ci.yml@main
    with:
      dotnet-version: |
        8.0.x
        10.0.x
```

For a release that publishes to nuget.org, see [nuget-push](nuget-push.md).
