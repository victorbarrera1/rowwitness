# Architecture

All entry points share the synchronous engine in `src/engine`. The CLI, MCP tool and action use the same report structure. The CLI returns status codes. The action applies a configurable policy after writing outputs.

1. `config.ts` validates the case and reads SQL within the configured roots. `cli/base.ts` performs read-only Git queries to compare journal history.
2. `runner.ts` executes SQL directly, in a transaction, or via the synchronous Drizzle dialect. A temporary connection exposes the baseline to `schema.ts`. The planner resolves names and orders tables by foreign-key dependencies.
3. `generate.ts` produces deterministic values for a given seed and version. Parent pools are shuffled once per child/parent pair. Sibling columns rotate through the pool. `coverage.ts` counts the parents actually referenced after inserts and records explicitly named schema objects.
4. `rehearse.ts` snapshots protected values in maps using the stored key type. It applies the candidate, checks table and column mappings, compares identities, fields and parent keys, looks for lost objects and runs SQLite's foreign key check. Findings take precedence over a coverage gap.
5. `run.ts` and `reduce.ts` remove groups of synthetic rows and their dependents. Each attempt opens a fresh database. The final confirmation records the SQL trace for `repro.ts`. The original counts remain in the report, separate from the reduced witness.

The Drizzle path has an independent integration test in `test/drizzle-adapter.test.mjs`. It uses the public SQL.js migrator, the same seed and a separate WebAssembly SQLite build for both regression and control. SQL.js is a development dependency.

See [case semantics](case-format.md), [report details](cli.md) and [security boundaries](../SECURITY.md).
