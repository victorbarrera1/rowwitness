# Use RowWitness on a pull request

RowWitness is a composite action. It sets up Node 24, installs the action's own locked dependencies with lifecycle scripts disabled, builds the CLI and runs it against the checked-out project. No database credentials are needed.

The versioned reference below requires the corresponding Git tag. Before tagging, this repository's CI exercises `uses: ./`. In consumer projects you can pin a published commit SHA.

```yaml
name: SQLite migration check
on:
  pull_request:
    paths:
      - 'drizzle/**'
permissions:
  contents: read
jobs:
  check:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7
        with:
          fetch-depth: 0
          persist-credentials: false
      - uses: victorbarrera1/rowwitness@v0.2.0
        id: witness
        with:
          drizzle-dir: drizzle
          base: ${{ github.event.pull_request.base.sha }}
      - uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7
        if: always() && steps.witness.outputs.report-dir != ''
        with:
          name: migration-check
          path: ${{ steps.witness.outputs.report-dir }}
          retention-days: 5
```

Use `pull_request` and a disposable runner. Review code before executing migrations in CI. Treat source SQL and reports as potentially sensitive. The action writes a job summary. Uploading the report directory is a separate opt-in workflow step. [GitHub's job summary guide](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands#adding-a-job-summary) describes how summaries are displayed.

## Inputs and outputs

| Input | Purpose |
| --- | --- |
| `config` | Path to a case in your checkout. For a ready workflow run `npx rowwitness ci-recipe --config db/check.json`. |
| `drizzle-dir` | Folder with a SQLite journal. Supply exactly one of this and `config`. |
| `base` | Compare against a fetched Git revision. A missing base, rewritten history or zero new entries is a configuration error. |
| `pending` | Number of new journal entries, default 1. Mutually exclusive with `base`. |
| `seed` | Override the seed. |
| `fail-on` | `non-pass` blocks failures and inconclusive results, `failure` blocks failures, `never` is advisory. Setup and CLI errors always fail. |
| `comment` | Defaults to `'false'`. See below. |

Outputs are `status`, `category`, `exit-code` and `report-dir`. The directory contains `report.json`, `summary.md` and, when available, `repro.sql`. Summary and optional comment omit the full SQL replay. They can still include values and error messages.

## Optional comment

For trusted same-repository PRs only, give the job `pull-requests: write` alongside `contents: read` and add `comment: 'true'` to the action inputs. The bot updates one marked comment per PR. Use a single commenting step. If the update fails, the job summary remains available. Forks are skipped. Keep workflows for untrusted contributions read-only and avoid `pull_request_target` with a contributor checkout.

## Troubleshooting

A `coverage_gap` often means too few children. Use a case file with explicit row counts. To test pre-existing migrations without a Git comparison, omit `base` and set `pending`. For a first migration with no baseline, a preservation check has no prior data to protect. Wait for the next migration or supply an explicit starting schema.
