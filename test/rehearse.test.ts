import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { loadCaseFile, parseCase, withMigrationFile } from '../src/engine/config.js';
import { rehearseCase } from '../src/engine/run.js';
import { BLOG_SCHEMA, EXAMPLES } from './helpers.js';

const example = (name: string) => loadCaseFile(path.join(EXAMPLES, `${name}.json`));
const inline = (migration: string, extra: Record<string, unknown> = {}) =>
  parseCase(
    {
      version: 1,
      schema: { sql: BLOG_SCHEMA },
      migration: { sql: migration },
      rows: { authors: 3, posts: 6 },
      preserve: [{ table: 'authors' }, { table: 'posts' }],
      ...extra,
    },
    { baseDir: null },
  );

// Acceptance: a correct migration and a declared rename pass.
test('a correct migration passes', () => {
  const r = rehearseCase(example('add-column'));
  assert.equal(r.status, 'pass');
  assert.equal(r.category, 'preserved');
  assert.deepEqual(r.findings, []);
  assert.equal(r.reduction, undefined);
});

test('a declared rename passes', () => {
  const r = rehearseCase(example('rename'));
  assert.equal(r.status, 'pass', r.summary);
});

test('the same rename without a rename map is a schema incompatibility', () => {
  const r = rehearseCase(example('rename-undeclared'));
  assert.equal(r.status, 'fail');
  assert.equal(r.category, 'schema_incompatible');
  assert.ok(r.findings.some((f) => f.kind === 'missing_table' && f.table === 'authors'));
  assert.ok(r.findings.some((f) => f.kind === 'missing_column' && f.column === 'title'));
});

// Acceptance: a technically successful cascade loses data and shrinks to 1 parent + 1 child.
test('cascade migration fails for data loss and shrinks to one parent and one child', () => {
  const r = rehearseCase(example('cascade'), { seed: 42 });
  assert.equal(r.status, 'fail');
  assert.equal(r.category, 'data_loss');
  assert.equal(r.error, undefined, 'the SQL itself must not error');
  assert.equal(r.counts['posts']?.after, 0);
  assert.equal(r.counts['authors']?.after, r.counts['authors']?.before);
  const kept = r.reduction?.rows ?? [];
  assert.equal(kept.length, 2);
  assert.equal(kept.filter((k) => k.table === 'authors').length, 1);
  assert.equal(kept.filter((k) => k.table === 'posts').length, 1);
  assert.equal(r.reduction?.exhausted, false);
});

test('cascade shrinks to one parent and one child for other seeds too', () => {
  for (const seed of [1, 7, 99, 2026]) {
    const r = rehearseCase(example('cascade'), { seed });
    assert.equal(r.category, 'data_loss', `seed ${seed}`);
    assert.equal(r.reduction?.finalRows, 2, `seed ${seed}`);
  }
});

test('the fixed cascade migration passes', () => {
  const c = withMigrationFile(example('cascade'), path.join(EXAMPLES, 'blog', 'add-email.fixed.sql'), [EXAMPLES]);
  const r = rehearseCase(c, { seed: 42 });
  assert.equal(r.status, 'pass', r.summary);
});

test('the reproduction SQL shows the loss in a clean database', () => {
  const r = rehearseCase(example('cascade'), { seed: 42 });
  const sql = r.repro?.sql ?? '';
  assert.match(sql, /INSERT INTO "authors"/);
  assert.match(sql, /INSERT INTO "posts"/);
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(sql);
    const n = db.prepare('SELECT COUNT(*) AS n FROM posts').get() as { n: number };
    assert.equal(n.n, 0);
  } finally {
    db.close();
  }
});

// Acceptance: moving a child to another parent without changing row counts is detected.
test('a child moved to another parent is detected with equal row counts', () => {
  const r = rehearseCase(example('reparent'), { seed: 42 });
  assert.equal(r.status, 'fail');
  assert.equal(r.category, 'link_changed');
  assert.equal(r.counts['posts']?.before, r.counts['posts']?.after);
  assert.ok(r.findings.every((f) => f.kind === 'link_changed'));
  assert.ok((r.reduction?.finalRows ?? 99) <= 3);
});

test('the fixed reparent migration passes', () => {
  const r = rehearseCase(example('reparent-fixed'), { seed: 42 });
  assert.equal(r.status, 'pass', r.summary);
});

test('a single UPDATE that reparents one post is detected', () => {
  const r = rehearseCase(inline('UPDATE posts SET author_id = CASE WHEN author_id = 1 THEN 2 ELSE 1 END WHERE id = 1;'));
  assert.equal(r.category, 'link_changed');
  assert.equal(r.findings.length, 1);
});

