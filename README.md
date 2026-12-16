# GitHub Reusable Workflows

Reusable workflows and composite actions for OnCourse repositories. Call a workflow with `uses: oncoursesystems/workflows/.github/workflows/<name>.yml@main` and an action with `uses: oncoursesystems/workflows/.github/actions/<name>@main`.

## Web app quick start

1. Copy [examples/web/ci.yml](examples/web/ci.yml) into the repository's `.github/workflows` folder. It runs `web-ci` on every push and pull request to `master`.
2. To release, call `docker-build` from the repository's own release workflow. It builds the image and pushes it to GHCR. The `create-release` workflows in oncourse-systems and oncourse-connect are working examples.
3. The [devops repository](https://github.com/oncoursesystems/devops) manages the deployments.

## Workflows and actions

- [ai-labeler](.github/actions/ai-labeler/action.yml) ([docs](docs/ai-labeler.md)) - Labels a pull request with the labels a repository defines, each added or removed by Jev's answer to one yes or no question
- [ai-review](.github/actions/ai-review/action.yml) ([docs](docs/ai-review.md)) - Reviews a pull request with Claude bug finders sized by its risk tier and posts the findings that three reviewers confirm
- [approval-policy](.github/actions/approval-policy/action.yml) ([docs](docs/approval-policy.md)) - Reports whether a pull request has the approvals its risk tier needs
- [cert-renewal](.github/workflows/cert-renewal.yml) ([docs](docs/cert-renewal.md)) - Renews a repository's committed local development certificate before it expires and opens a pull request with the new file
- [ci-required](.github/actions/ci-required/action.yml) ([docs](docs/ci-required.md)) - Reports one result for all the builds that ran on a pull request
- [docker-build](.github/workflows/docker-build.yml) ([docs](docs/docker-build.md)) - Builds a Docker image and pushes it to a registry
- [docker-cleanup](.github/workflows/docker-cleanup.yml) ([docs](docs/docker-cleanup.md)) - Deletes untagged images from a GHCR package and keeps every tagged multi-platform image intact
- [dotnet-ci](.github/workflows/dotnet-ci.yml) ([docs](docs/dotnet-ci.md)) - Restores, builds and tests a .NET solution, and packs it into the nuget-packages artifact for a release
- [labeler](.github/workflows/labeler.yml) ([docs](docs/labeler.md)) - Labels a pull request by its changed paths with actions/labeler, then with ai-labeler
- [nuget-push](.github/actions/nuget-push/action.yml) ([docs](docs/nuget-push.md)) - Pushes the nuget-packages artifact to nuget.org with trusted publishing, or to another feed with an API key
- [pr-preview-notify](.github/workflows/pr-preview-notify.yml) - Waits for ArgoCD to deploy a pull request preview and posts its status on the pull request
- [renovate-review](.github/workflows/renovate-review.yml) ([docs](docs/renovate-review.md)) - Reviews open Renovate pull requests with Jev and Claude, and says whether each can merge or which code must change
- [risk-tier](.github/actions/risk-tier/action.yml) ([docs](docs/risk-tier.md)) - Classifies a pull request as low, medium, or high risk and publishes the tier as a label and a check
- [sentry-fix](.github/workflows/sentry-fix.yml) ([docs](docs/sentry-fix.md), [example](examples/sentry-fix.yml)) - Has Claude fix a repository's most frequent production Sentry issues each week, opens a pull request for each confident fix, and resolves the issues in the release that ships them
- [web-ci](.github/workflows/web-ci.yml) ([docs](docs/web-ci.md)) - Manages building of a web application during the development lifecycle

## Tools

- [crosswalk-suggestions](docs/crosswalk-suggestions.md) - Suggests which current education standard replaces each retired one, for a person to review
