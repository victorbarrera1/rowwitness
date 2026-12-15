import type { RowRef } from './generate.js';
import type { runnerInfo } from './runner.js';
import type { Category, Finding, StageError, Status, RelationCoverage } from './types.js';

/** Versioned JSON report. Field names are stable within rowwitness.report/v1. */
export interface Report {
  schema: string;
  tool: { name: 'rowwitness'; version: string };
  sqlite: string;
  execution: ReturnType<typeof runnerInfo>;
  coverage: RelationCoverage[];
  case: {
    name: string;
    description?: string;
    config: string | null;
    schemaSource: string;
    migrationSource: string;
  };
  seed: number;
  status: Status;
  category: Category;
  summary: string;
  error?: StageError;
  problems?: string[];
  dataset: { tables: Record<string, number>; total: number };
  counts: Record<string, { before: number; after: number | null }>;
  findings: Finding[];
  reduction?: {
    enabled: boolean;
    criterion: string;
    attempts: number;
    maxAttempts: number;
    exhausted: boolean;
    initialRows: number;
    finalRows: number;
    rows: RowRef[];
    findings: Finding[];
  };
  repro?: { sql: string };
  durationMs: number;
}
