import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reduceRows } from '../src/engine/reduce.js';
import type { SyntheticRow } from '../src/engine/generate.js';

const row = (table: string, key: number, parents: Array<[string, number]> = []): SyntheticRow => ({
  table,
  key,
  values: {},
  parents: parents.map(([t, k]) => ({ table: t, key: k })),
});

test('shrinks to the rows the failure needs, parents included', () => {
  const rows = [
    row('a', 1),
    row('a', 2),
    row('a', 3),
    row('b', 1, [['a', 1]]),
    row('b', 2, [['a', 3]]),
    row('b', 3, [['a', 2]]),
  ];
  // Failure needs b#2, which needs a#3.
  const res = reduceRows(rows, (c) => c.some((r) => r.table === 'b' && r.key === 2), 100);
  assert.deepEqual(
    res.rows.map((r) => `${r.table}#${r.key}`),
    ['a#3', 'b#2'],
  );
  assert.equal(res.exhausted, false);
});

test('stops at the attempt budget and says so', () => {
  const rows = Array.from({ length: 30 }, (_, i) => row('t', i + 1));
  const res = reduceRows(rows, (c) => c.some((r) => r.key === 17), 3);
  assert.equal(res.attempts, 3);
  assert.equal(res.exhausted, true);
  assert.ok(res.rows.some((r) => r.key === 17));
});

test('never offers an empty candidate', () => {
  const rows = [row('t', 1), row('t', 2)];
  const res = reduceRows(rows, (c) => {
    assert.ok(c.length > 0);
    return true;
  }, 10);
  assert.equal(res.rows.length, 1);
});
