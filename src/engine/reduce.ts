import { refId, removeWithDependents, type SyntheticRow } from './generate.js';

export interface ReduceResult {
  rows: SyntheticRow[];
  /** Rehearsals run by the reducer (the original failing run not included). */
  attempts: number;
  /** True when the attempt budget ran out before a 1-minimal set was reached. */
  exhausted: boolean;
}

/**
 * Shrink a failing dataset while it keeps failing the same way.
 *
 * Criterion (a variant of delta debugging that only tries complements):
 * split the current rows into n chunks and try removing each chunk. Removing
 * a row also removes every row that depends on it through a foreign key, so
 * each candidate is a valid dataset. When a removal keeps the failure, keep
 * it and coarsen again; when none does, split finer. The loop ends when no
 * single row can be removed (1-minimal) or the attempt budget is spent.
 * Every candidate is rehearsed from scratch by the caller.
 */
export function reduceRows(
  start: readonly SyntheticRow[],
  stillFails: (rows: SyntheticRow[]) => boolean,
  maxAttempts: number,
): ReduceResult {
  let current = start.slice();
  let attempts = 0;
  let n = 2;
  while (current.length >= 2) {
    const chunkSize = Math.ceil(current.length / n);
    let reduced = false;
    for (let i = 0; i < current.length; i += chunkSize) {
      const chunk = new Set(current.slice(i, i + chunkSize).map(refId));
      const candidate = removeWithDependents(current, chunk);
      if (candidate.length === 0 || candidate.length === current.length) continue;
      if (attempts >= maxAttempts) return { rows: current, attempts, exhausted: true };
      attempts += 1;
      if (stillFails(candidate)) {
        current = candidate;
        n = Math.max(n - 1, 2);
        reduced = true;
        break;
      }
    }
    if (!reduced) {
      if (chunkSize <= 1) break;
      n = Math.min(current.length, n * 2);
    }
  }
  return { rows: current, attempts, exhausted: false };
}
