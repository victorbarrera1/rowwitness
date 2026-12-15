import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openScratchDb } from '../src/engine/db.js';
import { generateDataset, refId, removeWithDependents, seedRows } from '../src/engine/generate.js';
import { planTables, readSchema } from '../src/engine/schema.js';
import { BLOG_SCHEMA } from './helpers.js';

function setup(sql: string, rows: Record<string, number>) {
  const db = openScratchDb(true);
  db.exec(sql);
  const schema = readSchema(db);
  const { order } = planTables(schema, new Set(Object.keys(rows)));
  return { db, schema, order };
}

test('dataset is deterministic for a seed', () => {
  const { db, schema, order } = setup(BLOG_SCHEMA, { authors: 3, posts: 5 });
  db.close();
  const a = generateDataset(schema, order, { seed: 42, rows: { authors: 3, posts: 5 } });
  const b = generateDataset(schema, order, { seed: 42, rows: { authors: 3, posts: 5 } });
  const c = generateDataset(schema, order, { seed: 43, rows: { authors: 3, posts: 5 } });
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
});

test('generated rows insert cleanly with foreign keys on', () => {
  const { db, schema, order } = setup(BLOG_SCHEMA, { authors: 4, posts: 10 });
  const ds = generateDataset(schema, order, { seed: 1, rows: { authors: 4, posts: 10 } });
  seedRows(db, ds.rows);
  const n = db.prepare('SELECT COUNT(*) AS n FROM posts').get() as { n: number };
  assert.equal(n.n, 10);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  db.close();
  for (const r of ds.rows.filter((x) => x.table === 'posts')) {
    assert.equal(r.parents.length, 1);
    assert.equal(r.parents[0]?.table, 'authors');
  }
});

test('value pools satisfy CHECK constraints', () => {
  const sql = "CREATE TABLE t (id INTEGER PRIMARY KEY, status TEXT NOT NULL CHECK (status IN ('a','b')));";
  const { db, schema, order } = setup(sql, { t: 6 });
  const ds = generateDataset(schema, order, { seed: 5, rows: { t: 6 }, values: { 't.status': ['a', 'b'] } });
  seedRows(db, ds.rows);
  db.close();
  assert.ok(ds.rows.every((r) => r.values['status'] === 'a' || r.values['status'] === 'b'));
});

test('self references point at earlier rows', () => {
  const sql = 'CREATE TABLE node (id INTEGER PRIMARY KEY, parent_id INTEGER REFERENCES node(id));';
  const { db, schema, order } = setup(sql, { node: 5 });
  const ds = generateDataset(schema, order, { seed: 9, rows: { node: 5 } });
  seedRows(db, ds.rows);
  db.close();
  assert.equal(ds.rows[0]?.values['parent_id'], null);
  for (const r of ds.rows.slice(1)) assert.ok((r.values['parent_id'] as number) < Number(r.key));
});

test('removing a parent removes its dependents', () => {
  const { db, schema, order } = setup(BLOG_SCHEMA, { authors: 2, posts: 6 });
  db.close();
  const ds = generateDataset(schema, order, { seed: 3, rows: { authors: 2, posts: 6 } });
  const left = removeWithDependents(ds.rows, new Set(['authors#1']));
  assert.ok(left.every((r) => r.parents.every((p) => p.key !== 1 || p.table !== 'authors')));
  assert.ok(!left.some((r) => refId(r) === 'authors#1'));
});
