# Architecture

```text
case.json ──► config (zod, allowed folders) ──► plan (schema analysis)
                                                   │
                         seed ──► generator ──► synthetic rows
                                                   │
                ┌──────────── rehearse (fresh :memory: DB each time) ───────────┐
                │ schema → insert rows → snapshot → migration → checks           │
                └────────────────────────────────────────────────────────────────┘
                                                   │ fail
                                   reducer (re-rehearses from scratch)
                                                   │
                         report (rowwitness.report/v1) + reproduction SQL
                                                   │
                    CLI (human / json / markdown)      MCP tool rehearse_migration
```

| Module | Role |
| --- | --- |
| `src/engine/config.ts` | validates the case with zod, resolves SQL files inside allowed folders (real paths, so symlinks cannot escape), enforces size and row limits |
| `src/engine/schema.ts` | reads `sqlite_schema`, `table_xinfo` and `foreign_key_list`; orders tables parents-first and lists what it cannot seed |
| `src/engine/prng.ts` | mulberry32 generator, so the same seed gives the same rows on every platform |
| `src/engine/generate.ts` | builds rows in topological order; every foreign key points at a row that exists |
| `src/engine/db.ts` | opens `:memory:` databases with extensions disabled |
| `src/engine/sql.ts` | quoting, literals, and the lexical guard against `ATTACH`, `DETACH`, `VACUUM INTO`, `load_extension` |
| `src/engine/rehearse.ts` | one attempt: run, snapshot, compare by key with the rename map, `PRAGMA foreign_key_check`, categorize |
| `src/engine/reduce.ts` | shrinks a failing dataset |
| `src/engine/repro.ts` | writes the self-contained reproduction script |
| `src/engine/run.ts` | orchestrates and builds the report |
| `src/cli/*` | argument parsing, formats, exit codes, CI recipe |
| `src/mcp/server.ts` | MCP tool over stdio |

## Classification

1. The case is invalid → exit 3, no rehearsal.
2. The schema has unsupported features → `unsupported_schema` (inconclusive).
3. The initial schema fails, or the synthetic rows are rejected → `schema_error` /
   `seed_rejected` (inconclusive). The migration was never tested.
4. The migration raises an error → `sql_error` (fail).
5. A preserved table or column is gone and no rename was declared → `schema_incompatible` (fail).
6. Otherwise the findings decide, in this priority: `data_loss` (row lost) >
   `link_changed` > `dangling_link` > `field_changed`. No findings → `preserved` (pass).

## Reduction criterion

RowWitness uses a complement-only variant of delta debugging:

1. Split the current rows into *n* chunks (start with *n* = 2).
2. Try removing each chunk. Removing a row also removes every row that depends on
   it through a foreign key, so each candidate is a valid dataset.
3. Rehearse the candidate **from scratch** in a new database.
4. Keep the removal only if the run fails with the **same signature**: the same
   category on the same first affected table (for `sql_error`, the same error text
   with numbers normalized). Then coarsen again (*n* − 1).
5. If no chunk can be removed, split finer (2*n*). Stop when chunks are single rows
   and none can be removed (1-minimal), or when the attempt budget runs out.

The budget defaults to 200 rehearsals (`--max-attempts`, `reduce.maxAttempts`).
When it runs out, the report sets `reduction.exhausted: true` and keeps the smallest
failing set found so far. The final set is rehearsed once more so the findings in
the report match it exactly. `schema_incompatible` is not reduced, because it does
not depend on the data.

Examples with seed 42: the cascade case shrinks from 9 to 2 rows in 4 attempts;
the reparent case from 10 to 3 rows in 14 attempts (a post plus the two authors it
was swapped between).

## Safety

- Every attempt uses a new in-memory database; nothing is written to disk except
  the reports you ask for.
- Extensions are disabled, and the lexical guard refuses `ATTACH`, `DETACH`,
  `VACUUM INTO` and `load_extension` before running anything. It is not a sandbox:
  `node:sqlite` exposes no authorizer, so treat migrations as code you trust.
- Only synthetic data is used. No real database is opened or copied.
