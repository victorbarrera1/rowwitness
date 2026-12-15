import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type { SQL } from 'drizzle-orm';
import { ConfigError, type CaseConfig, type JournalEntry } from './config.js';
import { findForbiddenSql, stripSqlNoise, sqlLiteral, type SqlValue } from './sql.js';

const bundled = createRequire(import.meta.url);

function orm(config: CaseConfig) {
  const load = config.projectOrm ? createRequire(config.projectOrm) : bundled;
  try {
    const { npmVersion } = load('drizzle-orm/version') as typeof import('drizzle-orm/version');
    if (!/^0\.45\.\d+$/.test(npmVersion)) {
      throw new ConfigError('unsupported drizzle-orm ' + npmVersion + '. Use stable 0.45.x or omit --project-orm');
    }
    const { SQLiteSyncDialect } = load('drizzle-orm/sqlite-core') as typeof import('drizzle-orm/sqlite-core');
    return { npmVersion, SQLiteSyncDialect };
  } catch (err) {
    if (err instanceof ConfigError) throw err;
    throw new ConfigError(
      'cannot load drizzle-orm. Install drizzle-orm 0.45.x in the working directory or omit --project-orm',
    );
  }
}

function ensureCommitted(db: DatabaseSync, label: string) {
  // isTransaction was added after the oldest supported Node release.
  if (db.isTransaction === false) return;
  if (db.isTransaction === undefined) {
    try {
      db.exec('BEGIN; ROLLBACK;');
      return;
    } catch {
      /* nested transaction */
    }
  }
  throw new Error(label + ' left an uncommitted transaction');
}
export interface Trace {
  schema: string[];
  migration: string[];
}

export function runnerInfo(config: CaseConfig) {
  const runner = config.runner ?? 'sql';
  if (runner !== 'drizzle') return { runner };
  const { npmVersion } = orm(config);
  return {
    runner,
    drizzleSource: config.projectOrm ? 'project' : 'bundled',
    drizzleVersion: npmVersion,
    pending: config.journal?.pending.map((x) => x.tag) ?? [config.sources.migration],
  };
}

/** Use the real sync migrator, including its ledger, transaction and breakpoint order.
 * Only --project-orm opts in to loading the local Drizzle dependency. This session only owns :memory:.
 */
function migrate(db: DatabaseSync, config: CaseConfig, entries: JournalEntry[], trace?: string[]) {
  const { SQLiteSyncDialect } = orm(config);
  const dialect = new SQLiteSyncDialect();
  const migrations = entries.map((entry) => ({
    sql: entry.sql.split('--> statement-breakpoint'),
    hash: createHash('sha256').update(entry.sql).digest('hex'),
    folderMillis: entry.when,
    bps: true,
  }));
  const session = {
    run(query: SQL) {
      const { sql, params } = dialect.sqlToQuery(query);
      const violation = findForbiddenSql(sql)[0];
      if (violation) throw new Error(violation.message);
      if (!stripSqlNoise(sql).replaceAll(';', '').trim()) return;
      const args = params as SqlValue[];
      // Only Drizzle's ledger insert has parameters. Migration SQL stays verbatim.
      let index = 0;
      const rendered = args.length ? sql.replace(/\?/g, () => sqlLiteral(args[index++]!)) : sql;
      trace?.push(rendered);
      const stmt = db.prepare(sql);
      const rest = sql.slice(stmt.sourceSQL.length);
      if (stripSqlNoise(rest).replaceAll(';', '').trim()) {
        throw new Error('multiple statements in a Drizzle step: separate them with --> statement-breakpoint');
      }
      return stmt.run(...args);
    },
    values(query: SQL) {
      const { sql, params } = dialect.sqlToQuery(query);
      return db
        .prepare(sql)
        .all(...(params as SQLInputValue[]))
        .map((row) => Object.values(row));
    },
  };
  // Drizzle types the full abstract session, though this dialect only uses run and values.
  dialect.migrate(migrations, session as unknown as Parameters<typeof dialect.migrate>[1]);
  const last = db.prepare('SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 1').get();
  if (last?.created_at !== entries.at(-1)!.when) throw new Error('Drizzle did not apply the complete migration batch');
}

export function applyBaseline(db: DatabaseSync, config: CaseConfig, trace?: string[]) {
  if (config.journal) migrate(db, config, config.journal.baseline, trace);
  else {
    trace?.push(config.schemaSql);
    db.exec(config.schemaSql);
  }
  ensureCommitted(db, 'initial schema');
}

export function applyMigration(db: DatabaseSync, config: CaseConfig, trace?: string[]) {
  if (config.runner === 'drizzle') {
    const entries = config.journal?.pending ?? [
      { tag: 'migration', when: 1, sql: config.migrationSql, source: config.sources.migration },
    ];
    if (!config.journal && db.prepare("SELECT 1 FROM sqlite_schema WHERE name='__drizzle_migrations'").get()) {
      throw new Error('use a Drizzle journal for a baseline with an existing ledger');
    }
    migrate(db, config, entries, trace);
  } else {
    const wrapped = config.runner === 'transaction';
    const sql = wrapped ? 'BEGIN;\n' + config.migrationSql + '\n;\nCOMMIT;' : config.migrationSql;
    trace?.push(sql);
    db.exec(sql);
  }
  ensureCommitted(db, 'migration');
}
