-- Intentional renames. RowWitness passes this only when the case declares them.
ALTER TABLE authors RENAME TO writers;
ALTER TABLE posts RENAME COLUMN title TO headline;
