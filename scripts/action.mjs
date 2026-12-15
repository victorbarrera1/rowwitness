import '../dist/src/bin/quiet-warnings.js';
import { appendFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const { main } = await import('../dist/src/cli/main.js');
const { formatMarkdown } = await import('../dist/src/cli/format.js');

const env = process.env;
const root = env.GITHUB_WORKSPACE;
const folder = mkdtempSync(path.join(env.RUNNER_TEMP, 'rowwitness-'));
const args = env.RW_DIR ? ['drizzle', '--dir', env.RW_DIR] : ['rehearse'];
for (const [name, value] of Object.entries({
  config: env.RW_CONFIG,
  pending: env.RW_PENDING,
  base: env.RW_BASE,
  seed: env.RW_SEED,
}))
  if (value) args.push('--' + name, value);
args.push('--format', 'json');
let json = '';
const code = await main(args, { cwd: root, stdout: (s) => (json += s), stderr: () => {} });
const r = JSON.parse(json);
const status = r.status ?? 'error';
const category = r.category ?? r.error.code;
const summary = r.status
  ? formatMarkdown(r, false)
  : '### RowWitness: ERROR\n\n    ' + String(r.error.message).replace(/[\r\n]/g, ' ') + '\n';
const compact =
  summary.length > 30000 ? summary.slice(0, 29800) + '\n\nSee report.json for the complete result.\n' : summary;
writeFileSync(path.join(folder, 'report.json'), json);
writeFileSync(path.join(folder, 'summary.md'), compact);
if (r.repro) writeFileSync(path.join(folder, 'repro.sql'), r.repro.sql);
appendFileSync(env.GITHUB_STEP_SUMMARY, compact);
appendFileSync(env.GITHUB_OUTPUT, `status=${status}\ncategory=${category}\nexit-code=${code}\nreport-dir=${folder}\n`);
console.log('RowWitness', status, category);
