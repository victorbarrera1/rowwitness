/**
 * 20 second demo: the broken migration runs without an SQL error yet loses
 * posts; RowWitness shrinks it to one author and one post, the reproduction
 * script shows the loss in a clean database, and the fixed migration passes.
 * Exit 0 only if the detector is right on both migrations.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '../src/bin/quiet-warnings.js';

const { loadCaseFile, withMigrationFile } = await import('../src/engine/config.js');
const { rehearseCase } = await import('../src/engine/run.js');
const { formatHuman, toJson } = await import('../src/cli/format.js');
const { DatabaseSync } = await import('node:sqlite');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const examples = path.join(root, 'examples');
const outDir = path.join(root, 'reports', 'demo');
mkdirSync(outDir, { recursive: true });
const say = (s = ''): void => {
  process.stdout.write(`${s}\n`);
};

let ok = true;
const expect = (label: string, cond: boolean): void => {
  say(`${cond ? '  [ok]' : '  [UNEXPECTED]'} ${label}`);
  if (!cond) ok = false;
};

say('== 1. Broken migration: rebuild "authors" with foreign keys on ==');
const broken = rehearseCase(loadCaseFile(path.join(examples, 'cascade.json')), { seed: 42 });
say(formatHuman(broken, 'reports/demo/repro.sql'));
writeFileSync(path.join(outDir, 'broken.json'), `${toJson(broken)}\n`);
expect('SQL ran without error', broken.error === undefined);
expect('posts were lost (data_loss)', broken.status === 'fail' && broken.category === 'data_loss');
const kept = broken.reduction?.rows ?? [];
expect(
  'reduced to one author and one post',
  kept.length === 2 && kept.filter((r) => r.table === 'authors').length === 1 && kept.filter((r) => r.table === 'posts').length === 1,
);

say('');
say('== 2. Replay the 2-row reproduction SQL in a clean database ==');
const repro = broken.repro?.sql ?? '';
writeFileSync(path.join(outDir, 'repro.sql'), repro);
const db = new DatabaseSync(':memory:');
let replayed = false;
try {
  db.exec(repro);
  const post = kept.find((r) => r.table === 'posts');
  const row = db.prepare('SELECT COUNT(*) AS n FROM posts WHERE id = ?').get(post?.key ?? -1) as { n: number };
  say(`  posts #${post?.key} after migration: ${row.n} row(s)`);
  replayed = row.n === 0;
} finally {
  db.close();
}
expect('reproduction script shows the lost post', replayed);

say('');
say('== 3. Fixed migration: foreign keys off during the rebuild ==');
const fixedCase = withMigrationFile(
  loadCaseFile(path.join(examples, 'cascade.json')),
  path.join(examples, 'blog', 'add-email.fixed.sql'),
  [examples],
);
const fixed = rehearseCase(fixedCase, { seed: 42 });
say(formatHuman(fixed));
writeFileSync(path.join(outDir, 'fixed.json'), `${toJson(fixed)}\n`);
expect('fixed migration preserves every row', fixed.status === 'pass' && fixed.category === 'preserved');

say('');
say(ok ? 'DEMO OK: the detector flagged the broken migration and passed the fixed one.' : 'DEMO FAILED: see [UNEXPECTED] lines.');
say(`evidence: reports/demo/broken.json, reports/demo/repro.sql, reports/demo/fixed.json`);
process.exitCode = ok ? 0 : 1;