// Acceptance: an unsupported schema is inconclusive.
test('an unsupported schema is inconclusive', () => {
  const r = rehearseCase(example('unsupported'));
  assert.equal(r.status, 'inconclusive');
  assert.equal(r.category, 'unsupported_schema');
  assert.match((r.problems ?? []).join('\n'), /INTEGER PRIMARY KEY/);
});

test('an SQL error is reported apart from data loss', () => {
  const r = rehearseCase(example('not-null'));
  assert.equal(r.status, 'fail');
  assert.equal(r.category, 'sql_error');
  assert.equal(r.error?.stage, 'migration');
  assert.match(r.error?.message ?? '', /NOT NULL/);
});

test('changed field values are detected', () => {
  const r = rehearseCase(inline("UPDATE authors SET name = upper(name) WHERE id = 2;"));
  assert.equal(r.category, 'field_changed');
  assert.equal(r.reduction?.finalRows, 1);
});

test('fields can be left out of the preservation rules', () => {
  const r = rehearseCase(
    inline('UPDATE authors SET name = upper(name);', { preserve: [{ table: 'authors', fields: [] }] }),
  );
  assert.equal(r.status, 'pass');
});

test('links left dangling with foreign keys off are detected', () => {
  const r = rehearseCase(
    inline('PRAGMA foreign_keys = OFF; DELETE FROM authors WHERE id = 1; PRAGMA foreign_keys = ON;', {
      preserve: [{ table: 'posts' }],
    }),
  );
  assert.equal(r.status, 'fail');
  assert.ok(r.findings.some((f) => f.kind === 'dangling_link'), JSON.stringify(r.findings));
});

test('rows rejected by a CHECK constraint make the result inconclusive', () => {
  const schema = "CREATE TABLE t (id INTEGER PRIMARY KEY, s TEXT NOT NULL CHECK (s IN ('a','b')));";
  const base = {
    version: 1,
    schema: { sql: schema },
    migration: { sql: 'ALTER TABLE t ADD COLUMN x TEXT;' },
    preserve: [{ table: 't' }],
  };
  const r1 = rehearseCase(parseCase(base, { baseDir: null }));
  assert.equal(r1.status, 'inconclusive');
  assert.equal(r1.category, 'seed_rejected');
  const r2 = rehearseCase(parseCase({ ...base, values: { 't.s': ['a', 'b'] } }, { baseDir: null }));
  assert.equal(r2.status, 'pass');
});

test('a broken initial schema is inconclusive', () => {
  const r = rehearseCase(
    parseCase(
      { version: 1, schema: { sql: 'CREATE TABL nope;' }, migration: { sql: 'SELECT 1;' }, preserve: [{ table: 'x' }] },
      { baseDir: null },
    ),
  );
  assert.equal(r.status, 'inconclusive');
  assert.equal(r.category, 'schema_error');
});

test('same seed gives the same report, another seed another dataset', () => {
  const a = rehearseCase(example('reparent'), { seed: 5 });
  const b = rehearseCase(example('reparent'), { seed: 5 });
  const c = rehearseCase(example('reparent'), { seed: 6 });
  const strip = (r: typeof a) => ({ ...r, durationMs: 0 });
  assert.deepEqual(strip(a), strip(b));
  assert.notDeepEqual(a.repro?.sql, c.repro?.sql);
});

test('reduction can be turned off and bounded', () => {
  const off = rehearseCase(example('cascade'), { reduce: false });
  assert.equal(off.reduction, undefined);
  assert.match(off.repro?.sql ?? '', /INSERT INTO "posts"/);
  const tight = rehearseCase(example('cascade'), { maxAttempts: 1 });
  assert.equal(tight.reduction?.attempts, 1);
  assert.equal(tight.reduction?.exhausted, true);
});

test('a new case that follows the schema works without examples', () => {
  const r = rehearseCase(
    parseCase(
      {
        version: 1,
        name: 'orders',
        schema: {
          sql: `CREATE TABLE customers (id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE);
                CREATE TABLE orders (id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE, total REAL NOT NULL);
                CREATE TABLE items (id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE, sku TEXT NOT NULL);`,
        },
        migration: { sql: 'DELETE FROM customers WHERE id = 2;' },
        rows: { customers: 4, orders: 8, items: 16 },
        preserve: [{ table: 'items' }],
      },
      { baseDir: null },
    ),
  );
  assert.equal(r.category, 'data_loss');
  // One customer, one order and one item are enough to show the loss.
  assert.equal(r.reduction?.finalRows, 3);
});
