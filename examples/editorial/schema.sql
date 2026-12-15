-- Posts point at two authors: the writer and the editor.
CREATE TABLE authors (
  id   INTEGER PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE posts (
  id        INTEGER PRIMARY KEY,
  author_id INTEGER NOT NULL REFERENCES authors(id),
  editor_id INTEGER NOT NULL REFERENCES authors(id),
  title     TEXT NOT NULL
);
