# CLI reference

```text
rowwitness rehearse --config <case.json> [options]
rowwitness validate --config <case.json> [--format human|json]
rowwitness ci-recipe [--config <case.json>]
rowwitness help [command]
rowwitness --version
```

## rehearse

| Option | Meaning |
| --- | --- |
| `-c, --config <file>` | case file (required) |
| `-s, --seed <n>` | integer seed, overrides the case |
| `-m, --migration <file>` | run this `.sql` instead of the case migration (e.g. the fixed version) |
| `-f, --format <fmt>` | `human` (default), `json` or `markdown` |
| `--repro <file>` | write the reproduction SQL |
| `--max-attempts <n>` | reduction budget (default 200) |
| `--no-reduce` | report without shrinking |
| `--allow-root <dir>` | extra folder that case files may read (repeatable) |

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | pass: every declared row, link and field preserved (or `validate`: valid case) |
| 1 | fail: `data_loss`, `link_changed`, `field_changed`, `dangling_link`, `sql_error`, `schema_incompatible` |
| 2 | inconclusive: `unsupported_schema`, `schema_error`, `seed_rejected` |
| 3 | usage or configuration error |
| 4 | internal error |

An inconclusive result is never a pass, so CI jobs that require exit code 0 stay red.

## JSON output

`--format json` prints one object with `"schema": "rowwitness.report/v1"`. Keys, in
order: `schema`, `tool`, `sqlite`, `case`, `seed`, `status`, `category`, `summary`,
`error` (when the migration or schema failed), `problems` (unsupported schema),
`dataset`, `counts`, `findings`, `reduction`, `repro`, `durationMs`.

`reduction` holds `criterion`, `attempts`, `maxAttempts`, `exhausted`, the original
and reduced row counts (`initialRows`, `finalRows`), the kept rows and the findings of the reduced run. `repro`
holds the reproduction SQL in `repro.sql`. Paths are shown relative to the working folder.

Configuration and usage errors with `--format json` print
`{"schema": "rowwitness.error/v1", "error": {"kind", "message", "issues"}}` and exit 3.
`validate --format json` prints `rowwitness.validate/v1`.

New fields may be added within v1; renaming or removing one will bump the version.

## ci-recipe

Prints a GitHub Actions workflow that rehearses a case on pull requests touching
`migrations/**`, writes the Markdown report to the job summary and uploads the
reproduction SQL when the job fails. It uses `permissions: contents: read`.
Until RowWitness is on npm, replace the install line with a tarball made by `npm pack`.
