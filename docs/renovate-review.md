# renovate-review

The `renovate-review` workflow is located at [.github/workflows/renovate-review.yml](/oncoursesystems/workflows/tree/main/.github/workflows/renovate-review.yml). Its source is the `ai-review` package, under [ai-review/src/deps](/oncoursesystems/workflows/tree/main/ai-review/src/deps).

The workflow reviews the open Renovate pull requests in a list of repositories. For each one it says whether the update can merge as it is, and if it cannot, which code must change. It posts one summary comment and a neutral `renovate-review` check, so it blocks nothing. It never pushes a commit.

renovate-config calls it on a schedule, so the repositories need no workflow of their own.

## How a run works

1. **Plan.** The `plan` job lists the open pull requests whose branch starts with `renovate/` in each repository. It reads each pull request's upgrades from the newest `renovate-report-<repository>` artifact of the calling repository, which the Renovate runner uploads. A pull request is reviewed when all of these hold:
    - The Renovate report lists it.
    - Its CI has finished. A pull request whose checks still run after 60 minutes is reviewed anyway, and one with no checks after 10 minutes is too. The `renovate-review`, `ai-review` and `risk-tier` checks and Renovate's `renovate/stability-days` and `renovate/merge-confidence` statuses do not count. A failed `renovate/artifacts` status counts as failed CI, because it means Renovate could not update the lockfile.
    - It has no review yet, its versions changed since the last review, the last review failed, or CI started failing since the last review. A plain rebase keeps the last review.

    At most `limit` pull requests are reviewed per run. The rest wait for the next run. The plan job writes nothing to GitHub. It uploads the plan as the `renovate-review-plan` artifact, with the failed job logs and the changed files of each pull request.
2. **Triage.** The `review` job runs once per planned pull request, two at a time. It picks a route:

    | Route | When | Who reviews |
    | --- | --- | --- |
    | Pins only | Every upgrade is a `pin` or `pinDigest` | Nobody. The verdict is safe. |
    | Jev only | Not a major update, CI did not fail, and Jev rates a breaking change in the release notes below 0.2 | Jev |
    | Claude | A major update, failed CI, a Jev rating of 0.2 or more, or a failed Jev question | `claude-opus-5-5` for a major update, `claude-sonnet-5-5` otherwise |

3. **Review.** Claude reads the release notes from the pull request body, the CI logs, and the repository at the pull request head. It searches for the code that uses what changed and returns a verdict: `safe`, `needs-changes` or `blocked`. Each place that must change comes with a file, a line, the problem and a code snippet. Claude has `Read`, `Grep`, `Glob`, read-only `git` commands, and `WebFetch` for the `allowed-domains` only. It has 120 turns and $8.
4. **Verify.** Three `claude-sonnet-5-5` reviewers check each place to change. They get the claim, the release notes and the CI result. At most 6 places are checked. A place stays when 2 of the 3 confirm it. A `needs-changes` verdict with no confirmed place becomes `safe`, unless Claude found that the update broke CI. Each reviewer has 25 turns and $1.
5. **Publish.** The `publish` job holds the bot token and runs no repository code. It edits the summary comment, or creates it, and adds the check. It skips a pull request that moved to a new commit during the run, because the next run reviews that commit. On a dry run it writes the comments to the job summary and posts nothing.

A review that fails says so in the comment, and the next run tries again. When the Claude subscription hits a usage limit and no federation rule is given, nothing is posted, and the next run tries again.

Each review job uploads its result as the `renovate-review-result-<owner>-<repository>-<number>` artifact, kept for 90 days. It holds the verdict, every place Claude raised with the votes, and each agent's turns and cost.

## Inputs

| Input | Default | Description |
| --- | --- | --- |
| `repositories` | required | JSON array of the repository names to review. |
| `owner` | the caller's owner | Owner of the reviewed repositories. |
| `allowed-domains` | none | Domains Claude may fetch pages from, separated by commas, spaces or new lines. |
| `limit` | `10` | Most pull requests to review in one run. |
| `only` | empty | Pull requests to review now, as `owner/repo#number`. They are reviewed even when already reviewed or while CI runs. |
| `dry-run` | `false` | Review, write the comments to the job summary, and post nothing. A dry run saves no state, so it reviews the same pull requests again on every run. Use it by hand with `only`. |
| `runs-on` | `linux` | Runner label for every job. |
| `bot-client-id` | required | Client ID of the GitHub App that reads the repositories and posts the reviews. In OnCourse repositories this is the org variable `GH_APP_CLIENT_ID`. |
| `jev-model` | `jev-1.14.0` | Jev model ID. |
| `anthropic-federation-rule-id`, `anthropic-organization-id`, `anthropic-service-account-id`, `anthropic-workspace-id` | empty | The workload identity federation fallback, as in [ai-review](ai-review.md). The rule must accept the calling workflow. |
| `api-only` | `false` | Skip the subscription and run the reviews on the API. |

| Secret | Description |
| --- | --- |
| `claude-code-oauth-token` | Claude Code OAuth token the agents run on. |
| `typesafe-api-key` | TypeSafe API key for the Jev triage. |
| `bot-app-private-key` | Private key of the bot app. |

The calling job needs the `actions: read` and `id-token: write` permissions.

## Security

- The plan job reads with a token limited to read permissions. The review job gets a token that only reads contents, and only the checkout step uses it. The agents run with no GitHub token and no secret other than the Claude token in their environment. A result that contains the Claude token or the Jev key is not kept.
- The release notes, the pull request body and the CI logs come from outside OnCourse. The prompts mark them as untrusted data.
- The comment text from Claude cannot open an HTML comment or mention a user, so it cannot fake the review state or notify anyone.

## Run it locally

```zsh
cd ai-review
npm ci
GITHUB_TOKEN=$(gh auth token) npm run deps -- --pr oncoursesystems/oncourse-mcp#10 --dir ~/path/to/checkout-at-pr-head
```

The CLI reviews one pull request and prints the result and the comment. It posts nothing. Claude runs on the local Claude Code login. Jev runs when `TYPESAFE_AI_KEY` is set. Without it, every review goes to Claude. Add `--report <file>` to read a downloaded Renovate report instead of the newest artifact.
