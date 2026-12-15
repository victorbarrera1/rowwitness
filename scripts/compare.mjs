import '../dist/src/bin/quiet-warnings.js';
import { spawnSync } from 'node:child_process';
import { loadCaseFile, rehearseCase } from '../dist/src/index.js';

const doctor = process.argv[2] || 'sqlite-doctor';
const cases = [
  'cascade',
  'cascade-fixed',
  'reparent',
  'reparent-fixed',
  'objects',
  'drizzle',
  'drizzle-fixed',
  'add-column',
];
const rows = [];
for (const name of cases) {
  const config = loadCaseFile('examples/' + name + '.json');
  const report = rehearseCase(config);
  let sql = config.migrationSql;
  if (config.runner === 'drizzle') sql = 'BEGIN;\n' + sql + '\nCOMMIT;';
  const input = ['PRAGMA foreign_keys=ON;', config.schemaSql, sql].join('\n');
  const result = spawnSync(doctor, ['--format', 'json', '-'], { input, encoding: 'utf8' });
  if (result.error) throw result.error;
  if (!result.stdout) throw new Error(result.stderr || 'No JSON from sqlite-doctor');
  const analysis = JSON.parse(result.stdout);
  if (!analysis.complete)
    throw new Error('Incomplete analysis for ' + name + ': ' + JSON.stringify(analysis.incomplete));
  rows.push({
    name,
    rowwitness: report.category,
    'sqlite-doctor': analysis.findings.map((f) => f.code).join(', ') || 'none',
  });
}
console.table(rows);
