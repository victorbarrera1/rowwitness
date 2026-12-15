# Drizzle SQLite migrations

## Choose the execution context

A table rebuild can behave differently inside an ORM transaction. In [the demo](../examples/drizzle/0001_rebuild.sql), `PRAGMA foreign_keys=OFF` runs after `BEGIN`. [SQLite leaves the setting unchanged inside a transaction](https://www.sqlite.org/pragma.html#pragma_foreign_keys). Dropping the original parent invokes the cascade, even though its replacement has the same IDs. [Drizzle issue 5782](https://github.com/drizzle-team/drizzle-orm/issues/5782) is a related report.

| Mode | Execution |
| --- | --- |
| `sql` | Executes your script as supplied. Use it for scripts that manage their own transactions. |
| `transaction` | Surrounds the migration with one outer BEGIN and COMMIT. |
| `drizzle` | Calls [SQLiteSyncDialect.migrate](https://github.com/drizzle-team/drizzle-orm/blob/0.45.4/drizzle-orm/src/sqlite-core/dialect.ts). The session prepares and runs its statements with Node's SQLite library. |

The package pins Drizzle ORM 0.45.4. The local CLI can explicitly load a stable 0.45.x from the working directory with `--project-orm`. That option executes installed JavaScript. Use it only in trusted checkouts. Reports include the source and version. No Drizzle config or application entry point is needed.

## Test a folder

```sh
npx rowwitness drizzle --dir drizzle
npx rowwitness drizzle --dir drizzle --pending 2 --format markdown
npx rowwitness drizzle --dir drizzle --base origin/main --project-orm --repro replay.sql
```

The folder must contain a SQLite `meta/_journal.json` and a `<tag>.sql` for each entry. Separate statements with `--> statement-breakpoint`. A step with multiple statements is rejected to avoid a partial run. A trigger body may contain multiple statements within one CREATE TRIGGER.

1. RowWitness runs earlier migrations against a new database, including the default Drizzle ledger.
2. It generates data for the resulting user tables. The ledger is excluded from the seed and preservation rules.
3. It submits every pending migration to the sync migrator in one batch. The replay includes the transaction boundaries and bound ledger writes.
4. It checks the final state of the batch. Intermediate changes that are undone before the last migration may go undetected.

The default batch is the last entry. `--pending N` requires at least one prior migration. `--base REV` reads the previous journal and SQL with Git and rejects rewritten history, a missing base or zero new entries. Fetch the base first. The starting journal must be committed at the same path. Tags must be unique and timestamps strictly increasing. Journal size is limited to 1 MB, migration count to 1,000 and combined SQL to 10 MB.

To choose specific rows and fields, put a [case file](case-format.md) next to the folder and run `rehearse -c case.json`.

```json
{
  "version": 1,
  "drizzle": { "folder": "drizzle", "pending": 1 },
  "rows": { "chats": 3, "notes": 6 },
  "preserve": "all"
}
```

For a standalone schema and a single migration use `"runner": "drizzle"` with `schema` and `migration`. The schema runs as plain SQL and must have no existing ledger.

## Scope

This integration models synchronous SQLite with the default migration table and journal format above. It cannot reproduce every driver, D1, remote libSQL, custom session hooks, custom ledgers, journal-free layouts or Drizzle v1. Check the runner and SQLite version in each report. The fixture's direct ADD COLUMN fix is specific to that change.
