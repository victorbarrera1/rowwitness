# CLI, JavaScript and MCP

Use Node 22.13 or newer. With a project install, prefix commands with `npx`. From a source checkout, run `npm ci` and `npm run build`, then replace `rowwitness` with `node dist/src/bin/rowwitness.js`.

## Commands

```sh
rowwitness demo
rowwitness validate --config db/check.json --format json
rowwitness rehearse -c db/check.json --seed 42 --repro replay.sql
rowwitness rehearse -c db/check.json -m db/fixed.sql -f markdown
rowwitness drizzle --dir ./drizzle --base origin/main
rowwitness ci-recipe --config db/check.json
rowwitness help rehearse
rowwitness --version
```

`demo` checks a bundled regression and control. `validate` reads the [case](case-format.md) and applies its baseline to plan the dataset. It leaves seeding and the actual migration to `rehearse`. It accepts human or JSON output. `ci-recipe` prints a [GitHub workflow](github.md) with a relative JSON path. Use paths without spaces or parent components.

| Rehearsal option | Effect |
| --- | --- |
| `--seed`, `-s` | Override the seed. Default 42. |
| `--format`, `-f` | `human`, `json` or `markdown`. JSON goes to stdout. |
| `--repro FILE` | Write SQL on failure where a replay is available. Requires an unused path in an existing directory. |
| `--no-reduce` | Retain the full dataset. |
| `--max-attempts N` | Limit reduction attempts, 1 to 10,000. Default 200. |
| `--project-orm` | Load the trusted working directory's Drizzle 0.45.x. Drizzle runners only. |
| `--migration FILE`, `-m` | Override the candidate SQL in a non-journal case. Resolve relative to the working directory. |
| `--runner NAME` | Override `sql`, `transaction` or `drizzle` for a non-journal case. |
| `--allow-root PATH` | Add an allowed directory for file-backed cases. Repeatable, also accepted by `validate`. |
| `drizzle --dir DIR` | Read the SQLite journal. Choose `--pending N` or `--base REV`. See [Drizzle](drizzle.md). |

## Exit codes and reports

| Code | Result | Categories |
| --- | --- | --- |
| 0 | pass | `preserved` |
| 1 | fail | `data_loss`, `link_changed`, `dangling_link`, `field_changed`, `object_lost`, `schema_incompatible`, `sql_error` |
| 2 | inconclusive | `unsupported_schema`, `schema_error`, `seed_rejected`, `coverage_gap`, `ambiguous_key` |
| 3 | configuration or usage error | `config_error`, `usage_error` |
| 4 | unexpected error | `internal_error` |

Read `status` before treating a command as successful. `rowwitness.report/v1` includes tool and SQLite versions, `execution` (runner, Drizzle version, source and pending entries when applicable), case sources, seed, dataset, per-table counts, coverage and findings. A primary category summarizes the result. Check every finding when several rules failed.

`coverage` contains child table and column, parent table, row counts, `coveredParents` and `complete` per protected link. Empty protected tables or missing parent coverage lead to `coverage_gap` if no failure was found. A missing or repeated identity can make comparison inconclusive. Keys can be integers or strings. BLOBs and large integers are converted for JSON output.

`reduction` reports the smaller dataset, findings, attempts and budget exhaustion. Each removal includes dependent rows. The reducer preserves the failure category and first affected table, or a normalized SQL error. The affected key can change. It skips structural failures. There is no global minimum guarantee. If the final check cannot repeat the failure, see `problems`. `repro.sql` includes the original SQL and synthetic values.

Validation uses `rowwitness.validate/v1`. Configuration and tool errors use `rowwitness.error/v1` where JSON output is requested.

## JavaScript

```js
import { loadCaseFile, rehearseCase } from 'rowwitness';

const report = rehearseCase(loadCaseFile('db/check.json'), { seed: 42 });
console.log(report.category, report.coverage);
process.exitCode = report.status === 'pass' ? 0 : report.status === 'fail' ? 1 : 2;
```

`loadDrizzleFolder(folder, pending = 1)` loads a journal. `parseCase(raw, {baseDir: null})` requires inline SQL. Validation can throw `ConfigError`. Treat runtime configuration objects as trusted code inputs.

## MCP over stdio

Start `rowwitness-mcp` from an installed package, or run `node dist/src/bin/rowwitness-mcp.js` from a built checkout. The tool `rehearse_migration` takes one of `config` (JSON file) or `case` (inline case). Optional arguments are `migration`, `seed`, `reduce`, `maxAttempts` and `includeRepro`. Set `includeRepro` to false to omit the replay. The result still includes findings and may contain field values.

```json
{"config":"examples/drizzle.json","includeRepro":false}
```

Set `ROWWITNESS_ALLOWED_ROOTS` to the directories the server may read. Use the OS path delimiter, a colon on POSIX or a semicolon on Windows. The default is the working directory. Relative paths start there. Project ORM loading is unavailable through MCP. `npm run test:mcp` runs an SDK client over stdio. See [client examples and verification status](../examples/clients/README.md).
