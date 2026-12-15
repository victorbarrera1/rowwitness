# Roadmap

## 0.1.0 (this release)

- Rehearse a migration on synthetic, seeded data in fresh in-memory SQLite databases.
- Check rows, parent links and fields, with table and column rename maps.
- Classify pass / fail / inconclusive; shrink failures to a minimal SQL repro.
- CLI with human, JSON (`rowwitness.report/v1`) and Markdown output; CI recipe.
- Local MCP server over stdio with the `rehearse_migration` tool.

## Next

- **0.2**: run a folder of migrations in order (`migrations/*.sql`) and report the
  first one that loses data; `--watch` for local development.
- **0.2**: verify the four client configurations in Claude Code, Codex, Antigravity
  and Cursor and record the evidence.
- **0.3**: seeding for composite primary keys and composite foreign keys; respect
  simple `CHECK` constraints automatically instead of needing `values` pools.
- **0.3**: down-migration round trip (up → down → compare).
- **0.4**: optional property-style runs over many seeds (`--seeds 1..100`) with the
  first failing seed reported.
- Later: a Postgres backend behind the same case format, if there is demand.

Ideas and votes go in GitHub Discussions once the repository is public.
