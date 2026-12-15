import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { type RawCase, parseCase, rehearseCase, loadCaseFile, loadDrizzleFolder } from '../src/index.js';
import { loadSince } from '../src/cli/base.js';
import { formatMarkdown } from '../src/cli/format.js';
import { caseJsonSchema } from '../src/engine/json-schema.js';
import { TOOL_VERSION } from '../src/version.js';
import { EXAMPLES, ROOT, tempCase, BLOG_SCHEMA } from './helpers.js';

const bin = path.join(ROOT, 'dist/src/bin/rowwitness.js');
function run(...args: string[]) {
  return spawnSync(process.execPath, [bin, ...args], { cwd: ROOT, encoding: 'utf8' });
}
function check(schema: string, migration: string, extra: Partial<RawCase> = {}) {
  return rehearseCase(
    parseCase(
      { version: 1, schema: { sql: schema }, migration: { sql: migration }, preserve: 'all', ...extra },
      { baseDir: null },
    ),
  );
}
const textSchema = `CREATE TABLE people(id TEXT PRIMARY KEY NOT NULL, nick TEXT);
CREATE TABLE tasks(id UUID PRIMARY KEY, owner TEXT REFERENCES people(id) ON DELETE CASCADE);`;

test('UUID-shaped keys keep their identity through generation, reduction and SQL replay', () => {
  const report = check(textSchema, 'DELETE FROM people;', { preserve: [{ table: 'tasks' }] });
  assert.equal(report.category, 'data_loss');
  assert.equal(report.reduction?.finalRows, 2);
  const key = report.reduction!.rows[0]!.key;
  assert.match(String(key), /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(report.repro!.sql);
    assert.equal(db.prepare('select count(*) as n from tasks').get()!.n, 0);
  } finally {
    db.close();
  }
});

test('same-size text tables compare every row, including a non-numeric natural key', () => {
  const report = check(
    'CREATE TABLE t(id TEXT PRIMARY KEY, code TEXT UNIQUE, note TEXT);',
    "UPDATE t SET note='lost' WHERE rowid=1",
    { preserve: [{ table: 't', key: 'code' }] },
  );
  assert.equal(report.category, 'field_changed');
  assert.equal(report.counts.t!.before, 3);
  assert.equal(report.findings.length, 1);
});

test('handles SQLite int64 values without rounding keys or fields', () => {
  const schema = 'CREATE TABLE t(id INTEGER PRIMARY KEY, v INTEGER);';
  const r = check(schema, 'UPDATE t SET v = 9223372036854775807;');
  assert.equal(r.category, 'field_changed');
  assert.match(r.repro!.sql, /9223372036854775807/);
  const key = check(schema, 'UPDATE t SET id=9223372036854775807 WHERE id=1;');
  assert.equal(key.category, 'ambiguous_key');
});

test('duplicate or null custom identity cannot silently overwrite rows', () => {
  const report = check('CREATE TABLE t(id TEXT PRIMARY KEY, k TEXT);', 'SELECT 1;', {
    preserve: [{ table: 't', key: 'k' }],
    values: { 't.k': ['same'] },
  });
  assert.equal(report.category, 'ambiguous_key');
  assert.equal(report.status, 'inconclusive');
});

test('detects equal-count reparenting even on the three seeds that used to miss parent 2', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const r = check(BLOG_SCHEMA, 'UPDATE posts SET author_id=1 WHERE author_id=2;', {
      seed,
      rows: { authors: 3, posts: 6 },
      reduce: { enabled: false },
    });
    assert.equal(r.category, 'link_changed', 'seed ' + seed);
    assert.equal(r.coverage[0]!.coveredParents, 3);
    assert.deepEqual(r.counts.posts, { before: 6, after: 6 });
  }
});

test('a coverage gap is visible, never a clean pass and never conceals a loss', () => {
  const opts = { rows: { people: 5, tasks: 2 } };
  const r = check(textSchema, 'SELECT 1;', opts);
  assert.equal(r.status, 'inconclusive');
  assert.equal(r.category, 'coverage_gap');
  assert.equal(r.coverage[0]!.coveredParents, 2);
  assert.match(formatMarkdown(r), /2\/5 parents covered/);
  assert.equal(check(textSchema, 'DELETE FROM tasks;', opts).category, 'data_loss');
  assert.equal(check('CREATE TABLE x(id TEXT PRIMARY KEY);', 'SELECT 1;', { defaultRows: 0 }).category, 'coverage_gap');
});

