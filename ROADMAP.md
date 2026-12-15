# Roadmap

## In 0.2.0

Single-column integer and text identities, SQLite journal batches with the Drizzle sync migrator, relation coverage, named index and trigger checks, reduced replays, a composite GitHub Action and an MCP tool.

## What would help next

- Collect small synthetic reproductions of unsupported schemas, especially composite join keys and self-references.
- Test explicit business invariants, such as the sum of line items across a table split.
- Evaluate comparisons of index and trigger definitions after renames.
- Add driver-specific fixtures before expanding the supported Drizzle versions or execution models.

Please include a baseline, candidate migration, expected result, actual report and runner version in a feature request. Remove real data first.
