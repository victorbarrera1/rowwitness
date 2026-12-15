import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import initSqlJs from 'sql.js';
import { drizzle } from 'drizzle-orm/sql-js';
import { migrate } from 'drizzle-orm/sql-js/migrator';
import { loadCaseFile, rehearseCase } from '../dist/src/index.js';
import { buildPlan, datasetFor } from '../dist/src/engine/rehearse.js';
import { insertStatement } from '../dist/src/engine/generate.js';

// This test uses a different SQLite build and the public SQL.js adapter end to end.
test('the public Drizzle SQL.js adapter agrees on both the cascade and the control', async (t) => {
  const SQL = await initSqlJs();
  const migrationsFolder = mkdtempSync(path.join(tmpdir(), 'rowwitness-adapter-'));
  t.after(() => rmSync(migrationsFolder, { recursive: true, force: true }));
  mkdirSync(path.join(migrationsFolder, 'meta'));
  const journalFile = path.join(migrationsFolder, 'meta', '_journal.json');
  const journal = JSON.parse(readFileSync('examples/drizzle/meta/_journal.json', 'utf8'));
  copyFileSync('examples/drizzle/0000_chat.sql', path.join(migrationsFolder, '0000_chat.sql'));
  const config = loadCaseFile('examples/drizzle.json');
  const plan = buildPlan(config);
  assert.ok(plan.ok);
  const inserts = datasetFor(plan.plan, config.seed).rows.map(insertStatement);
  for (const name of ['drizzle', 'drizzle-fixed']) {
    const current = loadCaseFile('examples/' + name + '.json');
    const report = rehearseCase(current);
    const db = new SQL.Database();
    const count = (table) => db.exec('SELECT COUNT(*) FROM ' + table)[0].values[0][0];
    try {
      const orm = drizzle(db);
      db.exec('PRAGMA foreign_keys=ON;');
      writeFileSync(journalFile, JSON.stringify({ ...journal, entries: journal.entries.slice(0, 1) }));
      migrate(orm, { migrationsFolder });
      for (const insert of inserts) db.exec(insert);
      assert.equal(count('notes'), 6);
      writeFileSync(journalFile, JSON.stringify(journal));
      writeFileSync(path.join(migrationsFolder, '0001_rebuild.sql'), current.migrationSql);
      migrate(orm, { migrationsFolder });
      assert.equal(count('__drizzle_migrations'), 2);
      assert.equal(count('chats'), report.counts.chats.after);
      assert.equal(count('notes'), name === 'drizzle' ? 0 : 6);
      assert.equal(count('notes'), report.counts.notes.after);
      assert.deepEqual(db.exec('PRAGMA foreign_key_check;'), []);
    } finally {
      db.close();
    }
  }
});
