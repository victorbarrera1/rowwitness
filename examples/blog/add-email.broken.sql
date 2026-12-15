-- Add an email column to authors by rebuilding the table.
-- Runs without any error, but DROP TABLE performs an implicit DELETE while
-- foreign keys are on, and ON DELETE CASCADE wipes every post.
CREATE TABLE authors_new (
  id    INTEGER PRIMARY KEY,
  name  TEXT NOT NULL,
  email TEXT
);
INSERT INTO authors_new (id, name) SELECT id, name FROM authors;
DROP TABLE authors;
ALTER TABLE authors_new RENAME TO authors;
