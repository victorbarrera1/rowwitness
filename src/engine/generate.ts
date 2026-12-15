import { createHash } from 'node:crypto';
import type { RowKey } from './types.js';
import type { DatabaseSync } from 'node:sqlite';
import { Prng } from './prng.js';
import type { SchemaInfo, TableInfo } from './schema.js';
import { quoteIdent, sqlLiteral, type SqlValue } from './sql.js';

export interface RowRef {
  table: string;
  key: RowKey;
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

/** Stable UUIDv4-shaped test IDs, never production identifiers. */
function syntheticKey(table: TableInfo, i: number, seed: number): RowKey {
  const type = table.columns.find((c) => c.name === table.primaryKey)?.type;
  if (type === 'INTEGER' || type === 'INT') return i;
  const bytes = createHash('sha256')
    .update(JSON.stringify([table.name, seed, i]))
    .digest();
  bytes[6] = (bytes[6]! & 15) | 64;
  bytes[8] = (bytes[8]! & 63) | 128;
  const h = bytes.subarray(0, 16).toString('hex');
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-');
}

/** Build a deterministic synthetic dataset for the planned tables. */
export function generateDataset(schema: SchemaInfo, order: string[], options: GenerateOptions): Dataset {
  const rng = new Prng(options.seed);
  const keysByTable = new Map<string, RowKey[]>();
  const rows: SyntheticRow[] = [];
  for (const tableName of order) {
    const table = schema.tables.get(tableName) as TableInfo;
    const count = options.rows[tableName] ?? 0;
    const keys: RowKey[] = [];
    // A permutation per parent, rotated for sibling FKs (e.g. writer and editor).
    const links = new Map<string, RowKey[]>();
    const rotations = new Map<string, number>();
    const permutations = new Map<string, RowKey[]>();
    for (const fk of table.foreignKeys) {
      if (fk.parentTable === tableName) continue;
      let pool = permutations.get(fk.parentTable);
      if (!pool) {
        pool = [...(keysByTable.get(fk.parentTable) ?? [])];
        for (let j = pool.length - 1; j > 0; j--) {
          const k = rng.int(0, j);
          [pool[j], pool[k]] = [pool[k]!, pool[j]!];
        }
        permutations.set(fk.parentTable, pool);
      }
      const offset = (rotations.get(fk.parentTable) ?? 0) % (pool.length || 1);
      rotations.set(fk.parentTable, offset + 1);
      links.set(fk.column, [...pool.slice(offset), ...pool.slice(0, offset)]);
    }
    keysByTable.set(tableName, keys);
    for (let i = 1; i <= count; i += 1) {
      const values: Record<string, SqlValue> = Object.create(null);
      let key = syntheticKey(table, i, options.seed);
      const parents: RowRef[] = [];
      for (const col of table.columns) {
        if (col.generated) continue;
        const fk = table.foreignKeys.find((f) => f.column === col.name);
        if (fk) {
          const pool = links.get(col.name);
          const parentKey =
            fk.parentTable === tableName
              ? (keys.at(-1) ?? (col.notNull ? key : null))
              : (pool?.[(i - 1) % pool.length] ?? null);
          if (col.name === table.primaryKey && parentKey !== null) key = parentKey;
          values[col.name] = parentKey;
          if (parentKey !== null && !(fk.parentTable === tableName && parentKey === key)) {
            parents.push({ table: fk.parentTable, key: parentKey });
          }
          continue;
        }
        if (col.name === table.primaryKey) {
          values[col.name] = key;
          continue;
        }
        const pool = options.values?.[`${tableName}.${col.name}`];
        if (pool && pool.length > 0) {
          values[col.name] = rng.pick(pool);
          continue;
        }
        values[col.name] = syntheticValue(col.type, tableName, col.name, i, rng);
      }
      keys.push(key);
      rows.push({ table: tableName, key, values, parents });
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
  return typeof ref.key === 'number' ? `${ref.table}#${ref.key}` : JSON.stringify([ref.table, ref.key]);
}
