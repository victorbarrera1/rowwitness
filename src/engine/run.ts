import { DatabaseSync } from 'node:sqlite';
import type { CaseConfig } from './config.js';
import { buildPlan, datasetFor, runAttempt, type Plan } from './rehearse.js';
import { reduceRows } from './reduce.js';
import { runnerInfo, type Trace } from './runner.js';
import { buildReproSql } from './repro.js';
import type { Report } from './report.js';
import type { SyntheticRow } from './generate.js';
import type { AttemptResult, Finding } from './types.js';
import { REPORT_SCHEMA, TOOL_VERSION } from '../version.js';

export const REDUCTION_CRITERION =
  'Remove chunks of synthetic rows (a removed row takes its dependent rows with it), ' +
  'rehearse from scratch each time, and keep a removal only if the same failure category ' +
  'still appears on the same table. Stops when no single row can be removed or the attempt budget is spent.';

export interface RehearseOptions {
  seed?: number;
  reduce?: boolean;
  maxAttempts?: number;
}

/** Rehearse one case end to end and return the versioned report. */
export function rehearseCase(config: CaseConfig, options: RehearseOptions = {}): Report {
  const started = performance.now();
  const seed = options.seed ?? config.seed;
  const reduceEnabled = options.reduce ?? config.reduce.enabled;
  const maxAttempts = options.maxAttempts ?? config.reduce.maxAttempts;

  const base: Omit<Report, 'status' | 'category' | 'summary' | 'durationMs'> = {
    schema: REPORT_SCHEMA,
    tool: { name: 'rowwitness', version: TOOL_VERSION },
    sqlite: sqliteVersion(),
    execution: runnerInfo(config),
    coverage: [],
    case: {
      name: config.name,
      ...(config.description !== undefined ? { description: config.description } : {}),
      config: config.sources.config,
      schemaSource: config.sources.schema,
      migrationSource: config.sources.migration,
    },
    seed,
    dataset: { tables: {}, total: 0 },
    counts: {},
    findings: [],
  };
  const finish = (r: Omit<Report, 'durationMs'>): Report => {
    // Fixed key order keeps the JSON easy to read and diff.
    const ordered: Report = {
      schema: r.schema,
      tool: r.tool,
      sqlite: r.sqlite,
      execution: r.execution,
      coverage: r.coverage,
      case: r.case,
      seed: r.seed,
      status: r.status,
      category: r.category,
      summary: r.summary,
      ...(r.error ? { error: r.error } : {}),
      ...(r.problems ? { problems: r.problems } : {}),
      dataset: r.dataset,
      counts: r.counts,
      findings: r.findings,
      ...(r.reduction ? { reduction: r.reduction } : {}),
      ...(r.repro ? { repro: r.repro } : {}),
      durationMs: Math.round(performance.now() - started),
    };
    return ordered;
  };

  const planned = buildPlan(config);
  if (!planned.ok) {
    return finish({
      ...base,
      status: 'inconclusive',
      category: planned.category,
      summary: planned.message,
      ...(planned.problems.length ? { problems: planned.problems } : {}),
    });
  }
  const plan = planned.plan;
  const dataset = datasetFor(plan, seed);
  base.dataset = { tables: { ...plan.rows }, total: dataset.rows.length };

  let trace: Trace = { schema: [], migration: [] };
  const first = runAttempt(plan, dataset.rows, trace);
  const result: Omit<Report, 'durationMs'> = {
    ...base,
    status: first.status,
    category: first.category,
    summary: summarize(first, dataset.rows.length),
    ...(first.error ? { error: first.error } : {}),
    coverage: first.coverage ?? [],
    counts: first.counts,
    findings: first.findings,
  };

  if (first.status !== 'fail') return finish(result);

  let minimal: SyntheticRow[] = dataset.rows;
  let minimalFindings: Finding[] = first.findings;
  const canReduce = reduceEnabled && !['schema_incompatible', 'object_lost'].includes(first.category);
  if (canReduce) {
    const same = signature(first);
    let lastFindings: Finding[] = first.findings;
    const reduced = reduceRows(
      dataset.rows,
      (rows) => {
        const attempt = runAttempt(plan, rows);
        const ok = attempt.status === 'fail' && signature(attempt) === same;
        if (ok) lastFindings = attempt.findings;
        return ok;
      },
      maxAttempts,
    );
    minimal = reduced.rows;
    // Re-run the final set once so the reported findings match it exactly.
    trace = { schema: [], migration: [] };
    const confirm = runAttempt(plan, minimal, trace);
    if (signature(confirm) !== same) {
      result.problems = ['Could not reproduce the same failure twice. Check for nondeterministic SQL.'];
      return finish(result);
    }
    minimalFindings = confirm.findings.length ? confirm.findings : lastFindings;
    result.reduction = {
      enabled: true,
      criterion: REDUCTION_CRITERION,
      attempts: reduced.attempts,
      maxAttempts,
      exhausted: reduced.exhausted,
      initialRows: dataset.rows.length,
      finalRows: minimal.length,
      rows: minimal.map((r) => ({ table: r.table, key: r.key })),
      findings: minimalFindings,
    };
  }
  result.repro = { sql: buildReproSql(config, seed, minimal, minimalFindings, trace) };
  return finish(result);
}

