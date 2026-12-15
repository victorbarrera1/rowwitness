import type { DatabaseSync } from 'node:sqlite';
import type { CaseConfig, PreserveRule } from './config.js';
import { ConfigError, MAX_TOTAL_ROWS } from './config.js';
import { openScratchDb } from './db.js';
import { generateDataset, seedRows, type Dataset, type SyntheticRow } from './generate.js';
import { planTables, readSchema, type SchemaInfo } from './schema.js';
import { quoteIdent, type SqlValue } from './sql.js';
import type { AttemptResult, Category, Finding } from './types.js';

/** A preserve rule with every column resolved against the initial schema. */
export interface ResolvedRule {
  table: string;
  afterTable: string;
  key: string;
  afterKey: string;
  fields: Array<{ column: string; afterColumn: string }>;
  links: Array<{ column: string; afterColumn: string; parentTable: string }>;
}

export interface Plan {
  config: CaseConfig;
  schema: SchemaInfo;
  order: string[];
  rows: Record<string, number>;
  rules: ResolvedRule[];
}

export type PlanResult =
  | { ok: true; plan: Plan }
  | { ok: false; category: 'schema_error' | 'unsupported_schema'; message: string; problems: string[] };

/** Load the initial schema once and work out what to seed and compare. */
export function buildPlan(config: CaseConfig): PlanResult {
  const db = openScratchDb(config.foreignKeys);
  let schema: SchemaInfo;
  try {
    db.exec(config.schemaSql);
    schema = readSchema(db);
  } catch (err) {
    return { ok: false, category: 'schema_error', message: `initial schema failed: ${errMessage(err)}`, problems: [] };
  } finally {
    db.close();
  }
  if (schema.tables.size === 0) {
    return { ok: false, category: 'schema_error', message: 'initial schema creates no table', problems: [] };
  }

  for (const t of Object.keys(config.rows)) {
    if (!schema.tables.has(t)) throw new ConfigError(`rows: table "${t}" is not in the initial schema`);
  }
  const rows: Record<string, number> = {};
  for (const t of schema.tables.keys()) {
    const n = config.rows[t] ?? config.defaultRows;
    if (n > 0) rows[t] = n;
  }
  const total = Object.values(rows).reduce((a, b) => a + b, 0);
  if (total > MAX_TOTAL_ROWS) {
    throw new ConfigError(`the case would seed ${total} rows; the limit is ${MAX_TOTAL_ROWS}`);
  }

  const { order, problems } = planTables(schema, new Set(Object.keys(rows)));
  if (problems.length) {
    return {
      ok: false,
      category: 'unsupported_schema',
      message: 'the initial schema uses features RowWitness cannot seed yet',
      problems: problems.map((p) => `${p.table}: ${p.reason}`),
    };
  }

  const rules = config.preserve.map((r) => resolveRule(r, schema, config));
  return { ok: true, plan: { config, schema, order, rows, rules } };
}

function resolveRule(rule: PreserveRule, schema: SchemaInfo, config: CaseConfig): ResolvedRule {
  const table = schema.tables.get(rule.table);
  if (!table) throw new ConfigError(`preserve: table "${rule.table}" is not in the initial schema`);
  const key = rule.key ?? table.integerKey;
  if (!key) throw new ConfigError(`preserve: table "${rule.table}" has no INTEGER PRIMARY KEY; set "key"`);
  const colNames = new Set(table.columns.map((c) => c.name));
  if (!colNames.has(key)) throw new ConfigError(`preserve: "${rule.table}" has no column "${key}"`);
  const fkCols = new Map(table.foreignKeys.filter((f) => !f.column.includes(',')).map((f) => [f.column, f]));

  const linkNames = rule.links === 'all' ? [...fkCols.keys()] : rule.links;
  for (const l of linkNames) {
    if (!fkCols.has(l)) throw new ConfigError(`preserve: "${rule.table}.${l}" is not a foreign key column`);
  }
  const fieldNames =
    rule.fields === 'all'
      ? table.columns.filter((c) => !c.generated && c.name !== key && !fkCols.has(c.name)).map((c) => c.name)
      : rule.fields;
  for (const f of fieldNames) {
    if (!colNames.has(f)) throw new ConfigError(`preserve: "${rule.table}" has no column "${f}"`);
  }
  const afterTable = config.renames.tables[rule.table] ?? rule.table;
  const after = (c: string): string => config.renames.columns[`${rule.table}.${c}`] ?? c;
  return {
    table: rule.table,
    afterTable,
    key,
    afterKey: after(key),
    fields: fieldNames.map((c) => ({ column: c, afterColumn: after(c) })),
    links: linkNames.map((c) => ({ column: c, afterColumn: after(c), parentTable: fkCols.get(c)!.parentTable })),
  };
}

