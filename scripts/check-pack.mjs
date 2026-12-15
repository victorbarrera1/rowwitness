import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const npm = process.env.npm_execpath;
if (!npm) throw new Error('Use npm run test:pack');
const temp = mkdtempSync(path.join(tmpdir(), 'rowwitness-pack-'));
const run = (cwd, ...args) => execFileSync(process.execPath, args, { cwd, encoding: 'utf8', timeout: 180000 });
const manifest = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
try {
  run(root, npm, 'pack', '--pack-destination', temp, '--silent');
  const tarball = 'rowwitness-' + manifest.version + '.tgz';
  assert.deepEqual(readdirSync(temp), [tarball]);
  writeFileSync(path.join(temp, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
  run(temp, npm, 'install', '--no-save', '--ignore-scripts', '--no-audit', '--no-fund', path.join(temp, tarball));
  const installed = path.join(temp, 'node_modules', 'rowwitness');
  for (const target of [
    manifest.main,
    manifest.types,
    ...Object.values(manifest.bin),
    'README.md',
    'README.es.md',
    'LICENSE',
    'schema/case.schema.json',
    'docs/drizzle.md',
    'docs/github.md',
    'examples/drizzle/meta/_journal.json',
  ]) {
    assert.ok(existsSync(path.join(installed, target)), 'missing from npm tarball: ' + target);
  }
  for (const file of ['.env', 'src', 'dist/test', 'dist/scripts', 'test', 'reports', 'work', '.github']) {
    assert.ok(!existsSync(path.join(installed, file)), 'unexpected tarball file: ' + file);
  }
  for (const name of Object.keys(manifest.bin)) {
    assert.ok(existsSync(path.join(temp, 'node_modules', '.bin', name + (process.platform === 'win32' ? '.cmd' : ''))));
  }
  const demo = run(temp, npm, 'exec', '--offline', '--', 'rowwitness', 'demo');
  assert.match(demo, /Demo passed/);
  assert.match(demo, /9 -> 2/);
  const api = run(
    temp,
    '--input-type=module',
    '--eval',
    `
    import { loadCaseFile, rehearseCase, TOOL_VERSION } from 'rowwitness';
    const r = rehearseCase(loadCaseFile('node_modules/rowwitness/examples/reparent.json'));
    console.log([TOOL_VERSION, r.category, r.status].join(' '));`,
  );
  assert.equal(api.trim(), manifest.version + ' link_changed fail');
  const mcp = run(root, path.join(root, 'dist/scripts/mcp-smoke.js'), installed);
  assert.match(mcp, /MCP smoke test passed/);
  console.log('Verified ' + tarball + ' in a clean project. CLI, ESM import, MCP, schema and fixtures passed.');
} finally {
  rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
}
