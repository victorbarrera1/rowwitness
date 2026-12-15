import type { Report } from '../engine/report.js';
import type { Finding } from '../engine/types.js';
import type { SqlValue } from '../engine/sql.js';

const MAX_LISTED = 10;

function show(v: SqlValue | undefined): string {
  if (v === undefined) return '?';
  if (v === null) return 'NULL';
  if (typeof v === 'string') return `'${v}'`;
  if (v instanceof Uint8Array) return `X'${Buffer.from(v).toString('hex')}'`;
  return String(v);
}

/** One line, plain English description of a finding. */
export function describeFinding(f: Finding): string {
  switch (f.kind) {
    case 'object_lost':
      return `${f.afterTable}: missing ${f.objectType} ${f.name}`;
    case 'row_lost': {
      const cols = Object.entries(f.before)
        .map(([k, v]) => `${k}=${show(v)}`)
        .join(', ');
      return `${f.table} #${f.key} was lost (${cols})`;
    }
    case 'link_changed':
      return `${f.table} #${f.key}: ${f.column} moved from ${f.parentTable} #${show(f.before)} to #${show(f.after)}`;
    case 'field_changed':
      return `${f.table} #${f.key}: ${f.column} changed from ${show(f.before)} to ${show(f.after)}`;
    case 'dangling_link':
      return `${f.table} rowid ${f.rowid} points at a missing ${f.parentTable} row`;
    case 'missing_table':
      return `table ${f.afterTable} is missing after the migration (declare a rename if ${f.table} was renamed)`;
    case 'missing_column':
      return `${f.afterTable}.${f.afterColumn} is missing after the migration (declare a rename if ${f.table}.${f.column} was renamed)`;
  }
}

/** Human readable report for a terminal. */
export function formatHuman(r: Report, reproPath?: string): string {
  const out: string[] = [];
  out.push(`RowWitness ${r.tool.version} | case ${r.case.name} | seed ${r.seed} | SQLite ${r.sqlite}`);
  out.push(`migration: ${r.case.migrationSource}`);
  out.push('runner: ' + runnerLabel(r));
  for (const c of r.coverage) out.push('  ' + describeCoverage(c));
  out.push('');
  out.push(`${r.status.toUpperCase()}  ${r.category}`);
  out.push(`  ${r.summary}`);
  if (r.error && r.category !== 'sql_error') out.push(`  error (${r.error.stage}): ${r.error.message}`);
  for (const p of r.problems ?? []) out.push(`  - ${p}`);

  const tables = Object.entries(r.counts);
  if (tables.length) {
    out.push('');
    const w = Math.max(5, ...tables.map(([t]) => t.length));
    out.push(`  ${'table'.padEnd(w)}  before  after`);
    for (const [t, c] of tables) {
      out.push(`  ${t.padEnd(w)}  ${String(c.before).padStart(6)}  ${String(c.after ?? '-').padStart(5)}`);
    }
  }

  if (r.findings.length) {
    out.push('');
    out.push(`  findings (${r.findings.length}):`);
    for (const f of r.findings.slice(0, MAX_LISTED)) out.push(`   - ${describeFinding(f)}`);
    if (r.findings.length > MAX_LISTED) out.push(`   ... ${r.findings.length - MAX_LISTED} more in --format json`);
  }

  if (r.reduction) {
    const red = r.reduction;
    out.push('');
    out.push(
      `  reduced example: ${red.initialRows} -> ${red.finalRows} rows in ${red.attempts} attempts` +
        (red.exhausted ? ` (budget of ${red.maxAttempts} spent, may not be minimal)` : ''),
    );
    out.push(`   kept rows: ${red.rows.map((x) => `${x.table} #${x.key}`).join(', ')}`);
    for (const f of red.findings.slice(0, MAX_LISTED)) out.push(`   - ${describeFinding(f)}`);
  }
  if (r.repro) {
    out.push('');
    out.push(
      reproPath ? `  reproduction SQL written to ${reproPath}` : '  reproduction SQL: add --repro <file> to save it',
    );
  }
  out.push('');
  return out.join('\n');
}

/** Markdown block for a pull request comment. */
export function formatMarkdown(r: Report, includeSql = true): string {
  const safe = (value: string) =>
    value.replace(/[\r\n\x00-\x1f]/g, ' ').replace(/[`|<>@]/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const icon = r.status === 'pass' ? 'PASS' : r.status === 'fail' ? 'FAIL' : 'INCONCLUSIVE';
  const out: string[] = [];
  out.push(`### RowWitness: ${icon} (\`${r.category}\`)`);
  out.push('');
  out.push(
    `Case \`${safe(r.case.name)}\`, migration \`${safe(r.case.migrationSource)}\`, seed ${r.seed}, SQLite ${r.sqlite}.`,
  );
  out.push('', 'Runner — ' + runnerLabel(r));
  for (const c of r.coverage) out.push('- `' + safe(describeCoverage(c)) + '`');
  out.push('');
  out.push(safe(r.summary));
  for (const problem of r.problems ?? []) out.push('- `' + safe(problem) + '`');
  const tables = Object.entries(r.counts);
  if (tables.length) {
    out.push('');
    out.push('| Table | Rows before | Rows after |');
    out.push('|---|---:|---:|');
    for (const [t, c] of tables) out.push(`| \`${safe(t)}\` | ${c.before} | ${c.after ?? '—'} |`);
  }
  if (r.reduction) {
    out.push('');
    out.push(
      `Reduced example: **${r.reduction.finalRows} rows** (from ${r.reduction.initialRows}, ${r.reduction.attempts} attempts).`,
    );
  }
  for (const f of (r.reduction?.findings ?? r.findings).slice(0, MAX_LISTED)) {
    out.push('- `' + safe(describeFinding(f)) + '`');
  }
  if (r.repro && includeSql) {
    out.push('');
    out.push('<details><summary>Reproduction SQL</summary>');
    out.push('');
    let width = 3;
    for (const m of r.repro.sql.matchAll(/`{3,}/g)) width = Math.max(width, m[0].length + 1);
    const fence = '`'.repeat(width);
    out.push(fence + 'sql');
    out.push(r.repro.sql.trimEnd());
    out.push(fence);
    out.push('');
    out.push('</details>');
  }
  out.push('');
  return out.join('\n');
}

/** JSON with BigInt and byte arrays made portable. */
export function toJson(value: unknown): string {
  return JSON.stringify(
    value,
    (_k, v: unknown) => {
      if (typeof v === 'bigint') return v.toString();
      if (v instanceof Uint8Array) return { $hex: Buffer.from(v).toString('hex') };
      return v;
    },
    2,
  );
}

function runnerLabel(r: Report): string {
  const exe = r.execution;
  if (exe.runner === 'drizzle')
    return 'Drizzle ' + exe.drizzleVersion + ' (SQLite sync, node:sqlite, ' + exe.drizzleSource + ')';
  if (exe.runner === 'transaction') return 'SQL inside BEGIN/COMMIT';
  return 'SQL directly (no outer transaction)';
}

function describeCoverage(c: Report['coverage'][number]): string {
  return (
    `${c.table}.${c.column} -> ${c.parentTable}: ${c.coveredParents}/${c.parentRows} parents covered` +
    (c.complete ? '' : ' [gap]')
  );
}
