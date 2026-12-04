# cert-renewal

The `cert-renewal` workflow is located at [.github/workflows/cert-renewal.yml](/oncoursesystems/workflows/tree/main/.github/workflows/cert-renewal.yml).

The workflow keeps a repository's committed local development certificate current. When the certificate expires within 30 days, it renews the certificate with Let's Encrypt and opens a pull request with the new PFX file.

## How a run works

1. If a renewal pull request from the `chore/renew-dev-cert` branch is open, the run stops. Each run would otherwise open another pull request.
2. The run reads the expiry date from `pfx-file`. A missing file counts as expired. If `pfx-password` cannot open the file, the run fails.
3. When the certificate expires within 30 days, or `force` is true, the run installs a pinned acme.sh and runs `.ssl/renew-cert.sh` from the calling repository. That script issues the certificate through a Cloudflare DNS-01 challenge and writes `pfx-file`.
4. The run force-pushes the new file to `chore/renew-dev-cert` and opens a pull request.

## Inputs

### `pfx-file`

**Required** Path of the committed PFX file that `.ssl/renew-cert.sh` writes.

### `domain`

**Required** Domain the certificate covers. The pull request shows it.

### `acme-email`

**Required** Email address of the acme.sh account.

### `force`

**Optional** Renew even when the certificate is not near expiry.

**Default** `false`

### `runs-on`

**Optional** Runner label for the job.

**Default** `linux`

## Secrets

### `cloudflare-api-token`

**Required** Cloudflare API token with `Zone:DNS:Edit` on the domain's zone.

### `pfx-password`

**Required** Password of the PFX file.

## Usage

The calling job needs the `contents: write` and `pull-requests: write` permissions.

```yaml
name: Renew Dev Certificate

on:
  schedule:
    - cron: '0 9 * * *'
  workflow_dispatch:
    inputs:
      force:
        description: Renew even when the certificate is not near expiry
        type: boolean
        default: false

jobs:
  renew:
    uses: oncoursesystems/workflows/.github/workflows/cert-renewal.yml@main
    permissions:
      contents: write
      pull-requests: write
    with:
      pfx-file: .ssl/localapp.pfx
      domain: '*.local.example.com'
      acme-email: dev@example.com
      force: ${{ inputs.force || false }}
    secrets:
      cloudflare-api-token: ${{ secrets.CF_API_TOKEN_LOCAL_DEV }}
      pfx-password: ${{ secrets.LOCAL_DEV_PFX_PASSWORD }}
```
