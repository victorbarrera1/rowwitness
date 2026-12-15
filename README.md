# RowWitness

**Catch SQLite migrations that succeed and still lose data.** RowWitness seeds an in-memory database, runs your SQL or Drizzle migrations, and checks which rows, fields, relationships, indexes and triggers survived. It can turn a failure into a short SQL script you can attach to a bug report.

[Español](README.es.md) · [Drizzle](docs/drizzle.md) · [Case files](docs/case-format.md) · [CLI and report](docs/cli.md) · [GitHub Actions](docs/github.md)

## See it fail, then pass

Requires Node.js 22.13 or later. From this checkout, run the following commands.

```sh
npm ci
npm run demo:drizzle
```

With the published npm version you can also run `npx --yes rowwitness@0.2.0 demo`. To try a release tarball locally, install it with `npm install -D ./rowwitness-0.2.0.tgz` and run `npx rowwitness demo`.

The [example](examples/drizzle.json) rebuilds a chat table inside Drizzle's SQLite transaction. The statements succeed. The chat IDs survive. A cascade removes every note.

```text
FAIL  data_loss
  table  before  after
  chats       3      3
  notes       6      0

  reduced example: 9 -> 2 rows in 7 attempts
```

The demo then runs a [control migration](examples/drizzle-fixed.json) using `ADD COLUMN`. All six notes survive. The command exits successfully when both results match expectations.

## Check your migrations

After installing RowWitness as a dev dependency, point it at a Drizzle SQLite folder containing `meta/_journal.json`. At least one earlier migration must build the baseline.

```sh
npx rowwitness drizzle --dir ./drizzle
npx rowwitness drizzle --dir ./drizzle --base origin/main --repro repro.sql
```

The first command tests the last journal entry. The second tests the entire batch added since a fetched Git revision. The default uses the real synchronous migrator from `drizzle-orm@0.45.4` with an in-memory `node:sqlite` session. Use `--project-orm` in a trusted project to load its installed 0.45.x version. [Execution model and limitations](docs/drizzle.md).

For standalone SQL, save this as `db/check.json` beside the two SQL files.

```json
{
  "version": 1,
  "schema": "before.sql",
  "migration": "change.sql",
  "preserve": "all"
}
```

```sh
npx rowwitness validate -c db/check.json
npx rowwitness rehearse -c db/check.json --repro repro.sql
npx rowwitness rehearse -c db/check.json -m db/fixed.sql --format json
```

A failing rehearsal exits 1. If a replay is available, `--repro` creates a new file and refuses to overwrite it. Review that SQL before running `sqlite3 :memory: < repro.sql` in a POSIX shell. Use only trusted SQL. A replay includes the source migrations.

## When row counts are misleading

In [this migration](examples/editorial/add-published.broken.sql), the INSERT and SELECT lists switch the author and editor. All six posts survive. Every foreign key still points at a valid author.

```sh
node dist/src/bin/rowwitness.js rehearse -c examples/reparent.json
```

```text
FAIL  link_changed
  posts #1: editor_id moved from authors #3 to #4
  posts #1: author_id moved from authors #4 to #3
```

Try [the fix](examples/reparent-fixed.json) or [a rebuild that loses an index and trigger](examples/objects.json). See [the comparison with sqlite-doctor](docs/alternatives.md) for eight reproducible cases.

## Automate it

- **GitHub Actions** — Run `npx rowwitness ci-recipe --config db/check.json` for a PR workflow with a summary and downloadable report. The [action](action.yml) supports an optional updatable comment. The generated workflow references the matching release tag.
- **ES modules** — Import `loadCaseFile` and `rehearseCase` from `rowwitness`. The [CLI reference](docs/cli.md) includes a runnable example and the JSON contract.
- **MCP** — Start `rowwitness-mcp` over stdio in the project root. Ask `rehearse_migration` to run `{"config":"db/check.json"}`. Limit access with `ROWWITNESS_ALLOWED_ROOTS`. [Source checkout client examples](examples/clients/README.md).

## Read the result

| Exit | Meaning |
| --- | --- |
| 0 | All declared checks passed for these inputs. |
| 1 | A change violated a preservation rule or the migration failed. |
| 2 | Inconclusive. Check coverage, seed constraints or unsupported schema features. |
| 3 / 4 | Configuration or usage problem / internal error. |

The generator supports single-column integer and text/UUID primary keys and simple foreign keys. It reports how many parents each protected link exercised. A gap prevents a clean pass. Composite keys, virtual tables, `WITHOUT ROWID` and cycles between tables are outside the generator's scope. Named indexes and triggers are compared by name, kind and owner. A definition change under the same name can go undetected.

A passing sample covers the generated data and declared rules. Keep backups and test with application-specific fixtures. Follow the [security guidance](SECURITY.md) when running in CI.

[Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)
