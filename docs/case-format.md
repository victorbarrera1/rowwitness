# Case format (version 1)

A case describes one rehearsal: the starting schema, the migration and what must
survive it. Editors validate it through `schema/case.schema.json`
(`"$schema": "../schema/case.schema.json"`), and `rowwitness validate --config` checks
it from the command line.

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `version` | `1` | required | case format version |
| `name`, `description` | string | file name / none | shown in reports |
| `schema` | SQL source | required | initial schema (`CREATE TABLE`, indexes, triggers) |
| `migration` | SQL source | required | the migration under test |
| `seed` | integer | `42` | seed for the synthetic rows; `--seed` overrides it |
| `defaultRows` | 0–200 | `3` | rows per table when `rows` does not name it |
| `rows` | `{table: 0–200}` | | rows per table; `0` leaves a table empty |
| `values` | `{"table.column": [values]}` | | pool to pick from, e.g. to satisfy a `CHECK` |
| `preserve` | list of rules | required | what must survive (see below) |
| `renames.tables` | `{old: new}` | | intentional table renames |
| `renames.columns` | `{"table.old": new}` | | intentional column renames |
| `foreignKeys` | boolean | `true` | value of `PRAGMA foreign_keys` while the migration runs |
| `reduce.enabled` | boolean | `true` | shrink failures |
| `reduce.maxAttempts` | 1–10000 | `200` | rehearsals the reducer may spend |

**SQL source**: a relative path ending in `.sql` (resolved from the case file's
folder), `{ "file": "path.sql" }`, or `{ "sql": "..." }` inline. Files must sit
inside an allowed folder: the case file's folder, the working folder, or one given
with `--allow-root` (CLI) or `ROWWITNESS_ALLOWED_ROOTS` (MCP). Symbolic links that
lead outside are refused. Each file is limited to 1 MB.

**Limits**: 200 rows per table, 2,000 rows in total.

## Preservation rules

```json
{ "table": "posts", "key": "id", "fields": ["title"], "links": "all" }
```

- `table`: table name before the migration.
- `key`: column that identifies a row; defaults to the table's `INTEGER PRIMARY KEY`.
- `fields`: `"all"` (default: every column that is neither the key nor a foreign
  key) or a list. A preserved field must keep its exact value.
- `links`: `"all"` (default: every foreign key column) or a list. A preserved link
  must keep pointing at the same parent key.

After the migration, RowWitness looks each row up by key in the renamed table and
column (from `renames`), and reports `row_lost`, `link_changed`, `field_changed`,
`missing_table` or `missing_column`. It also runs `PRAGMA foreign_key_check` and
reports `dangling_link`. New columns and new tables are ignored.

## Supported schemas

Each table that receives rows needs exactly one `INTEGER PRIMARY KEY` column, and
each foreign key must be a single column pointing at that key. Self references are
fine. Composite keys, composite foreign keys, `WITHOUT ROWID` tables, virtual
tables, foreign keys to missing tables and cycles of required (`NOT NULL`) links
make the result `unsupported_schema` (inconclusive). Tables you do not seed
(`rows: 0`) are not checked for these rules unless a seeded table depends on them.
