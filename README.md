# RowWitness

**Rehearse SQLite migrations on throwaway databases with seeded synthetic data, and get back the smallest SQL script that shows which row or link was lost.**

RowWitness builds a fresh in-memory SQLite database, applies your initial schema,
fills it with deterministic synthetic rows from a seed, runs your migration and
checks the rows, parent links and fields you declared must survive. When something
breaks, it shrinks the data to the fewest rows that still break and writes a
self-contained reproduction script. It never touches a real database.

It ships as a CLI (`rowwitness`) and as a local MCP server over stdio
(`rowwitness-mcp`, tool `rehearse_migration`) for coding agents.

> Status: 0.1.0, not yet published to npm. Install from a checkout (below).

## Why

A table rebuild with `PRAGMA foreign_keys = ON` runs without a single error, yet
`DROP TABLE` performs an implicit delete and `ON DELETE CASCADE` wipes every child
row. Row counts, linters and "did it error?" checks all miss variants of this.
RowWitness checks the data itself:

| Category | Status | Meaning |
| --- | --- | --- |
| `preserved` | pass | every declared row, link and field survived |
| `data_loss` | fail | a preserved row is gone |
| `link_changed` | fail | a child now points at a different parent (counts can stay equal) |
| `field_changed` | fail | a preserved field has a different value |
| `dangling_link` | fail | `PRAGMA foreign_key_check` reports a broken link |
| `sql_error` | fail | the migration itself raised an error |
| `schema_incompatible` | fail | a preserved table or column is missing and no rename was declared |
| `unsupported_schema` | inconclusive | the initial schema uses something RowWitness cannot seed yet |
| `schema_error` / `seed_rejected` | inconclusive | the initial schema or the synthetic rows were rejected |

## Quick start

Requires Node.js 22.13 or newer (it uses the built-in `node:sqlite`, so there are
no native modules to compile).

```sh
git clone https://github.com/victorbarrera1/rowwitness.git
cd rowwitness
npm ci
npm run build
node dist/src/bin/rowwitness.js rehearse --config examples/cascade.json --seed 42
```

Real output of that command (exit code 1):

```text
RowWitness 0.1.0 | case cascade | seed 42 | SQLite 3.54.1
migration: examples/blog/add-email.broken.sql

FAIL  data_loss
  migration ran without error but lost 6 preserved row(s)

  table    before  after
  authors       3      3
  posts         6      0

  findings (6):
   - posts #1 was lost (id=1, author_id=3, title='posts-title-1-257')
   - posts #2 was lost (id=2, author_id=2, title='posts-title-2-345')
   - posts #3 was lost (id=3, author_id=2, title='posts-title-3-878')
   - posts #4 was lost (id=4, author_id=2, title='posts-title-4-324')
   - posts #5 was lost (id=5, author_id=3, title='posts-title-5-771')
   - posts #6 was lost (id=6, author_id=1, title='posts-title-6-277')

  smallest example: 9 -> 2 rows in 4 attempts
   kept rows: authors #3, posts #1
   - posts #1 was lost (id=1, author_id=3, title='posts-title-1-257')

  reproduction SQL: add --repro <file> to save it
```

Add `--repro repro.sql` to save the reproduction. It holds the schema, the two
remaining rows, the migration and one check query, and runs on an empty database
(`sqlite3 :memory: < repro.sql`).

The fixed migration (foreign keys off during the rebuild, then
`PRAGMA foreign_key_check`) passes with exit code 0:

```sh
node dist/src/bin/rowwitness.js rehearse -c examples/cascade.json -m examples/blog/add-email.fixed.sql
```

To use the `rowwitness` command anywhere, run `npm install -g .` from the checkout
(this installs it on your machine), or `npm pack` and install the tarball in a project.

## Writing a case

A case is a JSON file ([schema](schema/case.schema.json), [reference](docs/case-format.md)):

```json
{
  "$schema": "../schema/case.schema.json",
  "version": 1,
  "name": "cascade",
  "schema": "blog/schema.sql",
  "migration": "blog/add-email.broken.sql",
  "seed": 42,
  "rows": { "authors": 3, "posts": 6 },
  "preserve": [{ "table": "authors" }, { "table": "posts" }],
  "renames": { "tables": {}, "columns": {} }
}
```

`preserve` defaults to every non-key field and every foreign key of the table.
Intentional renames go in `renames` (`"tables": {"authors": "writers"}`,
`"columns": {"posts.title": "headline"}`), so a declared rename passes and an
undeclared one fails as `schema_incompatible`.

## CLI

```text
rowwitness rehearse --config <case.json> [--seed n] [--migration file.sql]
                    [--format human|json|markdown] [--repro file.sql]
                    [--max-attempts n] [--no-reduce] [--allow-root dir]
rowwitness validate --config <case.json>
rowwitness ci-recipe [--config <case.json>]
```

