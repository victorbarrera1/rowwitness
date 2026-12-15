import { test } from 'node:test';
import path from 'node:path';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer, rootsFromEnv } from '../src/mcp/server.js';
import { ROOT } from './helpers.js';

async function connect() {
  const server = createServer({ allowedRoots: [ROOT], cwd: ROOT, log: () => undefined });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0.0.0' });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return { client, close: async () => { await client.close(); await server.close(); } };
}

test('lists rehearse_migration with a validated input schema', async () => {
  const { client, close } = await connect();
  try {
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === 'rehearse_migration');
    assert.ok(tool);
    assert.ok(tool.inputSchema.properties && 'config' in tool.inputSchema.properties);
    assert.equal(tool.annotations?.readOnlyHint, true);
  } finally {
    await close();
  }
});

test('rehearses a case file and returns the report as structured content', async () => {
  const { client, close } = await connect();
  try {
    const res = await client.callTool({ name: 'rehearse_migration', arguments: { config: 'examples/cascade.json' } });
    const report = res.structuredContent as { status: string; reduction: { finalRows: number } };
    assert.equal(report.status, 'fail');
    assert.equal(report.reduction.finalRows, 2);
    const text = (res.content as Array<{ type: string; text: string }>)[0]?.text ?? '';
    assert.match(text, /Reproduction SQL/);
  } finally {
    await close();
  }
});

test('argument errors come back as tool errors, not crashes', async () => {
  const { client, close } = await connect();
  try {
    const both = await client.callTool({
      name: 'rehearse_migration',
      arguments: { config: 'examples/cascade.json', case: { version: 1 } },
    });
    assert.equal(both.isError, true);
    const bad = await client.callTool({ name: 'rehearse_migration', arguments: { case: { version: 1 } } });
    assert.equal(bad.isError, true);
    const outside = await client.callTool({ name: 'rehearse_migration', arguments: { config: '/etc/passwd' } });
    assert.equal(outside.isError, true);
    const typeErr = await client.callTool({ name: 'rehearse_migration', arguments: { config: 'x.json', seed: 'abc' } });
    assert.equal(typeErr.isError, true);
  } finally {
    await close();
  }
});

test('includeRepro=false drops the SQL', async () => {
  const { client, close } = await connect();
  try {
    const res = await client.callTool({
      name: 'rehearse_migration',
      arguments: { config: 'examples/cascade.json', includeRepro: false },
    });
    assert.equal((res.structuredContent as { repro?: unknown }).repro, undefined);
  } finally {
    await close();
  }
});

test('allowed roots come from the environment', () => {
  const work = path.resolve('/work');
  assert.deepEqual(rootsFromEnv({}, work), [work]);
  const other = path.resolve('/b');
  assert.deepEqual(rootsFromEnv({ ROWWITNESS_ALLOWED_ROOTS: `a${path.delimiter}${other}` }, work), [
    path.join(work, 'a'),
    other,
  ]);
});
