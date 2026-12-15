import type { DatabaseSync } from 'node:sqlite';
import { Prng } from './prng.js';
import type { SchemaInfo, TableInfo } from './schema.js';
import { quoteIdent, sqlLiteral, type SqlValue } from './sql.js';

export interface RowRef {
  table: string;
  key: number;
}

export interface SyntheticRow extends RowRef {
  /** Column values in insert order, generated columns excluded. */
  values: Record<string, SqlValue>;
  /** Rows this row points at through its foreign keys. */
  parents: RowRef[];
}

export interface Dataset {
  order: string[];
  rows: SyntheticRow[];
}

export type ValuePools = Record<string, ReadonlyArray<string | number | null>>;

export interface GenerateOptions {
  seed: number;
  rows: Record<string, number>;
  /** Allowed values per "table.column", used to satisfy CHECK constraints. */
  values?: ValuePools;
}

/** Build a deterministic synthetic dataset for the planned tables. */
export function generateDataset(schema: SchemaInfo, order: string[], options: GenerateOptions): Dataset {
  const rng = new Prng(options.seed);
  const keysByTable = new Map<string, number[]>();
  const rows: SyntheticRow[] = [];
  for (const tableName of order) {
    const table = schema.tables.get(tableName) as TableInfo;
    const count = options.rows[tableName] ?? 0;
    const keys: number[] = [];
    keysByTable.set(tableName, keys);
    for (let i = 1; i <= count; i += 1) {
      const values: Record<string, SqlValue> = {};
      const parents: RowRef[] = [];
      for (const col of table.columns) {
        if (col.generated) continue;
        if (col.name === table.integerKey) {
          values[col.name] = i;
          continue;
        }
        const fk = table.foreignKeys.find((f) => f.column === col.name);
        if (fk) {
          const candidates = fk.parentTable === tableName ? keys.slice() : (keysByTable.get(fk.parentTable) ?? []);
          if (candidates.length === 0) {
            // Only reachable for self references on the first row.
            values[col.name] = col.notNull ? i : null;
            if (col.notNull) parents.push({ table: fk.parentTable, key: i });
            continue;
          }
          const parentKey = rng.pick(candidates);
          values[col.name] = parentKey;
          if (!(fk.parentTable === tableName && parentKey === i)) {
            parents.push({ table: fk.parentTable, key: parentKey });
          }
          continue;
        }
        const pool = options.values?.[`${tableName}.${col.name}`];
        if (pool && pool.length > 0) {
          values[col.name] = rng.pick(pool);
          continue;
        }
        values[col.name] = syntheticValue(col.type, tableName, col.name, i, rng);
      }
      keys.push(i);
      rows.push({ table: tableName, key: i, values, parents });
    }
  }
  return { order, rows };
}

function syntheticValue(type: string, table: string, column: string, i: number, rng: Prng): SqlValue {
  if (type.includes('BOOL')) return rng.int(0, 1);
  if (type.includes('DATE') || type.includes('TIME')) {
    const day = String(rng.int(1, 28)).padStart(2, '0');
    return `2026-01-${day}`;
  }
  if (type.includes('INT')) return rng.int(1, 999);
  if (type.includes('REAL') || type.includes('FLOA') || type.includes('DOUB')) {
    return Math.round(rng.int(100, 99999)) / 100;
  }
  if (type.includes('NUMERIC') || type.includes('DECIMAL')) return rng.int(1, 999);
  if (type.includes('BLOB')) return new Uint8Array([i & 0xff, rng.int(0, 255)]);
  return `${table}-${column}-${i}-${rng.int(100, 999)}`;
}

/** SQL INSERT statement for one synthetic row. */
export function insertStatement(row: SyntheticRow): string {
  const cols = Object.keys(row.values);
  const vals = cols.map((c) => sqlLiteral(row.values[c] as SqlValue));
  return `INSERT INTO ${quoteIdent(row.table)} (${cols.map(quoteIdent).join(', ')}) VALUES (${vals.join(', ')});`;
}

/** Insert rows in dataset order (parents before children). */
export function seedRows(db: DatabaseSync, rows: readonly SyntheticRow[]): void {
  for (const row of rows) db.exec(insertStatement(row));
}

/**
 * Keep the subset closed under "needs its parent": removing a row also
 * removes every row that depends on it, directly or transitively.
 */
export function removeWithDependents(rows: readonly SyntheticRow[], remove: ReadonlySet<string>): SyntheticRow[] {
  const gone = new Set(remove);
  let changed = true;
  while (changed) {
    changed = false;
    for (const r of rows) {
      const id = refId(r);
      if (gone.has(id)) continue;
      if (r.parents.some((p) => gone.has(refId(p)))) {
        gone.add(id);
        changed = true;
      }
    }
  }
  return rows.filter((r) => !gone.has(refId(r)));
}

export function refId(ref: RowRef): string {
  return `${ref.table}#${ref.key}`;
}
