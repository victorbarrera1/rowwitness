# Alternatives and positioning

Research done in December 2026 by reading each project's own page or documentation.
Claims below describe what those pages say, not tests run against the tools.

| Project | What it does | Difference from RowWitness |
| --- | --- | --- |
| **RehearseDB** (MCP server listed on MCP Market) | Copies a real SQLite database with the backup API, runs the migration on the copy and compares row hashes; read-only MCP tools. | Needs a real database; RowWitness generates synthetic data from a seed, so it can run in CI and in an agent without production data. No minimization documented. |
| **pytest-mrt** | pytest plugin for Alembic and Django that checks migrations, focused on rollback and data loss. | Python and ORM-bound; RowWitness takes plain SQL, adds parent-link and rename checks, and minimizes failures. |
| **Atlas `migrate lint`** | Static analysis of migration files; flags destructive changes such as dropped tables or columns. | Does not run the migration, so it cannot see a cascade triggered by a table rebuild that looks safe. RowWitness runs it and checks the rows. |
| **D1 / SQLite cascade write-ups** (e.g. a post on Cloudflare D1 by brachkow) | Explain that `DROP TABLE` with foreign keys on deletes children through `ON DELETE CASCADE`. | Documentation of the bug class RowWitness detects; the `cascade` example reproduces it. |
| **KanadeK/sqlite-rehearsal** (GitHub) | Name suggests a similar idea. | **Not read**: the page could not be fetched during research. To be reviewed before publication. |

## Where RowWitness differs

1. **Synthetic, seeded data**: deterministic rows from a seed; no copy of real data.
2. **Declared preservation**: rows, parent links and fields you list, with a rename
   map so intentional renames pass and undeclared ones fail.
3. **Link checks with equal counts**: a child that moves to another parent fails as
   `link_changed` even when every table keeps its row count.
4. **Automatic minimization**: a failure shrinks to the fewest rows that still fail,
   delivered as a runnable SQL script.
5. **Honest outcomes**: unsupported schemas are `inconclusive`, never a pass.
6. **Zero native modules**: Node's built-in `node:sqlite`; one npm install, CLI and MCP.
