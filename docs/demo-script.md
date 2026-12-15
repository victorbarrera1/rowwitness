# A one-minute demo

From a source checkout, run `npm ci` followed by `npm run build`. The examples use only synthetic data.

1. Run `node dist/src/bin/rowwitness.js demo`. Show the three chats and six missing notes. Explain why changing foreign key enforcement inside a transaction has no effect. Then show the six surviving notes in the control.
2. Run `node dist/src/bin/rowwitness.js rehearse -c examples/drizzle.json --repro demo.sql`. Expect exit 1. Open the new file and find the two synthetic inserts, Drizzle ledger and final check. Review the script before replaying it against an empty database.
3. Run `node dist/src/bin/rowwitness.js rehearse -c examples/reparent.json`. The counts are unchanged. Read the old and new author of post 1. Exit 1 is expected.
4. Finish with `node dist/src/bin/rowwitness.js rehearse -c examples/reparent-fixed.json`. This should exit 0.

The [Drizzle guide](drizzle.md) explains the runner. The [comparison](alternatives.md) covers these fixtures and other tools.