/** Generate the full synthetic dataset for a plan. */
export function datasetFor(plan: Plan, seed: number): Dataset {
  return generateDataset(plan.schema, plan.order, {
    seed,
    rows: plan.rows,
    values: plan.config.values,
  });
}

type Snapshot = Map<number, Record<string, SqlValue>>;

/**
 * Run one rehearsal from scratch: fresh database, initial schema, the given
 * rows, the migration, then compare. Never reuses state between attempts.
 */
export function runAttempt(plan: Plan, rows: readonly SyntheticRow[]): AttemptResult {
  const { config } = plan;
  const db = openScratchDb(config.foreignKeys);
  try {
    try {
      db.exec(config.schemaSql);
    } catch (err) {
      return inconclusive('schema_error', { stage: 'schema', message: errMessage(err) });
    }
    try {
      seedRows(db, rows);
    } catch (err) {
      return inconclusive('seed_rejected', { stage: 'seed', message: errMessage(err) });
    }

    const before = new Map<string, Snapshot>();
    for (const rule of plan.rules) {
      before.set(rule.table, readRows(db, rule.table, rule.key, ruleColumns(rule, false)));
    }

    try {
      db.exec(config.migrationSql);
    } catch (err) {
      const counts: AttemptResult['counts'] = {};
      for (const [t, snap] of before) counts[t] = { before: snap.size, after: null };
      return {
        status: 'fail',
        category: 'sql_error',
        findings: [],
        error: { stage: 'migration', message: errMessage(err) },
        counts,
      };
    }

    const findings: Finding[] = [];
    const counts: AttemptResult['counts'] = {};
    for (const rule of plan.rules) {
      const snapBefore = before.get(rule.table) as Snapshot;
      const structural = checkStructure(db, rule);
      if (structural.length) {
        findings.push(...structural);
        counts[rule.table] = { before: snapBefore.size, after: null };
        continue;
      }
      const snapAfter = readRows(db, rule.afterTable, rule.afterKey, ruleColumns(rule, true));
      counts[rule.table] = { before: snapBefore.size, after: snapAfter.size };
      findings.push(...compareRule(rule, snapBefore, snapAfter));
    }
    findings.push(...danglingLinks(db));

    const category = categorize(findings);
    return { status: category === 'preserved' ? 'pass' : 'fail', category, findings, counts };
  } finally {
    db.close();
  }
}

function inconclusive(category: Category, error: AttemptResult['error']): AttemptResult {
  return { status: 'inconclusive', category, findings: [], ...(error ? { error } : {}), counts: {} };
}

function ruleColumns(rule: ResolvedRule, after: boolean): string[] {
  const pick = (c: { column: string; afterColumn: string }): string => (after ? c.afterColumn : c.column);
  return [...rule.links.map(pick), ...rule.fields.map(pick)];
}

function readRows(db: DatabaseSync, table: string, key: string, columns: string[]): Snapshot {
  const cols = [key, ...columns].map(quoteIdent).join(', ');
  const rows = db.prepare(`SELECT ${cols} FROM ${quoteIdent(table)}`).all() as Array<Record<string, SqlValue>>;
  const snap: Snapshot = new Map();
  for (const r of rows) snap.set(Number(r[key]), r);
  return snap;
}