test('two links to the same parent table get distinct, balanced assignments', () => {
  const schema = textSchema + 'ALTER TABLE tasks ADD COLUMN reviewer TEXT REFERENCES people(id);';
  const r = check(schema, 'UPDATE tasks SET reviewer=owner;');
  assert.equal(r.category, 'link_changed');
  assert.equal(r.findings.length, 3);
  assert.equal(r.coverage.filter((c) => c.complete).length, 2);
});

test('protects named indexes and triggers, ignores implicit indexes and permits explicit removals', () => {
  const c = loadCaseFile(path.join(EXAMPLES, 'objects.json'));
  const r = rehearseCase(c);
  assert.equal(r.category, 'object_lost');
  assert.deepEqual(
    r.findings.map((f) => f.kind === 'object_lost' && f.name),
    ['by_title', 'capitalize'],
  );
  assert.match(formatMarkdown(r), /missing trigger capitalize/);
  assert.equal(
    check(c.schemaSql, c.migrationSql, { preserve: [{ table: 'articles', allowDrop: ['by_title', 'capitalize'] }] })
      .status,
    'pass',
  );
  assert.equal(
    check(c.schemaSql, 'ALTER TABLE articles RENAME TO news;', { renames: { tables: { articles: 'news' } } }).status,
    'pass',
  );
  assert.equal(check(c.schemaSql, 'DROP INDEX by_title; CREATE INDEX by_title ON articles(title);').status, 'pass');
});

test('plain SQL passes while an outer transaction and the Drizzle runner both lose data', () => {
  const contents = (name: string) => readFileSync(path.join(EXAMPLES, 'drizzle', name + '.sql'), 'utf8');
  const schema = contents('0000_chat'),
    sql = contents('0001_rebuild');
  assert.equal(check(schema, sql).status, 'pass');
  for (const runner of ['transaction', 'drizzle'] as const) {
    const r = check(schema, sql, { runner });
    assert.equal(r.category, 'data_loss');
    assert.equal(r.execution.runner, runner);
    assert.equal(r.reduction?.finalRows, 2);
  }
});

test('Drizzle journal uses the sync migrator and emits a portable SQL trace including both ledger rows', () => {
  const r = rehearseCase(loadCaseFile(path.join(EXAMPLES, 'drizzle.json')));
  assert.equal(r.execution.drizzleVersion, '0.45.4');
  assert.deepEqual(r.execution.pending, ['0001_rebuild']);
  assert.equal(r.category, 'data_loss');
  assert.deepEqual(r.counts.notes, { before: 6, after: 0 });
  assert.equal(r.reduction?.finalRows, 2);
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(r.repro!.sql);
    assert.equal(db.prepare('select count(*) as n from notes').get()!.n, 0);
    assert.equal(db.prepare('select count(*) as n from __drizzle_migrations').get()!.n, 2);
    assert.equal(db.prepare('select count(*) as n from chats').get()!.n, 1);
    assert.deepEqual(db.prepare('pragma foreign_key_check').all(), []);
  } finally {
    db.close();
  }
  assert.equal(rehearseCase(loadCaseFile(path.join(EXAMPLES, 'drizzle-fixed.json'))).status, 'pass');
});

const journal = (tags: string[]) =>
  JSON.stringify({
    dialect: 'sqlite',
    entries: tags.map((tag, idx) => ({ tag, when: idx + 1, idx, breakpoints: true })),
  });
test('discovers append-only migrations from Git and runs the entire pending batch together', () => {
  const t = tempCase({ 'db/meta/_journal.json': journal(['a']), 'db/a.sql': 'CREATE TABLE t(id TEXT PRIMARY KEY);' });
  const folder = path.join(t.dir, 'db');
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      ['-c', 'user.name=Tester', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args],
      { cwd: t.dir, stdio: 'pipe' },
    );
  try {
    git('init', '-q');
    git('add', '.');
    git('commit', '-qm', 'baseline');
    writeFileSync(path.join(folder, 'b.sql'), 'ALTER TABLE t ADD COLUMN x TEXT;');
    writeFileSync(path.join(folder, 'c.sql'), 'DELETE FROM t;');
    writeFileSync(path.join(folder, 'meta/_journal.json'), journal(['a', 'b', 'c']));
    const r = rehearseCase(loadSince(folder, 'HEAD'));
    assert.deepEqual(r.execution.pending, ['b', 'c']);
    assert.equal(r.category, 'data_loss');
    assert.equal(r.reduction?.finalRows, 1);
    assert.equal(run('drizzle', '--dir', folder, '--base', 'HEAD').status, 1);
    writeFileSync(path.join(folder, 'a.sql'), 'SELECT 1;');
    assert.throws(() => loadSince(folder, 'HEAD'), /edited/);
    assert.throws(() => loadDrizzleFolder(folder, 3), /baseline/);
  } finally {
    t.cleanup();
  }
});

