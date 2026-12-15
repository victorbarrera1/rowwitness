import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Prng } from '../src/engine/prng.js';

test('same seed gives the same sequence', () => {
  const a = new Prng(42);
  const b = new Prng(42);
  const sa = Array.from({ length: 20 }, () => a.int(0, 1000));
  const sb = Array.from({ length: 20 }, () => b.int(0, 1000));
  assert.deepEqual(sa, sb);
});

test('different seeds diverge', () => {
  const a = Array.from({ length: 10 }, ((p) => () => p.next())(new Prng(1)));
  const b = Array.from({ length: 10 }, ((p) => () => p.next())(new Prng(2)));
  assert.notDeepEqual(a, b);
});

test('int stays within bounds and covers them', () => {
  const p = new Prng(7);
  const seen = new Set<number>();
  for (let i = 0; i < 500; i += 1) {
    const v = p.int(3, 6);
    assert.ok(v >= 3 && v <= 6);
    seen.add(v);
  }
  assert.deepEqual([...seen].sort(), [3, 4, 5, 6]);
});

test('rejects non integer seeds and empty picks', () => {
  assert.throws(() => new Prng(1.5), TypeError);
  assert.throws(() => new Prng(1).pick([]), RangeError);
  assert.throws(() => new Prng(1).int(5, 4), RangeError);
});
