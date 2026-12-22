# web-ci

The `web-ci` workflow is located at [.github/workflows/web-ci.yml](/oncoursesystems/workflows/tree/main/.github/workflows/web-ci.yml).

This workflow handles Continuous Integration (CI) for web applications that use .NET and/or Node.js. It supports building and testing both .NET and Node.js projects, with configurable versions and project paths.

This depends on the following actions:
- [actions/checkout](https://github.com/marketplace/actions/checkout)
- [actions/setup-dotnet](https://github.com/marketplace/actions/setup-dotnet)
- [actions/setup-node](https://github.com/marketplace/actions/setup-node)
- [oven-sh/setup-bun](https://github.com/marketplace/actions/setup-bun)

## Inputs

### `runs-on`

**Optional** The type of runner to use for the Node.js and .NET Core build jobs

**Default** `linux`

### `runs-on-windows`

**Optional** The type of runner to use for the .NET Framework build job (requires Windows/MSBuild)

**Default** `windows`

Do not set this to a bare `self-hosted`. That label matches every self-hosted
runner in the org, Linux ones included, so the job lands on a Linux box at
random and fails in `setup-msbuild`.

### `sparse-checkout`

**Optional** Paths to sparse checkout from the repository

### `dotnet-version`

**Optional** Version of .NET to use

**Default** `8.0.x`

### `dotnet-project-path`

**Optional** Path to the .NET project

**Default** `.`

### `dotnet-framework-project-path`

**Optional** Path to the .NET Framework project. Setting this enables the
Windows build job; leaving it unset skips that job entirely.

The repository must have a `global.json` at its root, since the Windows job
installs its SDK from it.

### `dotnet-project-file`

**Optional** Specific .NET project file to build

### `dotnet-locked-mode`

**Optional** Restore with lockfiles enforced, failing the build when a
`packages.lock.json` no longer matches the project's dependencies

**Default** `false`

### `bun-version`

**Optional** Version of Bun to use

**Default** `latest`

### `nodejs-version`

**Optional** Version of Node.js to use

**Default** `20.x`

### `nodejs-project-path`

**Optional** Path to the Node.js project

**Default** `.`

### `install-secrets`

**Optional** Newline-delimited `<ENV_NAME>=<SECRET_NAME>` lines. Each line sets the caller secret `SECRET_NAME` as
the environment variable `ENV_NAME` for the Node.js install only. The caller must pass `secrets: inherit`. The job
fails when a named secret is missing or empty.

For example, to pass a token to an `.npmrc` that reads `//npm.example.com/:_authToken=${NPM_TOKEN}`:

```yaml
    with:
      install-secrets: NPM_TOKEN=NPM_REGISTRY_TOKEN
    secrets: inherit
```

## Private NuGet packages

Restore and build sign in to the organization's GitHub Packages feed. They use the `PACKAGES_READ_TOKEN` secret when the
caller can read it and passes `secrets: inherit`, and `GITHUB_TOKEN` otherwise. `GITHUB_TOKEN` reads only the packages
that grant the calling repository access.

The login reaches NuGet in two ways:

- As the credentials of a package source named `oncourse`. The repository's `nuget.config` needs no credentials.
- As `GITHUB_PACKAGES_TOKEN`, for a `nuget.config` that reads `%GITHUB_PACKAGES_TOKEN%`.

## Environment Variables

Set for every job:

- `DOTNET_SKIP_FIRST_TIME_EXPERIENCE`: 1 (Suppresses welcome message)
- `CI`: 1 (Disables Husky and prevents npm install during dotnet build)

Set only on the .NET Core job, because both are POSIX paths that do not apply
to the Windows framework runners:

- `DOTNET_INSTALL_DIR`: "./.dotnet" (Needed for k8s runner permissions)
- `DOTNET_CLI_HOME`: "/tmp"

## Dependency caching

The Node.js job caches `~/.bun/install/cache`, and the .NET Core job caches the NuGet packages folder, through the Actions cache. A job skips that cache when the folder already holds files at the start of the job. VM runners keep these folders between jobs, so saving them only uploads gigabytes: over 11 GB of bun packages and about 4 GB of NuGet packages on oncourse-connect. Runners that start empty, such as k8s runners, still restore and save the cache.

## Usage

```yaml
name: CI

on:
  push:
    branches: [ main ]
  pull_request:
    branches: [ main ]

jobs:
  ci:
    uses: oncoursesystems/workflows/.github/workflows/web-ci.yml@main
    with:
      dotnet-version: 8.0.x
      dotnet-project-path: src/MyApp
      nodejs-version: 20.x
      nodejs-project-path: src/MyApp/ClientApp
```

This will:
1. Set up the specified development environments (.NET, Node.js, Bun)
2. Build and test the .NET project if specified
3. Build and test the Node.js project if specified
4. Run both in parallel when both are specified
