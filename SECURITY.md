# Running RowWitness safely

Use SQL and dependencies you trust. A rehearsal executes actual SQL, including the baseline. RowWitness opens a fresh in-memory SQLite connection with extensions disabled. File-backed cases restrict paths to allowed roots. A keyword check rejects ATTACH, DETACH, VACUUM INTO and load_extension. On Node releases with SQLite authorization hooks, the engine also denies attachment and detachment at prepare time.

These measures reduce accidental access. Hostile SQL or JavaScript can still consume resources. SQLite may use temporary storage. A test case can include sensitive literals. The SQL and JSON reports can contain complete source migrations, field values, filenames and error text. Review them before sharing.

- Run CI on disposable, least-privileged workers with timeouts. Avoid exposing secrets or a writable token to unreviewed code. Use the read-only summary by default.
- Keep MCP roots narrow. Grant access only to a dedicated folder of reviewed fixtures. The server accepts inline SQL. Run it in an isolated environment if the client receives untrusted prompts.
- Use `--project-orm` only when you trust the local dependency tree. This opt-in loads executable JavaScript.
- Review a generated replay and use an empty temporary database. Keep backups and test separately with realistic application data.

## Report an issue

Use the repository's private vulnerability reporting option when available. If it is unavailable, ask the maintainer for a private contact channel without disclosing details publicly. Include your Node and RowWitness versions and a synthetic example. Keep production data, credentials and private schema details out of reports.
