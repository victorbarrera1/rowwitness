-- Same rebuild with matching column lists.
PRAGMA foreign_keys = OFF;
BEGIN;
CREATE TABLE posts_new (
  id        INTEGER PRIMARY KEY,
  author_id INTEGER NOT NULL REFERENCES authors(id),
  editor_id INTEGER NOT NULL REFERENCES authors(id),
  title     TEXT NOT NULL,
  published INTEGER NOT NULL DEFAULT 0
);
INSERT INTO posts_new (id, author_id, editor_id, title)
  SELECT id, author_id, editor_id, title FROM posts;
DROP TABLE posts;
ALTER TABLE posts_new RENAME TO posts;
COMMIT;
PRAGMA foreign_keys = ON;
