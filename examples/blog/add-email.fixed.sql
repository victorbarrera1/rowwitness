-- Same rebuild, done the way the SQLite docs describe: turn foreign keys off
-- outside the transaction, rebuild, check, then turn them back on.
PRAGMA foreign_keys = OFF;
BEGIN;
CREATE TABLE authors_new (
  id    INTEGER PRIMARY KEY,
  name  TEXT NOT NULL,
  email TEXT
);
INSERT INTO authors_new (id, name) SELECT id, name FROM authors;
DROP TABLE authors;
ALTER TABLE authors_new RENAME TO authors;
PRAGMA foreign_key_check;
COMMIT;
PRAGMA foreign_keys = ON;
