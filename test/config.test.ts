import { test } from 'node:test';
import assert from 'node:assert/strict';
import { symlinkSync } from 'node:fs';
import path from 'node:path';
import { ConfigError, loadCaseFile, parseCase, withMigrationFile } from '../src/engine/config.js';
import { BLOG_SCHEMA, EXAMPLES, tempCase } from './helpers.js';

const minimal = {
  version: 1,
  schema: { sql: BLOG_SCHEMA },
  migration: { sql: 'ALTER TABLE posts ADD COLUMN x TEXT;' },
  preserve: [{ table: 'posts' }],
};

test('applies defaults to an inline case', () => {
  const c = parseCase(minimal, { baseDir: null });
  assert.equal(c.seed, 42);
  assert.equal(c.defaultRows, 3);
  assert.equal(c.foreignKeys, true);
  assert.deepEqual(c.reduce, { enabled: true, maxAttempts: 200 });
  assert.equal(c.preserve[0]?.fields, 'all');
  assert.equal(c.sources.schema, 'inline');
});

test('reports every schema problem with its path', () => {
  assert.throws(
    () => parseCase({ version: 2, schema: 1, preserve: [], extra: true }, { baseDir: null }),
    (err: unknown) => {
      assert.ok(err instanceof ConfigError);
      const text = err.issues.join('\n');
      assert.match(text, /version/);
      assert.match(text, /migration/);
      assert.match(text, /preserve/);
      return true;
    },
  );
});

test('file references need a config folder', () => {
  assert.throws(
    () => parseCase({ ...minimal, schema: 'schema.sql' }, { baseDir: null }),
    /file references need a config file/,
  );
});

test('refuses SQL that could reach a real database', () => {
  assert.throws(
    () => parseCase({ ...minimal, migration: { sql: "ATTACH 'prod.db' AS p;" } }, { baseDir: null }),
    /refused/,
  );
});

test('loads a case file and its SQL files', () => {
  const c = loadCaseFile(path.join(EXAMPLES, 'cascade.json'));
  assert.equal(c.name, 'cascade');
  assert.match(c.migrationSql, /DROP TABLE authors/);
  assert.equal(c.rows['posts'], 6);
});

test('refuses SQL files outside the config folder', () => {
  const t = tempCase({
    'case/case.json': JSON.stringify({ ...minimal, migration: '../outside.sql' }),
    'outside.sql': 'SELECT 1;',
  });
  try {
    assert.throws(() => loadCaseFile(path.join(t.dir, 'case', 'case.json')), /outside the authorized folders/);
  } finally {
    t.cleanup();
  }
});

test('refuses symlinks that leave the authorized folder', () => {
  const t = tempCase({
    'case/case.json': JSON.stringify({ ...minimal, migration: 'link/secret.sql' }),
    'outside/secret.sql': 'SELECT 1;',
  });
  try {
    // Directory junctions on Windows exercise realpath without privileged symlinks.
    symlinkSync(
      path.join(t.dir, 'outside'),
      path.join(t.dir, 'case', 'link'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    assert.throws(() => loadCaseFile(path.join(t.dir, 'case', 'case.json')), /outside the authorized folders/);
  } finally {
    t.cleanup();
  }
});

test('only .sql files are read as SQL', () => {
  const t = tempCase({ 'case.json': JSON.stringify({ ...minimal, migration: 'notes.txt' }), 'notes.txt': 'x' });
  try {
    assert.throws(() => loadCaseFile(path.join(t.dir, 'case.json')), /must end in \.sql/);
  } finally {
    t.cleanup();
  }
});

test('migration override stays inside the allowed roots', () => {
  const c = loadCaseFile(path.join(EXAMPLES, 'cascade.json'));
  const fixed = withMigrationFile(c, path.join(EXAMPLES, 'blog', 'add-email.fixed.sql'), [EXAMPLES]);
  assert.match(fixed.migrationSql, /foreign_keys = OFF/);
  assert.throws(() => withMigrationFile(c, '/etc/hosts.sql', [EXAMPLES]), /outside the authorized folders/);
});

test('invalid JSON gives a readable error', () => {
  const t = tempCase({ 'case.json': '{ "version": 1, ' });
  try {
    assert.throws(() => loadCaseFile(path.join(t.dir, 'case.json')), /not valid JSON/);
  } finally {
    t.cleanup();
  }
});

test('file sources are shown relative to the working folder with forward slashes', () => {
  const c = loadCaseFile('examples/cascade.json', { allowedRoots: [process.cwd()] });
  assert.equal(c.sources.schema, 'examples/blog/schema.sql');
  assert.equal(c.sources.migration, 'examples/blog/add-email.broken.sql');
});
