#!/usr/bin/env node
import './quiet-warnings.js';

const { main } = await import('../cli/main.js');
const code = await main(process.argv.slice(2), {
  stdout: (s) => process.stdout.write(s),
  stderr: (s) => process.stderr.write(s),
  cwd: process.cwd(),
});
process.exitCode = code;
