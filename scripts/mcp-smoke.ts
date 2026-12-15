/**
 * End to end MCP check: start the stdio server as a child process, initialize,
 * list tools and call rehearse_migration on the demo cases.
 * Exits 0 only when every expectation holds.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

import { TOOL_VERSION } from '../src/version.js';

const root = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const serverEntry = path.join(root, 'dist', 'src', 'bin', 'rowwitness-mcp.js');

let failures = 0;
function check(label: string, ok: boolean, detail = ''): void {
  if (!ok) failures += 1;
  process.stdout.write(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? `  (${detail})` : ''}\n`);
}

interface ReportLike {
  status?: string;
  category?: string;
  reduction?: { finalRows?: number; rows?: Array<{ table: string; key: number | string }> };
}

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [serverEntry],
  cwd: root,
  stderr: 'pipe',
});
const client = new Client({ name: 'rowwitness-smoke', version: TOOL_VERSION });
const stderr: string[] = [];
transport.stderr?.on('data', (d: Buffer) => stderr.push(d.toString()));

try {
  await client.connect(transport);
  const info = client.getServerVersion();
  check('initialize', info?.name === 'rowwitness', `${info?.name} ${info?.version}`);

  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name);
  check('tools/list exposes rehearse_migration', names.includes('rehearse_migration'), names.join(', '));

  const journal = await client.callTool({
    name: 'rehearse_migration',
    arguments: { config: 'examples/drizzle.json' },
  });
  const d = journal.structuredContent as ReportLike | undefined;
  check(
    'Drizzle replay reduces to two rows with text keys',
    d?.category === 'data_loss' &&
      d.reduction?.finalRows === 2 &&
      d.reduction.rows?.every((row) => typeof row.key === 'string') === true,
  );

  const broken = await client.callTool({
    name: 'rehearse_migration',
    arguments: { config: 'examples/cascade.json', seed: 42 },
  });
  const b = broken.structuredContent as ReportLike | undefined;
  check(
    'cascade (broken) fails with data_loss',
    b?.status === 'fail' && b?.category === 'data_loss',
    `${b?.status} ${b?.category}`,
  );
  const kept = (b?.reduction?.rows ?? [])
    .map((r) => r.table)
    .sort()
    .join(',');
  check('cascade reduces to one author and one post', kept === 'authors,posts', kept);

  const fixed = await client.callTool({
    name: 'rehearse_migration',
    arguments: { config: 'examples/cascade.json', migration: 'examples/blog/add-email.fixed.sql', seed: 42 },
  });
  const f = fixed.structuredContent as ReportLike | undefined;
  check('cascade (fixed migration) passes', f?.status === 'pass', `${f?.status} ${f?.category}`);

  const inline = await client.callTool({
    name: 'rehearse_migration',
    arguments: {
      case: {
        version: 1,
        name: 'inline-reparent',
        schema: {
          sql: 'CREATE TABLE a (id INTEGER PRIMARY KEY, n TEXT); CREATE TABLE b (id INTEGER PRIMARY KEY, a_id INTEGER NOT NULL REFERENCES a(id));',
        },
        migration: { sql: 'UPDATE b SET a_id = (SELECT MIN(id) FROM a);' },
        rows: { a: 3, b: 4 },
        preserve: [{ table: 'b' }],
      },
    },
  });
  const i = inline.structuredContent as ReportLike | undefined;
  check('inline case detects a moved link', i?.category === 'link_changed', `${i?.status} ${i?.category}`);

  const outside = await client.callTool({
    name: 'rehearse_migration',
    arguments: { config: '../outside.json' },
  });
  check('path outside the allowed roots is refused', outside.isError === true);
} catch (err) {
  check('mcp session', false, err instanceof Error ? err.message : String(err));
} finally {
  await client.close().catch(() => undefined);
}

const logged = stderr.join('');
check('server logs go to stderr', /\[rowwitness-mcp\] ready/.test(logged));
process.stdout.write(failures === 0 ? '\nMCP smoke test passed\n' : `\nMCP smoke test: ${failures} check(s) failed\n`);
process.exitCode = failures === 0 ? 0 : 1;
