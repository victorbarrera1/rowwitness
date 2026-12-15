# Changelog

All notable changes follow [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and [Semantic Versioning](https://semver.org/).

## [0.1.0] - 2026-12-15

### Added

- Rehearsal engine: fresh in-memory SQLite database per attempt, deterministic
  synthetic rows from a seed, checks of preserved rows, parent links and fields,
  table and column rename maps, `PRAGMA foreign_key_check`.
- Outcomes: pass (`preserved`), fail (`data_loss`, `link_changed`, `field_changed`,
  `dangling_link`, `sql_error`, `schema_incompatible`), inconclusive
  (`unsupported_schema`, `schema_error`, `seed_rejected`).
- Reducer that shrinks a failure to a 1-minimal set of rows, with an attempt budget,
  and a self-contained reproduction SQL script.
- CLI `rowwitness` with `rehearse`, `validate` and `ci-recipe`; human, JSON
  (`rowwitness.report/v1`) and Markdown output; documented exit codes.
- MCP server `rowwitness-mcp` over stdio with the read-only tool `rehearse_migration`,
  limited to allowed folders.
- Examples: cascade delete, declared and undeclared renames, NOT NULL column,
  reparented children, unsupported composite key; client configurations for
  Claude Code, Codex, Antigravity and Cursor (not yet verified in the clients).
