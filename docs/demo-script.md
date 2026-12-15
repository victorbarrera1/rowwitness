# 20-second demo script

Goal: show a migration that runs without error next to the row it lost, the defect
reproduced with 2 records, then the fixed migration passing. Record a terminal at
100×30 with a large font. `npm run demo` runs the same three steps and checks them.

| Time | Screen | Command / action | Caption |
| --- | --- | --- | --- |
| 0–3 s | `examples/blog/add-email.broken.sql` open, the `DROP TABLE authors` line highlighted | — | "This migration runs without a single error." |
| 3–9 s | terminal | `rowwitness rehearse --config examples/cascade.json --seed 42 --repro repro.sql` | "But 6 of 6 posts are gone." Pause on `posts 6 → 0` and `9 -> 2 rows`. |
| 9–14 s | terminal | `sqlite3 :memory: < repro.sql` (or `cat repro.sql`) | "Reproduced with 2 rows: one author, one post. The check prints 0." |
| 14–20 s | terminal | `rowwitness rehearse -c examples/cascade.json -m examples/blog/add-email.fixed.sql` | "Foreign keys off during the rebuild: PASS, exit 0." |

Tips: hide the prompt path, run `clear` between steps, and keep the exit code in
the prompt (`echo $?`) so viewers see 1 then 0. Use only the synthetic example data.
