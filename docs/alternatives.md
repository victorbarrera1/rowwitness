# Comparing SQLite migration checks

[sqlite-doctor](https://github.com/kholdrex/sqlite-doctor#drizzle) analyzes migration SQL, including Drizzle workflows. [SQLite Rehearsal](https://github.com/KanadeK/sqlite-rehearsal) works with a copy of an existing database. [Atlas](https://www.atlasgo.io/testing/migrate) supports migration tests with data and assertions. RowWitness generates synthetic rows, tracks declared identities through the migration and returns a reduced SQL example for reproducible data failures.

## Eight fixtures

The following results are from RowWitness 0.2.0 and sqlite-doctor 0.3.0 on Windows. These are hand-picked examples from this repository. They do not measure detection rates on other projects.

| Case | RowWitness | sqlite-doctor findings |
| --- | --- | --- |
| cascade | data_loss | SQLD001 |
| cascade-fixed | preserved | none |
| reparent | link_changed | none |
| reparent-fixed | preserved | none |
| objects | object_lost | SQLD003 twice |
| drizzle | data_loss | SQLD002, SQLD001, SQLD002 |
| drizzle-fixed | preserved | none |
| add-column | preserved | none |

The [reparent case](../examples/reparent.json) swaps two valid references. Both columns still target existing authors, and six posts remain. The synthetic rows make the change of ownership observable. The cascade and missing objects cases also produce useful warnings in sqlite-doctor.

## Reproduce from source

```sh
npm ci
npm run build
cargo install sqlite-doctor --version 0.3.0 --locked
node scripts/compare.mjs
```

Alternatively pass the binary path to `node scripts/compare.mjs /path/to/sqlite-doctor`. The [script](../scripts/compare.mjs) runs the RowWitness API with each example case. It sends the schema and candidate SQL with foreign keys enabled to `sqlite-doctor --format json -`, adding explicit BEGIN and COMMIT around each Drizzle candidate to represent the transaction. This comparison uses the standard-input SQL interface. It excludes generated rows, ledger writes and the sqlite-doctor Drizzle adapter. A result of “none” means that invocation returned an empty findings list.
