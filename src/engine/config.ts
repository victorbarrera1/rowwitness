import { readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { CONFIG_VERSION } from '../version.js';
import { findForbiddenSql } from './sql.js';
import type { ValuePools } from './generate.js';

export const MAX_ROWS_PER_TABLE = 200;
export const MAX_TOTAL_ROWS = 2000;
export const MAX_SQL_BYTES = 1_000_000;
export const DEFAULT_ROWS = 3;
export const DEFAULT_MAX_ATTEMPTS = 200;
export const DEFAULT_SEED = 42;

/** A configuration problem the user can fix. Maps to exit code 3. */
export class ConfigError extends Error {
  readonly issues: string[];
  constructor(message: string, issues: string[] = []) {
    super(issues.length ? `${message}:\n  - ${issues.join('\n  - ')}` : message);
    this.name = 'ConfigError';
    this.issues = issues;
  }
}

const identifier = z.string().min(1).max(128);
const sqlSource = z.union([
  z.string().min(1),
  z.object({ file: z.string().min(1) }).strict(),
  z.object({ sql: z.string().min(1) }).strict(),
]);

const preserveRule = z
  .object({
    table: identifier,
    key: identifier.optional(),
    allowDrop: z.array(identifier).optional(),
    fields: z.union([z.literal('all'), z.array(identifier)]).optional(),
    links: z.union([z.literal('all'), z.array(identifier)]).optional(),
  })
  .strict();

export const caseSchema = z
  .object({
    $schema: z.string().optional(),
    version: z.literal(CONFIG_VERSION),
    name: z.string().min(1).max(100).optional(),
    description: z.string().max(2000).optional(),
    schema: sqlSource.optional(),
    migration: sqlSource.optional(),
    drizzle: z
      .object({ folder: z.string().min(1), pending: z.number().int().positive().optional() })
      .strict()
      .optional(),
    seed: z.number().int().optional(),
    defaultRows: z.number().int().min(0).max(MAX_ROWS_PER_TABLE).optional(),
    rows: z.record(identifier, z.number().int().min(0).max(MAX_ROWS_PER_TABLE)).optional(),
    values: z.record(z.string(), z.array(z.union([z.string(), z.number(), z.null()])).min(1)).optional(),
    preserve: z.union([z.literal('all'), z.array(preserveRule).min(1)]),
    renames: z
      .object({
        tables: z.record(identifier, identifier).optional(),
        columns: z.record(z.string().regex(/^[^.]+\.[^.]+$/, 'use "table.column"'), identifier).optional(),
      })
      .strict()
      .optional(),
    runner: z.enum(['sql', 'transaction', 'drizzle']).optional(),
    foreignKeys: z.boolean().optional(),
    reduce: z
      .object({
        enabled: z.boolean().optional(),
        maxAttempts: z.number().int().min(1).max(10_000).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export type RawCase = z.infer<typeof caseSchema>;

export interface PreserveRule {
  table: string;
  key?: string;
  allowDrop?: string[];
  fields: string[] | 'all';
  links: string[] | 'all';
}

export interface CaseConfig {
  name: string;
  description?: string;
  schemaSql: string;
  migrationSql: string;
  sources: { schema: string; migration: string; config: string | null };
  seed: number;
  defaultRows: number;
  rows: Record<string, number>;
  values: ValuePools;
  preserve: PreserveRule[];
  autoPreserve?: boolean;
  /** Explicit trusted CLI/API opt-in. Never accepted in case JSON or via MCP. */
  projectOrm?: string;
  journal?: { baseline: JournalEntry[]; pending: JournalEntry[] };
  renames: { tables: Record<string, string>; columns: Record<string, string> };
  runner?: 'sql' | 'transaction' | 'drizzle';
  foreignKeys: boolean;
  reduce: { enabled: boolean; maxAttempts: number };
}

export interface LoadOptions {
  /** Directories case files may read from. Defaults to the config file folder. */
  allowedRoots?: string[];
}

/** Read and validate a case file from disk. */
export function loadCaseFile(configPath: string, options: LoadOptions = {}): CaseConfig {
  const abs = path.resolve(configPath);
  const roots = (options.allowedRoots ?? [path.dirname(abs)]).map(safeRealpath);
  assertInside(abs, roots, 'config file');
  let text: string;
  try {
    text = readFileSync(abs, 'utf8');
  } catch (err) {
    throw new ConfigError(`cannot read config file ${configPath}: ${(err as Error).message}`);
  }
  let json: unknown;
  try {
    json = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (err) {
    throw new ConfigError(`config file ${configPath} is not valid JSON: ${(err as Error).message}`);
  }
  return parseCase(json, { baseDir: path.dirname(abs), allowedRoots: roots, configPath: displayPath(abs) });
}

/**
 * Path shown in reports: relative to the working directory when inside it,
 * otherwise only the file name, so reports never carry personal folders.
 */
export function displayPath(abs: string): string {
  const rel = path.relative(process.cwd(), abs);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return path.basename(abs);
  return rel.split(path.sep).join('/');
}

export interface ParseOptions {
  /** Folder used to resolve { "file": ... } entries. Null forbids files. */
  baseDir: string | null;
  allowedRoots?: string[];
  configPath?: string | null;
}

/** Validate an already parsed case object (from a file or from MCP). */
export function parseCase(input: unknown, options: ParseOptions): CaseConfig {
  const parsed = caseSchema.safeParse(input);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
    if (input && typeof input === 'object' && !('drizzle' in input)) {
      for (const key of ['schema', 'migration']) {
        if (!(key in input)) issues.push(key + ': required without a Drizzle journal');
      }
    }
    throw new ConfigError('invalid case configuration', issues);
  }
  const raw = parsed.data;
  const preserve = raw.preserve === 'all' ? [] : raw.preserve;
  if (new Set(preserve.map((r) => r.table)).size !== preserve.length) {
    throw new ConfigError('preserve: each table must appear only once');
  }
  const roots = options.allowedRoots ?? (options.baseDir ? [safeRealpath(options.baseDir)] : []);
  if (raw.drizzle && (raw.schema || raw.migration || raw.runner)) {
    throw new ConfigError('drizzle replaces schema, migration and runner');
  }
  if (!raw.drizzle && (!raw.schema || !raw.migration)) throw new ConfigError('schema and migration are required');
  const journal = raw.drizzle ? readJournal(raw.drizzle, options.baseDir, roots) : undefined;
  const schemaSrc = journal ? combined(journal.baseline) : readSql(raw.schema!, 'schema', options.baseDir, roots);
  const migrationSrc = journal
    ? combined(journal.pending)
    : readSql(raw.migration!, 'migration', options.baseDir, roots);

  const guardIssues = [
    ...findForbiddenSql(schemaSrc.sql).map((v) => `schema: ${v.message}`),
    ...findForbiddenSql(migrationSrc.sql).map((v) => `migration: ${v.message}`),
  ];
  if (guardIssues.length) throw new ConfigError('SQL refused for a sandboxed rehearsal', guardIssues);

  const defaultRows = raw.defaultRows ?? DEFAULT_ROWS;
  const configName = options.configPath ? path.basename(options.configPath).replace(/\.json$/i, '') : 'inline-case';
  return {
    name: raw.name ?? configName,
    ...(raw.description !== undefined ? { description: raw.description } : {}),
    schemaSql: schemaSrc.sql,
    migrationSql: migrationSrc.sql,
    sources: { schema: schemaSrc.source, migration: migrationSrc.source, config: options.configPath ?? null },
    seed: raw.seed ?? DEFAULT_SEED,
    defaultRows,
    rows: raw.rows ?? {},
    values: raw.values ?? {},
    autoPreserve: raw.preserve === 'all',
    ...(journal ? { journal } : {}),
    preserve: preserve.map((p) => ({
      table: p.table,
      allowDrop: p.allowDrop ?? [],
      ...(p.key !== undefined ? { key: p.key } : {}),
      fields: p.fields ?? 'all',
      links: p.links ?? 'all',
    })),
    renames: { tables: raw.renames?.tables ?? {}, columns: raw.renames?.columns ?? {} },
    runner: journal ? 'drizzle' : (raw.runner ?? 'sql'),
    foreignKeys: raw.foreignKeys ?? true,
    reduce: {
      enabled: raw.reduce?.enabled ?? true,
      maxAttempts: raw.reduce?.maxAttempts ?? DEFAULT_MAX_ATTEMPTS,
    },
  };
}

function readSql(
  src: NonNullable<RawCase['schema']>,
  label: string,
  baseDir: string | null,
  roots: string[],
): { sql: string; source: string } {
  if (typeof src === 'object' && 'sql' in src) {
    if (Buffer.byteLength(src.sql) > MAX_SQL_BYTES) throw new ConfigError(`${label} SQL is larger than 1 MB`);
    return { sql: src.sql, source: 'inline' };
  }
  const file = typeof src === 'string' ? src : src.file;
  if (!baseDir) {
    throw new ConfigError(`${label}: file references need a config file; pass { "sql": "..." } instead`);
  }
  if (!/\.sql$/i.test(file)) throw new ConfigError(`${label}: file must end in .sql (got ${file})`);
  const abs = path.resolve(baseDir, file);
  assertInside(abs, roots, `${label} file`);
  let size: number;
  try {
    const info = statSync(abs);
    if (!info.isFile()) throw new Error('expected a regular file');
    size = info.size;
  } catch {
    throw new ConfigError(`${label}: cannot read ${file}`);
  }
  if (size > MAX_SQL_BYTES) throw new ConfigError(`${label}: ${file} is larger than 1 MB`);
  try {
    return { sql: readFileSync(abs, 'utf8'), source: displayPath(abs) };
  } catch {
    throw new ConfigError(`${label}: cannot read ${file}`);
  }
}

function safeRealpath(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

/** Refuse paths that leave the authorized folders, symlinks included. */
export function assertInside(target: string, roots: string[], what: string): void {
  const real = safeRealpath(target);
  const ok = roots.some((root) => {
    const rel = path.relative(root, real);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  });
  if (!ok) {
    throw new ConfigError(`${what} ${target} is outside the authorized folders (${roots.join(', ')})`);
  }
}

/**
 * Swap the migration of a loaded case for another file, for example to
 * compare a broken migration with its fix under the same case. The file must
 * live inside one of the authorized folders and pass the SQL guard.
 */
export function withMigrationFile(config: CaseConfig, file: string, allowedRoots: string[]): CaseConfig {
  if (config.journal) throw new ConfigError('cannot replace a journal migration with a file');
  const roots = allowedRoots.map(safeRealpath);
  const abs = path.resolve(file);
  if (!/\.sql$/i.test(abs)) throw new ConfigError(`migration: file must end in .sql (got ${file})`);
  assertInside(abs, roots, 'migration file');
  let sql: string;
  try {
    if (statSync(abs).size > MAX_SQL_BYTES) throw new ConfigError(`migration: ${file} is larger than 1 MB`);
    sql = readFileSync(abs, 'utf8');
  } catch (err) {
    if (err instanceof ConfigError) throw err;
    throw new ConfigError(`migration: cannot read ${file}`);
  }
  const violations = findForbiddenSql(sql).map((v) => `migration: ${v.message}`);
  if (violations.length) throw new ConfigError('SQL refused for a sandboxed rehearsal', violations);
  return { ...config, migrationSql: sql, sources: { ...config.sources, migration: displayPath(abs) } };
}

export interface JournalEntry {
  tag: string;
  when: number;
  sql: string;
  source: string;
}

function combined(entries: JournalEntry[]) {
  return { sql: entries.map((e) => e.sql).join('\n'), source: entries.map((e) => e.source).join(', ') };
}

/** Only read journal entries under the same authorized roots as the case. */
function readJournal(spec: NonNullable<RawCase['drizzle']>, baseDir: string | null, roots: string[]) {
  if (!baseDir) throw new ConfigError('drizzle.folder needs a file-backed case');
  const folder = path.resolve(baseDir, spec.folder);
  const journal = path.join(folder, 'meta', '_journal.json');
  assertInside(journal, roots, 'Drizzle journal');
  let data: unknown;
  try {
    const stat = statSync(journal);
    if (!stat.isFile() || stat.size > MAX_SQL_BYTES) throw new Error('expected a journal file up to 1 MB');
    data = JSON.parse(readFileSync(journal, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    throw new ConfigError('cannot read Drizzle meta/_journal.json. Set --dir to the SQLite migrations folder');
  }
  const parsed = z
    .object({
      dialect: z.literal('sqlite'),
      entries: z
        .array(
          z.object({
            tag: z.string().regex(/^[\w.-]+$/),
            when: z.number().int().nonnegative(),
          }),
        )
        .min(2)
        .max(1000),
    })
    .safeParse(data);
  if (!parsed.success)
    throw new ConfigError('expected a SQLite journal with a baseline and at least one pending migration');
  const entries = parsed.data.entries;
  const pending = spec.pending ?? 1;
  if (pending >= entries.length)
    throw new ConfigError('leave at least one baseline migration before the pending batch');
  const tags = new Set<string>();
  let bytes = 0;
  const files = entries.map(({ tag, when }, i) => {
    if (tags.has(tag) || (i && when <= entries[i - 1]!.when)) {
      throw new ConfigError('Drizzle migration tags must be unique and timestamps strictly increasing');
    }
    tags.add(tag);
    const file = readSql(tag + '.sql', tag, folder, roots);
    bytes += Buffer.byteLength(file.sql);
    if (bytes > MAX_SQL_BYTES * 10) throw new ConfigError('Drizzle migrations exceed 10 MB');
    for (const stmt of file.sql.split('--> statement-breakpoint')) {
      const violation = findForbiddenSql(stmt)[0];
      if (violation) throw new ConfigError(tag + ': ' + violation.message);
    }
    return { tag, when, ...file };
  });
  return { baseline: files.slice(0, -pending), pending: files.slice(-pending) };
}

export function loadDrizzleFolder(folder: string, pending = 1): CaseConfig {
  return parseCase(
    { version: 1, name: 'drizzle', drizzle: { folder: '.', pending }, preserve: 'all' },
    { baseDir: path.resolve(folder) },
  );
}