/** Failure identity used by the reducer: category plus affected table. */
export function signature(r: AttemptResult): string {
  if (r.category === 'sql_error') return `sql_error:${normalizeError(r.error?.message ?? '')}`;
  const kindFor: Record<string, Finding['kind'][]> = {
    data_loss: ['row_lost'],
    link_changed: ['link_changed'],
    dangling_link: ['dangling_link'],
    field_changed: ['field_changed'],
    schema_incompatible: ['missing_table', 'missing_column'],
  };
  const kinds = kindFor[r.category] ?? [];
  const tables = [...new Set(r.findings.filter((f) => kinds.includes(f.kind)).map((f) => f.table))].sort();
  return `${r.category}:${tables[0] ?? ''}`;
}

function normalizeError(message: string): string {
  return message.replace(/\d+/g, 'N');
}

export function summarize(r: AttemptResult, rows: number): string {
  const n = (k: Finding['kind']): number => r.findings.filter((f) => f.kind === k).length;
  switch (r.category) {
    case 'object_lost':
      return `migration dropped ${n('object_lost')} protected index(es) or trigger(s)`;
    case 'coverage_gap':
      return 'No loss observed, but a protected table was empty or some parents had no children. Increase rows or narrow preserve.';
    case 'ambiguous_key':
      return r.error?.message ?? 'row keys were ambiguous';
    case 'preserved':
      return `migration preserved every declared row, link and field (${rows} synthetic rows)`;
    case 'data_loss':
      return `migration ran without error but lost ${n('row_lost')} preserved row(s)`;
    case 'link_changed':
      return `migration ran without error but moved ${n('link_changed')} link(s) to a different parent`;
    case 'dangling_link':
      return `migration left ${n('dangling_link')} foreign key(s) pointing at missing rows`;
    case 'field_changed':
      return `migration ran without error but changed ${n('field_changed')} preserved field value(s)`;
    case 'sql_error':
      return `migration raised an SQL error: ${r.error?.message ?? 'unknown error'}`;
    case 'schema_incompatible':
      return 'a preserved table or column is missing after the migration and no rename maps it';
    case 'seed_rejected':
      return `synthetic rows were rejected by the initial schema: ${r.error?.message ?? ''}`.trim();
    case 'schema_error':
      return `initial schema failed: ${r.error?.message ?? ''}`.trim();
    case 'unsupported_schema':
      return 'the initial schema uses features RowWitness cannot seed yet';
  }
}

let cachedVersion: string | null = null;
function sqliteVersion(): string {
  if (cachedVersion) return cachedVersion;
  const db = new DatabaseSync(':memory:');
  try {
    cachedVersion = (db.prepare('SELECT sqlite_version() AS v').get() as { v: string }).v;
  } finally {
    db.close();
  }
  return cachedVersion;
}

export type { Plan };