function checkStructure(db: DatabaseSync, rule: ResolvedRule): Finding[] {
  const exists = db
    .prepare("SELECT 1 AS ok FROM sqlite_schema WHERE type = 'table' AND name = ?")
    .get(rule.afterTable);
  if (!exists) return [{ kind: 'missing_table', table: rule.table, afterTable: rule.afterTable }];
  const cols = new Set(
    (db.prepare(`PRAGMA table_xinfo(${quoteIdent(rule.afterTable)})`).all() as Array<{ name: string }>).map(
      (c) => c.name,
    ),
  );
  const wanted = [{ column: rule.key, afterColumn: rule.afterKey }, ...rule.links, ...rule.fields];
  return wanted
    .filter((c) => !cols.has(c.afterColumn))
    .map((c) => ({
      kind: 'missing_column' as const,
      table: rule.table,
      afterTable: rule.afterTable,
      column: c.column,
      afterColumn: c.afterColumn,
    }));
}

function compareRule(rule: ResolvedRule, before: Snapshot, after: Snapshot): Finding[] {
  const out: Finding[] = [];
  for (const [key, row] of before) {
    const now = after.get(key);
    if (!now) {
      out.push({ kind: 'row_lost', table: rule.table, afterTable: rule.afterTable, key, afterKey: rule.afterKey, before: row });
      continue;
    }
    for (const l of rule.links) {
      const b = row[l.column] ?? null;
      const a = now[l.afterColumn] ?? null;
      if (!sameValue(b, a)) {
        out.push({
          kind: 'link_changed',
          table: rule.table,
          afterTable: rule.afterTable,
          key,
          afterKey: rule.afterKey,
          column: l.column,
          afterColumn: l.afterColumn,
          parentTable: l.parentTable,
          before: b,
          after: a,
        });
      }
    }
    for (const f of rule.fields) {
      const b = row[f.column] ?? null;
      const a = now[f.afterColumn] ?? null;
      if (!sameValue(b, a)) {
        out.push({
          kind: 'field_changed',
          table: rule.table,
          afterTable: rule.afterTable,
          key,
          afterKey: rule.afterKey,
          column: f.column,
          afterColumn: f.afterColumn,
          before: b,
          after: a,
        });
      }
    }
  }
  return out;
}

function danglingLinks(db: DatabaseSync): Finding[] {
  const rows = db.prepare('PRAGMA foreign_key_check').all() as Array<{
    table: string;
    rowid: number | null;
    parent: string;
  }>;
  return rows.map((r) => ({ kind: 'dangling_link', table: r.table, rowid: Number(r.rowid), parentTable: r.parent }));
}

/** Strict comparison that treats 1 and 1.0 alike but not 1 and '1'. */
export function sameValue(a: SqlValue, b: SqlValue): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (typeof a === 'bigint' || typeof b === 'bigint') {
    return (typeof a === 'bigint' || typeof a === 'number') && (typeof b === 'bigint' || typeof b === 'number')
      ? BigInt(a as number) === BigInt(b as number)
      : false;
  }
  if (a instanceof Uint8Array && b instanceof Uint8Array) return Buffer.from(a).equals(Buffer.from(b));
  return false;
}

const PRIORITY: Array<[Finding['kind'], Category]> = [
  ['missing_table', 'schema_incompatible'],
  ['missing_column', 'schema_incompatible'],
  ['row_lost', 'data_loss'],
  ['link_changed', 'link_changed'],
  ['dangling_link', 'dangling_link'],
  ['field_changed', 'field_changed'],
];

export function categorize(findings: readonly Finding[]): Category {
  for (const [kind, category] of PRIORITY) {
    if (findings.some((f) => f.kind === kind)) return category;
  }
  return 'preserved';
}

export function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
