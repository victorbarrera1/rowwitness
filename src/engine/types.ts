import type { SqlValue } from './sql.js';

export type RowKey = string | number;

export interface RelationCoverage {
  table: string;
  column: string;
  parentTable: string;
  parentRows: number;
  coveredParents: number;
  childRows: number;
  complete: boolean;
}

export type Status = 'pass' | 'fail' | 'inconclusive';

/**
 * Why a rehearsal ended the way it did.
 * - preserved: every declared condition held (pass)
 * - data_loss / link_changed / field_changed / dangling_link: the migration ran
 *   without error but broke a preservation condition (fail)
 * - sql_error: the migration itself raised an SQL error (fail)
 * - schema_incompatible: a preserved table or column is missing afterwards and
 *   no rename explains it (fail)
 * - unsupported_schema / schema_error / seed_rejected: RowWitness could not
 *   build a trustworthy rehearsal, so it gives no verdict (inconclusive)
 */
export type Category =
  | 'preserved'
  | 'coverage_gap'
  | 'object_lost'
  | 'ambiguous_key'
  | 'data_loss'
  | 'link_changed'
  | 'field_changed'
  | 'dangling_link'
  | 'sql_error'
  | 'schema_incompatible'
  | 'unsupported_schema'
  | 'schema_error'
  | 'seed_rejected';

export type Finding =
  | { kind: 'object_lost'; table: string; afterTable: string; objectType: 'index' | 'trigger'; name: string }
  | {
      kind: 'row_lost';
      table: string;
      afterTable: string;
      key: RowKey;
      /** Key column name after renames. */
      afterKey: string;
      before: Record<string, SqlValue>;
    }
  | {
      kind: 'link_changed';
      table: string;
      afterTable: string;
      key: RowKey;
      /** Key column name after renames. */
      afterKey: string;
      column: string;
      afterColumn: string;
      parentTable: string;
      before: SqlValue;
      after: SqlValue;
    }
  | {
      kind: 'field_changed';
      table: string;
      afterTable: string;
      key: RowKey;
      /** Key column name after renames. */
      afterKey: string;
      column: string;
      afterColumn: string;
      before: SqlValue;
      after: SqlValue;
    }
  | {
      kind: 'dangling_link';
      table: string;
      rowid: number;
      parentTable: string;
    }
  | {
      kind: 'missing_table';
      table: string;
      afterTable: string;
    }
  | {
      kind: 'missing_column';
      table: string;
      afterTable: string;
      column: string;
      afterColumn: string;
    };

export interface StageError {
  stage: 'schema' | 'seed' | 'migration';
  message: string;
}

export interface AttemptResult {
  status: Status;
  category: Category;
  findings: Finding[];
  coverage?: RelationCoverage[];
  error?: StageError;
  /** Row counts of preserved tables before and after (null: table missing). */
  counts: Record<string, { before: number; after: number | null }>;
}
