import type { CaseConfig } from './config.js';
import { insertStatement, type SyntheticRow } from './generate.js';
import { quoteIdent, sqlLiteral } from './sql.js';
import type { Trace } from './runner.js';
import type { Finding } from './types.js';
import { TOOL_VERSION } from '../version.js';

/**
 * Build a standalone SQL script that reproduces the failure in any SQLite
 * shell: schema, the reduced synthetic rows, the migration, then one check
 * query per finding with the result that would mean "preserved".
 */
export function buildReproSql(
  config: CaseConfig,
  seed: number,
  rows: readonly SyntheticRow[],
  findings: readonly Finding[],
  trace?: Trace,
): string {
  const sequence = (sql: string[]) =>
    sql.map((s) => (s.trimEnd().endsWith(';') ? s.trim() : s.trim() + '\n;')).join('\n');
  const lines: string[] = [];
  lines.push(`-- RowWitness ${TOOL_VERSION} reproduction`);
  lines.push(`-- case: ${config.name.replace(/[\r\n]/g, ' ')}  seed: ${seed}  rows: ${rows.length}`);
  lines.push(
    '-- Contains case SQL and synthetic rows. Review before running in an empty database, e.g. sqlite3 :memory: < repro.sql',
  );
  lines.push(`PRAGMA foreign_keys = ${config.foreignKeys ? 'ON' : 'OFF'};`);
  lines.push('');
  lines.push('-- 1. initial schema');
  lines.push(sequence(trace?.schema ?? [config.schemaSql]));
  lines.push('');
  lines.push('-- 2. synthetic rows');
  for (const r of rows) lines.push(insertStatement(r));
  lines.push('');
  lines.push('-- 3. migration under test');
  lines.push('-- runner: ' + (config.runner ?? 'sql'));
  lines.push(sequence(trace?.migration ?? [config.migrationSql]));
  lines.push('');
  lines.push('-- 4. checks (each should return the value in the comment if data was preserved)');
  for (const f of findings) lines.push(checkFor(f));
  lines.push('');
  return lines.join('\n');
}

function checkFor(f: Finding): string {
  const comment = (value: unknown) => String(value).replace(/[\r\n]/g, ' ');
  switch (f.kind) {
    case 'object_lost':
      return `SELECT name FROM sqlite_schema WHERE type = ${sqlLiteral(f.objectType)} AND name = ${sqlLiteral(f.name)} AND tbl_name = ${sqlLiteral(f.afterTable)}; -- expected 1 row`;
    case 'row_lost':
      return `SELECT COUNT(*) AS kept FROM ${quoteIdent(f.afterTable)} WHERE ${quoteIdent(f.afterKey)} = ${sqlLiteral(f.key)}; -- expected 1 (${comment(f.table)} #${comment(f.key)} was lost)`;
    case 'link_changed':
      return `SELECT ${quoteIdent(f.afterColumn)} FROM ${quoteIdent(f.afterTable)} WHERE ${quoteIdent(f.afterKey)} = ${sqlLiteral(f.key)}; -- expected ${comment(sqlLiteral(f.before))} (now ${comment(sqlLiteral(f.after))})`;
    case 'field_changed':
      return `SELECT ${quoteIdent(f.afterColumn)} FROM ${quoteIdent(f.afterTable)} WHERE ${quoteIdent(f.afterKey)} = ${sqlLiteral(f.key)}; -- expected ${comment(sqlLiteral(f.before))} (now ${comment(sqlLiteral(f.after))})`;
    case 'dangling_link':
      return `PRAGMA foreign_key_check(${quoteIdent(f.table)}); -- expected no rows (rowid ${f.rowid} points at missing ${comment(f.parentTable)})`;
    case 'missing_table':
      return `SELECT name FROM sqlite_schema WHERE name = ${sqlLiteral(f.afterTable)}; -- expected 1 row`;
    case 'missing_column':
      return `SELECT name FROM pragma_table_info(${sqlLiteral(f.afterTable)}) WHERE name = ${sqlLiteral(f.afterColumn)}; -- expected 1 row`;
  }
}