Exit codes: `0` pass, `1` fail, `2` inconclusive, `3` usage or configuration error,
`4` internal error. JSON output follows the versioned schema
`rowwitness.report/v1`. Details: [docs/cli.md](docs/cli.md).

## MCP server

`rowwitness-mcp` speaks MCP over stdio and writes its logs to stderr. It exposes
one read-only tool, `rehearse_migration`, which takes a case file path or an inline
case, an optional replacement migration, a seed, and returns the human report
plus the JSON report as structured content.

It only reads files inside the folders listed in `ROWWITNESS_ALLOWED_ROOTS`
(separated by `:` on macOS/Linux, `;` on Windows; default: its working directory).

Configuration for four clients is in [examples/clients](examples/clients/).
Replace `/path/to/rowwitness` with your checkout and `/path/to/your/project`
with the folder that holds your cases.

**Claude Code** — `.mcp.json` at the project root:

```json
{
  "mcpServers": {
    "rowwitness": {
      "command": "node",
      "args": ["/path/to/rowwitness/dist/src/bin/rowwitness-mcp.js"],
      "env": { "ROWWITNESS_ALLOWED_ROOTS": "/path/to/your/project" }
    }
  }
}
```

**OpenAI Codex** — `.codex/config.toml` (trusted projects) or `~/.codex/config.toml`:

```toml
[mcp_servers.rowwitness]
command = "node"
args = ["/path/to/rowwitness/dist/src/bin/rowwitness-mcp.js"]

[mcp_servers.rowwitness.env]
ROWWITNESS_ALLOWED_ROOTS = "/path/to/your/project"
```

**Google Antigravity** — `.agents/mcp_config.json` in the workspace or
`~/.gemini/config/mcp_config.json`:

```json
{
  "mcpServers": {
    "rowwitness": {
      "command": "node",
      "args": ["/path/to/rowwitness/dist/src/bin/rowwitness-mcp.js"],
      "env": { "ROWWITNESS_ALLOWED_ROOTS": "/path/to/your/project" },
      "cwd": "/path/to/your/project"
    }
  }
}
```

**Cursor** — `.cursor/mcp.json` in the project or `~/.cursor/mcp.json`: same JSON
as Claude Code.

### Client compatibility

| Client | Config format | Status |
| --- | --- | --- |
| Claude Code | `.mcp.json` | pending: not run in the client yet |
| OpenAI Codex | `.codex/config.toml` | pending: not run in the client yet |
| Google Antigravity | `.agents/mcp_config.json` | pending: not run in the client yet |
| Cursor | `.cursor/mcp.json` | pending: not run in the client yet |

What has been verified: the server passes an MCP protocol test with the official
SDK client (`npm run test:mcp`: initialize, list tools, call the tool, reject a
path outside the allowed folders, logs on stderr). That proves the protocol, not
any client. See [examples/clients/README.md](examples/clients/README.md) for how
each client will be checked.

## How it compares

| | RowWitness | RehearseDB | pytest-mrt | Atlas `migrate lint` |
| --- | --- | --- | --- | --- |
| Data used | synthetic rows from a seed | a copy of your real database | your test fixtures | none (static analysis) |
| Catches a cascade delete that raises no error | yes, by checking rows | yes, by hashing rows | partly (rollback focus) | only patterns it knows |
| Detects a child moved to another parent with equal counts | yes | not documented | no | no |
| Minimal reproduction | yes, shrinks to the fewest rows | no | no | no |
| Stack | Node/TypeScript CLI + MCP, no native modules | MCP server | Python, Alembic/Django | Go binary |

The value: you can run it in CI and inside a coding agent without handing it
production data, and a failure arrives as a two-row script instead of a diff of
thousands of rows. Sources and notes: [docs/alternatives.md](docs/alternatives.md).

## Limitations

- Every seeded table needs a single `INTEGER PRIMARY KEY`; composite keys, composite
  foreign keys, `WITHOUT ROWID` and virtual tables are reported as
  `unsupported_schema` (inconclusive), never as a pass.
- Synthetic data follows column types and foreign keys only. `CHECK` constraints,
  `UNIQUE` combinations across columns and triggers may reject rows
  (`seed_rejected`); use the `values` pools in the case to steer them.
- SQLite only, up to 200 rows per table and 2,000 rows in total.
- The guard that blocks `ATTACH`, `VACUUM INTO` and `load_extension` is lexical,
  because `node:sqlite` has no authorizer hook. Only rehearse migrations you would
  be willing to run.

## Development

```sh
npm ci
npm run build
npm test          # unit and integration tests (node:test)
npm run demo      # broken migration -> 2-row repro -> fixed migration passes
npm run test:mcp  # MCP protocol test with the official SDK client
```

See [CONTRIBUTING.md](CONTRIBUTING.md), [docs/architecture.md](docs/architecture.md)
and the [roadmap](ROADMAP.md). Spanish version: [README.es.md](README.es.md).

## License

MIT (proposed, see [docs/license-proposal.md](docs/license-proposal.md)).
