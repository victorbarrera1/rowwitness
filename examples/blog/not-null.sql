-- Fails at the SQL level: a NOT NULL column needs a default on existing rows.
ALTER TABLE posts ADD COLUMN slug TEXT NOT NULL;
