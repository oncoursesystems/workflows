# docker-build

The `docker-build` workflow is located at [.github/workflows/docker-build.yml](/oncoursesystems/workflows/tree/main/.github/workflows/docker-build.yml).

This workflow handles building and pushing Docker images to a container registry. It supports both GitHub Container Registry (GHCR) and other container registries, with configurable platform support and tagging rules.

This depends on the following actions:
- [docker/setup-buildx-action](https://github.com/marketplace/actions/docker-setup-buildx)
- [docker/login-action](https://github.com/marketplace/actions/docker-login)
- [docker/metadata-action](https://github.com/marketplace/actions/docker-metadata-action)
- [docker/build-push-action](https://github.com/marketplace/actions/build-and-push-docker-images)

## Inputs

### `context`

**Optional** Docker context (path) to start build from. To set to a subdir, use format of "{{defaultContext}}:mysubdir"

### `registry`

**Optional** Server address of the container registry. If not set then will default to GitHub

**Default** `ghcr.io`

### `image-name`

**Optional** The docker image name

**Default** `${{ github.repository }}`

### `runs-on`

**Optional** Defines the type of machine to run the workflow on

**Default** `k8s-linux`

### `push`

**Optional** Enables pushing of the image to the container registry

**Default** `true`

### `platforms`

**Optional** The platforms to build for, comma-delimited. Any platform but `linux/amd64` builds under QEMU

**Default** `linux/amd64`

### `ref`

**Optional** Git ref to check out and build. Empty checks out the ref of the event. A pull request preview passes the head SHA so the image does not include the merge with the base branch.

### `target`

**Optional** Dockerfile stage to build. Empty builds the last stage.

### `context-artifact`

**Optional** Name of an artifact from this run to download into the build context before the build. Use it for files an earlier job builds or downloads, such as a theme jar or an installer.

### `context-artifact-path`

**Optional** Folder that `context-artifact` is downloaded into.

**Default** `.`

### `attestations`

**Optional** Attach a provenance attestation to the image. Set it to `false` for a consumer that needs a single-manifest image.

**Default** `true`

### `cache-key`

**Optional** Tag of the registry build cache, in the image's own repository. Give a second variant of one image, or pull request builds, their own key so they do not replace the release cache.

**Default** `buildcache`

### `app-version`

**Optional** Value of the `APP_VERSION` build arg. Empty uses the image's highest-priority tag.

### `tag-rules`

**Optional** Defines rules for creating tags

**Default**
```
type=ref,event=pr,priority=100
type=raw,value={{tag}},priority=100
type=raw,value=latest,enable={{is_default_branch}},priority=100
```

### `build-secrets`

**Optional** Newline-delimited `<buildkit-id>=<SECRET_NAME>` lines. Each line makes the caller secret `SECRET_NAME`
available inside the build as the BuildKit secret `<buildkit-id>`, so a Dockerfile can mount it without baking it
into a layer. The caller must pass `secrets: inherit`. The job fails when a named secret is missing or empty.

For example, to pass a private npm registry token:

```yaml
    with:
      build-secrets: npm_token=NPM_REGISTRY_TOKEN
    secrets: inherit
```

```dockerfile
RUN --mount=type=secret,id=npm_token,required=true \
    NPM_TOKEN="$(cat /run/secrets/npm_token)" bun install --frozen-lockfile
```

## Private NuGet packages

Every build gets the BuildKit secret `github_packages_token`, which reads the organization's GitHub Packages feed. It holds
the `PACKAGES_READ_TOKEN` secret when the caller can read it and passes `secrets: inherit`, and `GITHUB_TOKEN` otherwise.
`GITHUB_TOKEN` reads only the packages that grant the calling repository access.

## Secrets

### `docker-username`

**Optional** Container registry username (if not using GitHub)

### `docker-password`

**Optional** Container registry password or personal access token (if not using GitHub)

### `PACKAGES_READ_TOKEN`

**Optional** Token that reads private GitHub Packages. The build uses `GITHUB_TOKEN` without it.

## Outputs

### `image-tag`

The image's highest-priority tag.

### `digest`

Digest of the pushed image.

## Usage

```yaml
name: Build Docker Image

on:
  push:
    tags:
      - 'v*'
    branches:
      - main
  pull_request:
    branches:
      - main

jobs:
  build:
    uses: oncoursesystems/workflows/.github/workflows/docker-build.yml@main
    with:
      platforms: linux/amd64,linux/arm64
    secrets:
      # Only needed if not using GitHub Container Registry
      docker-username: ${{ secrets.DOCKER_USERNAME }}
      docker-password: ${{ secrets.DOCKER_PASSWORD }}
```

This will:
1. Set up Docker Buildx for multi-platform builds
2. Log in to the container registry
3. Generate Docker metadata (tags, labels)
4. Build and push the Docker image according to the specified configuration
