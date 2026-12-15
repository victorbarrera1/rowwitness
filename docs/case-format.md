# Case files

A version 1 case describes the starting database, the migration and what should survive. [JSON Schema](../schema/case.schema.json) provides editor completion. When installed from npm, point `$schema` at the corresponding `node_modules/rowwitness/schema/case.schema.json`.

Save this self-contained example as `check.json`. Run `npx rowwitness rehearse -c check.json`. It should fail with `link_changed` even though the count stays at six.

```json
{
  "version": 1,
  "name": "notes-move",
  "schema": {
    "sql": "CREATE TABLE chats(id INTEGER PRIMARY KEY); CREATE TABLE notes(id TEXT PRIMARY KEY, chat_id INTEGER REFERENCES chats(id), body TEXT);"
  },
  "migration": { "sql": "UPDATE notes SET chat_id = 1 WHERE chat_id = 2;" },
  "rows": { "chats": 3, "notes": 6 },
  "preserve": "all"
}
```

## Inputs

- Provide `schema` and `migration` as inline `{"sql":"..."}`, a path string ending in `.sql` or `{"file":"before.sql"}`. Paths resolve from the JSON file, within its folder by default. Each SQL input is capped at 1,000,000 bytes.
- `runner` defaults to `sql`. Choose `transaction` for an outer transaction or `drizzle` for a standalone candidate using Drizzle's sync migrator. For a journal, replace all three settings with `"drizzle":{"folder":"drizzle","pending":1}`. See [the execution guide](drizzle.md).
- `foreignKeys` defaults to true. Your script can change the setting when SQLite allows it. RowWitness also queries `PRAGMA foreign_key_check` after execution.
- `seed` defaults to 42. `defaultRows` defaults to 3 per user table, including unprotected tables. `rows` overrides individual counts. Limits are 200 per table and 2,000 in total. Set unneeded tables to 0 and leave them outside your preservation rules.
- `values` maps `table.column` to a pool of strings, numbers or nulls for ordinary fields. For example, `{"orders.status":["open","paid"]}` can satisfy a CHECK constraint. Keys and links are generated separately. Complex checks or pre-existing data can cause `seed_rejected`.
- `reduce` accepts `enabled` and `maxAttempts`. Defaults are true and 200. [Reduction details](cli.md).

## Specify what must survive

`"preserve":"all"` selects all baseline user tables. To allow an intentional transformation, list only the checks you want. For example, merge these properties into a case with appropriate SQL.

```json
{
  "preserve": [
    { "table": "chats", "fields": ["title"], "allowDrop": ["old_title_idx"] },
    { "table": "notes", "links": ["chat_id"], "fields": [] }
  ],
  "renames": {
    "tables": { "notes": "messages" },
    "columns": { "notes.chat_id": "conversation_id" }
  }
}
```

- Each rule checks the original identities. Extra rows are allowed. `key` defaults to the primary key. A custom identity must be unique and non-null, stored as text or a safe integer.
- `fields` defaults to `"all"`, covering ordinary columns other than identity, generated and foreign key columns. `links` defaults to all declared foreign keys. Empty arrays disable the respective checks.
- Original table names go on the left of rename mappings, including column paths. New names go on the right.
- A protected table also protects explicitly created indexes and triggers. `allowDrop` exempts listed names. Implicit SQLite indexes and changes to definitions under the same name are outside this check.
- RowWitness checks link values and dangling references. It does not compare every constraint definition, verify future writes or infer business rules.

## Understand coverage

Generated primary keys support `INTEGER`, `INT`, `TEXT`, `UUID` and `VARCHAR` with an optional length. Text IDs have a deterministic UUIDv4 shape. Each foreign key must target one primary key column. Composite keys, virtual tables, `WITHOUT ROWID` and cycles across tables cannot be seeded.

Each link distributes children across a shuffled set of parent keys. Multiple links to the same table rotate the order. The report measures the inserted database. Use at least as many children as parents to exercise each parent. In a self-referencing chain, a leaf may remain uncovered by design. Narrow the declared rules only if that relationship can safely be excluded. Full parent coverage does not imply every combination of relationships or values was tested.
