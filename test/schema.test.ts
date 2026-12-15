import './helpers.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openScratchDb } from '../src/engine/db.js';
import { planTables, readSchema } from '../src/engine/schema.js';

function schemaOf(sql: string) {
  const db = openScratchDb(true);
  try {
    db.exec(sql);
    return readSchema(db);
  } finally {
    db.close();
  }
}

test('reads integer keys and foreign keys', () => {
  const s = schemaOf(`
    CREATE TABLE a (id INTEGER PRIMARY KEY, n TEXT);
    CREATE TABLE b (id INTEGER PRIMARY KEY, a_id INTEGER REFERENCES a(id) ON DELETE CASCADE);`);
  assert.equal(s.tables.get('a')?.integerKey, 'id');
  const fk = s.tables.get('b')?.foreignKeys[0];
  assert.equal(fk?.parentTable, 'a');
  assert.equal(fk?.onDelete, 'CASCADE');
});

test('orders parents before children', () => {
  const s = schemaOf(`
    CREATE TABLE c (id INTEGER PRIMARY KEY, b_id INTEGER REFERENCES b(id));
    CREATE TABLE b (id INTEGER PRIMARY KEY, a_id INTEGER REFERENCES a(id));
    CREATE TABLE a (id INTEGER PRIMARY KEY);`);
  const { order, problems } = planTables(s, new Set(['a', 'b', 'c']));
  assert.deepEqual(problems, []);
  assert.deepEqual(order, ['a', 'b', 'c']);
});

test('accepts self references', () => {
  const s = schemaOf('CREATE TABLE node (id INTEGER PRIMARY KEY, parent_id INTEGER REFERENCES node(id));');
  assert.deepEqual(planTables(s, new Set(['node'])).problems, []);
});

test('accepts text keys and flags composite keys, WITHOUT ROWID and cycles', () => {
  const s = schemaOf(`
    CREATE TABLE m (u INTEGER, g INTEGER, PRIMARY KEY (u, g));
    CREATE TABLE w (id INTEGER PRIMARY KEY, v TEXT) WITHOUT ROWID;
    CREATE TABLE t (code TEXT PRIMARY KEY);
    CREATE TABLE x (id INTEGER PRIMARY KEY, y_id INTEGER REFERENCES y(id));
    CREATE TABLE y (id INTEGER PRIMARY KEY, x_id INTEGER REFERENCES x(id));`);
  const { problems } = planTables(s, new Set(['m', 'w', 't', 'x', 'y']));
  const text = problems.map((p) => `${p.table}: ${p.reason}`).join('\n');
  assert.match(text, /m: needs a single INTEGER PRIMARY KEY/);
  assert.match(text, /w: WITHOUT ROWID/);
  assert.equal(s.tables.get('t')?.primaryKey, 'code');
  assert.ok(!problems.some((p) => p.table === 't'));
  assert.match(text, /cycle/);
});

test('flags foreign keys that do not target the integer key', () => {
  const s = schemaOf(`
    CREATE TABLE a (id INTEGER PRIMARY KEY, code TEXT UNIQUE);
    CREATE TABLE b (id INTEGER PRIMARY KEY, a_code TEXT REFERENCES a(code));`);
  const { problems } = planTables(s, new Set(['a', 'b']));
  assert.match(problems[0]?.reason ?? '', /must reference the INTEGER PRIMARY KEY/);
});

test('a NOT NULL link to an unseeded table is a problem', () => {
  const s = schemaOf(`
    CREATE TABLE a (id INTEGER PRIMARY KEY);
    CREATE TABLE b (id INTEGER PRIMARY KEY, a_id INTEGER NOT NULL REFERENCES a(id));`);
  const { problems } = planTables(s, new Set(['b']));
  assert.match(problems[0]?.reason ?? '', /has 0 rows/);
});