test('journal guards reject invalid tags, dialects, timestamps and unsafe SQL', () => {
  const t = tempCase({
    'meta/_journal.json': journal(['a', '../x']),
    'a.sql': 'select 1;',
    'b.sql': "ATTACH 'x' AS x;",
  });
  try {
    assert.throws(() => loadDrizzleFolder(t.dir), /SQLite journal/);
    const set = (v: string) => writeFileSync(path.join(t.dir, 'meta/_journal.json'), v);
    set(journal(['a', 'b']).replace('sqlite', 'postgres'));
    assert.throws(() => loadDrizzleFolder(t.dir), /SQLite journal/);
    set(journal(['a', 'b']).replace('"when":2', '"when":1'));
    assert.throws(() => loadDrizzleFolder(t.dir), /increasing/);
    set(journal(['a', 'b']));
    assert.throws(() => loadDrizzleFolder(t.dir), /ATTACH/);
    assert.throws(
      () => parseCase({ version: 1, drizzle: { folder: '.' }, preserve: 'all' }, { baseDir: null }),
      /file-backed/,
    );
  } finally {
    t.cleanup();
  }
});

test('rejects multi-statement Drizzle chunks rather than silently skipping a statement', () => {
  const r = check(BLOG_SCHEMA, 'SELECT 1; DELETE FROM posts;', { runner: 'drizzle' });
  assert.equal(r.category, 'sql_error');
  assert.match(r.error!.message, /statement-breakpoint/);
});

test('CLI demo and journal mode work and validate runner-specific options', () => {
  assert.equal(run('demo').status, 0);
  const r = run('drizzle', '--dir', 'examples/drizzle', '-f', 'json');
  assert.equal(r.status, 1);
  assert.equal(JSON.parse(r.stdout).category, 'data_loss');
  assert.equal(run('drizzle', '--dir', 'examples/drizzle', '--pending', '1', '--base', 'HEAD').status, 3);
  assert.equal(run('rehearse', '-c', 'examples/drizzle.json', '--runner', 'sql').status, 3);
  assert.equal(run('rehearse', '-c', 'examples/cascade.json', '--runner', 'invalid').status, 3);
  const t = tempCase({ 'existing.sql': 'SELECT 1;' });
  try {
    const filename = path.join(t.dir, 'existing.sql');
    assert.equal(run('rehearse', '-c', 'examples/cascade.json', '--repro', filename).status, 3);
    assert.equal(readFileSync(filename, 'utf8'), 'SELECT 1;');
  } finally {
    t.cleanup();
  }
});

test('only an explicit CLI flag loads a project ORM', () => {
  const r = run('drizzle', '--dir', 'examples/drizzle', '--project-orm', '--format', 'json');
  assert.equal(r.status, 1, r.stderr);
  const report = JSON.parse(r.stdout);
  assert.equal(report.execution.drizzleSource, 'project');
  assert.equal(report.execution.drizzleVersion, '0.45.4');
  assert.equal(report.category, 'data_loss');
  assert.equal(run('rehearse', '-c', 'examples/cascade.json', '--project-orm').status, 3);
  assert.throws(
    () =>
      parseCase(
        {
          version: 1,
          schema: { sql: BLOG_SCHEMA },
          migration: { sql: 'SELECT 1;' },
          preserve: 'all',
          projectOrm: 'module',
        },
        { baseDir: null },
      ),
    /invalid case/,
  );
});

test('an open transaction cannot pass even on older Node releases', () => {
  const r = check(BLOG_SCHEMA, 'BEGIN; SELECT 1;');
  assert.equal(r.category, 'sql_error');
  assert.match(r.error!.message, /transaction/);
});

test('package version and generated schema are synchronized', () => {
  assert.equal(TOOL_VERSION, JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version);
  assert.deepEqual(JSON.parse(readFileSync(path.join(ROOT, 'schema/case.schema.json'), 'utf8')), caseJsonSchema());
});
