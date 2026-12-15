import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { postSummary } from '../scripts/comment.mjs';

function env(t) {
  const dir = mkdtempSync(join(tmpdir(), 'rowwitness-action-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return {
    RUNNER_TEMP: dir,
    GITHUB_WORKSPACE: process.cwd(),
    GITHUB_STEP_SUMMARY: join(dir, 'summary.md'),
    GITHUB_OUTPUT: join(dir, 'output'),
    GITHUB_EVENT_PATH: join(dir, 'pr.json'),
    RW_REPORT: dir,
  };
}
test('CI summary omits SQL and saves replay artifacts for the losing batch', (t) => {
  const e = env(t);
  const r = spawnSync(process.execPath, ['scripts/action.mjs'], {
    env: { ...process.env, ...e, RW_DIR: 'examples/drizzle' },
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  const outputs = readFileSync(e.GITHUB_OUTPUT, 'utf8');
  assert.match(outputs, /exit-code=1/);
  const dir = outputs.match(/report-dir=(.+)/)[1];
  const summary = readFileSync(e.GITHUB_STEP_SUMMARY, 'utf8');
  assert.match(summary, /FAIL.*data_loss/);
  assert.match(summary, /Drizzle 0.45.4/);
  assert.doesNotMatch(summary, /DROP TABLE/);
  assert.match(readFileSync(join(dir, 'repro.sql'), 'utf8'), /DROP TABLE/);
  assert.equal(JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8')).category, 'data_loss');
});
test('policy allows advisory runs but never hides setup errors', () => {
  for (const [policy, code, expected] of [
    ['non-pass', 2, 2],
    ['failure', 2, 0],
    ['failure', 1, 1],
    ['never', 1, 0],
    ['never', 3, 3],
    ['never', 4, 4],
  ]) {
    const r = spawnSync(process.execPath, ['scripts/policy.mjs'], {
      env: { ...process.env, RW_POLICY: policy, RW_EXIT: String(code) },
    });
    assert.equal(r.status, expected);
  }
});
test('comment transport updates the bot comment, creates one if absent, skips forks', async (t) => {
  const e = {
    ...env(t),
    GITHUB_EVENT_NAME: 'pull_request',
    GITHUB_REPOSITORY: 'a/b',
    GITHUB_API_URL: 'https://example.invalid',
    RW_TOKEN: 'mock-token',
  };
  writeFileSync(e.GITHUB_STEP_SUMMARY, 'testing');
  const event = (repo) =>
    writeFileSync(
      e.GITHUB_EVENT_PATH,
      JSON.stringify({ pull_request: { number: 1, head: { repo: { full_name: repo } } } }),
    );
  let comments = [];
  const requests = [];
  const mock = async (url, opts) => {
    requests.push([url, opts.method]);
    return { ok: true, json: async () => comments };
  };
  event('other/b');
  await postSummary(e, mock);
  assert.equal(requests.length, 0);
  event('a/b');
  await postSummary(e, mock);
  assert.equal(requests.at(-1)[1], 'POST');
  comments = [{ id: 5, user: { login: 'github-actions[bot]' }, body: '<!-- rowwitness:summary -->' }];
  await postSummary(e, mock);
  assert.deepEqual(requests.at(-1), ['https://example.invalid/repos/a/b/issues/comments/5', 'PATCH']);
});
