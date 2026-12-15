import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT, tempCase } from './helpers.js';

const BIN = path.join(ROOT, 'dist', 'src', 'bin', 'rowwitness.js');

function run(args: string[], cwd = ROOT) {
  const r = spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8' });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

test('exit 1 and a readable report for the cascade case', () => {
  const r = run(['rehearse', '--config', 'examples/cascade.json', '--seed', '42']);
  assert.equal(r.code, 1);
  assert.match(r.stdout, /FAIL {2}data_loss/);
  assert.match(r.stdout, /9 -> 2 rows/);
  assert.equal(r.stderr, '', 'no warnings on stderr');
});

test('exit 0 with the fixed migration', () => {
  const r = run(['rehearse', '-c', 'examples/cascade.json', '-m', 'examples/blog/add-email.fixed.sql']);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /PASS {2}preserved/);
});

test('exit 2 for an unsupported schema', () => {
  assert.equal(run(['rehearse', '-c', 'examples/unsupported.json']).code, 2);
});

test('versioned JSON output', () => {
  const r = run(['rehearse', '-c', 'examples/reparent.json', '--format', 'json']);
  assert.equal(r.code, 1);
  const report = JSON.parse(r.stdout);
  assert.equal(report.schema, 'rowwitness.report/v1');
  assert.equal(report.category, 'link_changed');
  assert.equal(typeof report.repro.sql, 'string');
  assert.ok(!r.stdout.includes(ROOT), 'no absolute local paths in the report');
});

test('markdown output for pull requests', () => {
  const r = run(['rehearse', '-c', 'examples/cascade.json', '-f', 'markdown']);
  assert.match(r.stdout, /^### RowWitness: FAIL/);
  assert.match(r.stdout, /\| `posts` \| 6 \| 0 \|/);
});

test('--repro writes a runnable script', () => {
  const t = tempCase({});
  try {
    const out = path.join(t.dir, 'repro.sql');
    const r = run(['rehearse', '-c', 'examples/cascade.json', '--repro', out]);
    assert.equal(r.code, 1);
    assert.ok(existsSync(out));
    assert.match(readFileSync(out, 'utf8'), /-- 3\. migration under test/);
  } finally {
    t.cleanup();
  }
});

test('usage and config errors exit 3', () => {
  assert.equal(run(['rehearse']).code, 3);
  assert.equal(run(['rehearse', '-c', 'examples/cascade.json', '--seed', 'abc']).code, 3);
  assert.equal(run(['rehearse', '-c', 'examples/cascade.json', '--format', 'xml']).code, 3);
  assert.equal(run(['rehearse', '-c', 'examples/cascade.json', '--bogus']).code, 3);
  assert.equal(run(['frobnicate']).code, 3);
  const j = run(['rehearse', '-c', 'missing.json', '--format', 'json']);
  assert.equal(j.code, 3);
  assert.equal(JSON.parse(j.stdout).error.code, 'config_error');
});

test('validate checks a case without running the migration', () => {
  const ok = run(['validate', '-c', 'examples/cascade.json', '--format', 'json']);
  assert.equal(ok.code, 0);
  assert.equal(JSON.parse(ok.stdout).valid, true);
  assert.equal(run(['validate', '-c', 'examples/unsupported.json']).code, 2);
});

test('help, version and ci-recipe', () => {
  const h = run(['--help']);
  assert.equal(h.code, 0);
  assert.match(h.stdout, /Exit codes:/);
  assert.match(run(['help', 'rehearse']).stdout, /--max-attempts/);
  assert.match(run(['--version']).stdout, /^\d+\.\d+\.\d+/);
  const ci = run(['ci-recipe', '--config', 'db/case.json']);
  assert.equal(ci.code, 0);
  assert.match(ci.stdout, /--config db\/case\.json/);
  assert.match(ci.stdout, /permissions:\n {2}contents: read/);
});
