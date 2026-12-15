import type { DatabaseSync } from 'node:sqlite';
import { quoteIdent } from './sql.js';

export interface ColumnInfo {
  name: string;
  /** Declared type, upper case, may be empty. */
  type: string;
  notNull: boolean;
  /** Position inside the primary key, 0 when not part of it. */
  pk: number;
  /** True for generated (virtual or stored) columns, which cannot be inserted. */
  generated: boolean;
}

export interface ForeignKeyInfo {
  column: string;
  parentTable: string;
  /** Referenced column; null means "the parent primary key". */
  parentColumn: string | null;
  onDelete: string;
  onUpdate: string;
}

export interface TableInfo {
  name: string;
  columns: ColumnInfo[];
  /** Name of the INTEGER PRIMARY KEY column, when the table has one. */
  integerKey: string | null;
  primaryKey: string | null;
  foreignKeys: ForeignKeyInfo[];
  withoutRowid: boolean;
  virtual: boolean;
}

export interface SchemaInfo {
  tables: Map<string, TableInfo>;
}

interface MasterRow {
  name: string;
  sql: string | null;
}

/** Read user tables (sqlite_* internals excluded) from an open database. */
export function readSchema(db: DatabaseSync): SchemaInfo {
  const masters = db
    .prepare(
      "SELECT name, sql FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name",
    )
    .all() as unknown as MasterRow[];
  const tables = new Map<string, TableInfo>();
  for (const m of masters) {
    const sql = (m.sql ?? '').toUpperCase();
    const virtual = /^\s*CREATE\s+VIRTUAL\s+TABLE/.test(sql);
    const withoutRowid = /\)\s*(STRICT\s*,\s*)?WITHOUT\s+ROWID\b/.test(sql);
    const columns = virtual ? [] : readColumns(db, m.name);
    const pkCols = columns.filter((c) => c.pk > 0);
    const only = pkCols.length === 1 ? pkCols[0] : undefined;
    const integerKey = only && only.type === 'INTEGER' && !withoutRowid ? only.name : null;
    const primaryKey =
      only && !withoutRowid && /^(INTEGER|INT|TEXT|UUID|VARCHAR(?:\(\d+\))?)$/.test(only.type) ? only.name : null;
    tables.set(m.name, {
      primaryKey,
      name: m.name,
      columns,
      integerKey,
      foreignKeys: virtual ? [] : readForeignKeys(db, m.name),
      withoutRowid,
      virtual,
    });
  }
  return { tables };
}

interface XInfoRow {
  name: string;
  type: string;
  notnull: number;
  pk: number;
  hidden: number;
}

function readColumns(db: DatabaseSync, table: string): ColumnInfo[] {
  const rows = db.prepare(`PRAGMA table_xinfo(${quoteIdent(table)})`).all() as unknown as XInfoRow[];
  return rows.map((r) => ({
    name: r.name,
    type: (r.type ?? '').toUpperCase().trim(),
    notNull: r.notnull === 1,
    pk: r.pk,
    generated: r.hidden === 2 || r.hidden === 3,
  }));
}

interface FkRow {
  id: number;
  seq: number;
  table: string;
  from: string;
  to: string | null;
  on_update: string;
  on_delete: string;
}

function readForeignKeys(db: DatabaseSync, table: string): ForeignKeyInfo[] {
  const rows = db.prepare(`PRAGMA foreign_key_list(${quoteIdent(table)})`).all() as unknown as FkRow[];
  const byId = new Map<number, FkRow[]>();
  for (const r of rows) {
    const list = byId.get(r.id) ?? [];
    list.push(r);
    byId.set(r.id, list);
  }
  const out: ForeignKeyInfo[] = [];
  for (const group of byId.values()) {
    const first = group[0] as FkRow;
    if (group.length > 1) {
      // Composite keys are reported with a joined column name so the
      // support check can explain them; they are not generated.
      out.push({
        column: group.map((g) => g.from).join(','),
        parentTable: first.table,
        parentColumn: group.map((g) => g.to ?? '').join(','),
        onDelete: first.on_delete,
        onUpdate: first.on_update,
      });
      continue;
    }
    out.push({
      column: first.from,
      parentTable: first.table,
      parentColumn: first.to,
      onDelete: first.on_delete,
      onUpdate: first.on_update,
    });
  }
  return out;
}

export interface SupportProblem {
  table: string;
  reason: string;
}

/**
 * Check that the tables to seed fit the supported model: one supported
 * PRIMARY KEY per table and single column foreign keys pointing at that key,
 * with no cycle between different tables. Returns tables in insert order.
 */
export function planTables(
  schema: SchemaInfo,
  seeded: ReadonlySet<string>,
): { order: string[]; problems: SupportProblem[] } {
  const problems: SupportProblem[] = [];
  for (const name of seeded) {
    const t = schema.tables.get(name);
    if (!t) {
      problems.push({ table: name, reason: 'table does not exist in the initial schema' });
      continue;
    }
    if (t.virtual) problems.push({ table: name, reason: 'virtual tables are not supported' });
    if (t.withoutRowid) problems.push({ table: name, reason: 'WITHOUT ROWID tables are not supported' });
    if (!t.virtual && !t.withoutRowid && !t.primaryKey) {
      problems.push({ table: name, reason: 'needs a single INTEGER PRIMARY KEY or text/UUID primary key' });
    }
    for (const fk of t.foreignKeys) {
      if (fk.column.includes(',')) {
        problems.push({ table: name, reason: `composite foreign key (${fk.column}) is not supported` });
        continue;
      }
      const parent = schema.tables.get(fk.parentTable);
      if (!parent) {
        problems.push({ table: name, reason: `foreign key ${fk.column} points at missing table ${fk.parentTable}` });
        continue;
      }
      if (fk.parentColumn !== null && fk.parentColumn !== parent.primaryKey) {
        problems.push({
          table: name,
          reason: `foreign key ${fk.column} must reference the INTEGER PRIMARY KEY or text/UUID primary key of ${fk.parentTable}`,
        });
      }
      if (fk.column === t.primaryKey && fk.parentTable === name) {
        problems.push({ table: name, reason: 'self-referencing primary keys are not supported' });
      }
      const fkCol = t.columns.find((c) => c.name === fk.column);
      if (!seeded.has(fk.parentTable) && fkCol?.notNull) {
        problems.push({
          table: name,
          reason: `parent table ${fk.parentTable} has 0 rows but ${fk.column} is NOT NULL`,
        });
      }
    }
  }

  // Topological order (parents first). Self references are fine.
  const order: string[] = [];
  const state = new Map<string, 'visiting' | 'done'>();
  const visit = (name: string, path: string[]): void => {
    const s = state.get(name);
    if (s === 'done') return;
    if (s === 'visiting') {
      problems.push({ table: name, reason: `foreign key cycle: ${[...path, name].join(' -> ')}` });
      return;
    }
    state.set(name, 'visiting');
    const t = schema.tables.get(name);
    for (const fk of t?.foreignKeys ?? []) {
      if (fk.parentTable !== name && seeded.has(fk.parentTable)) visit(fk.parentTable, [...path, name]);
    }
    state.set(name, 'done');
    order.push(name);
  };
  for (const name of [...seeded].sort()) {
    if (schema.tables.has(name)) visit(name, []);
  }
  return { order, problems };
}
