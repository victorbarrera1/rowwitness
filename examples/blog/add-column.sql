-- A plain, safe migration: add a nullable column.
ALTER TABLE posts ADD COLUMN summary TEXT;
