-- Composite primary keys are outside the supported model for now.
CREATE TABLE memberships (
  user_id  INTEGER NOT NULL,
  group_id INTEGER NOT NULL,
  role     TEXT NOT NULL,
  PRIMARY KEY (user_id, group_id)
);
