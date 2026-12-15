import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ROOT } from './helpers.js';

// These tests prove that the example configurations launch the server as
// written (with the placeholder paths replaced). They do not prove that any
// client accepts the file: see examples/clients/README.md.

interface Entry {
  command: string;
  args: string[];
  env: Record<string, string>;
}

const CLIENTS = path.join(ROOT, 'examples', 'clients');

function fromJson(rel: string): Entry {
  const parsed = JSON.parse(readFileSync(path.join(CLIENTS, rel), 'utf8')) as {
    mcpServers: Record<string, Entry>;
  };
  const entry = parsed.mcpServers['rowwitness'];
  assert.ok(entry, `${rel} defines mcpServers.rowwitness`);
  return entry;
}

/** Reads the few keys the Codex example uses, without a TOML dependency. */
function fromCodexToml(rel: string): Entry {
  const text = readFileSync(path.join(CLIENTS, rel), 'utf8');
  assert.match(text, /^\[mcp_servers\.rowwitness\]$/m);
  const command = /^command = "([^"]+)"$/m.exec(text)?.[1];
  const args = /^args = (\[.*\])$/m.exec(text)?.[1];
  const root = /^ROWWITNESS_ALLOWED_ROOTS = "([^"]+)"$/m.exec(text)?.[1];
  assert.ok(command && args && root, `${rel} has command, args and env`);
  return { command, args: JSON.parse(args) as string[], env: { ROWWITNESS_ALLOWED_ROOTS: root } };
}

function localize(e: Entry): Entry {
  const swap = (s: string) =>
    s.replace('/path/to/rowwitness', ROOT).replace('/path/to/your/project', ROOT);
  return {
    command: e.command === 'node' ? process.execPath : e.command,
    args: e.args.map(swap),
    env: Object.fromEntries(Object.entries(e.env).map(([k, v]) => [k, swap(v)])),
  };
}

const configs: Array<[string, () => Entry]> = [
  ['Claude Code .mcp.json', () => fromJson('claude-code/.mcp.json')],
  ['Cursor .cursor/mcp.json', () => fromJson('cursor/.cursor/mcp.json')],
  ['Antigravity .agents/mcp_config.json', () => fromJson('antigravity/.agents/mcp_config.json')],
  ['Codex .codex/config.toml', () => fromCodexToml('codex/.codex/config.toml')],
];

for (const [label, read] of configs) {
  test(`${label} launches the server and exposes rehearse_migration`, async () => {
    const entry = localize(read());
    const transport = new StdioClientTransport({
      command: entry.command,
      args: entry.args,
      env: { ...process.env, ...entry.env } as Record<string, string>,
      cwd: ROOT,
      stderr: 'ignore',
    });
    const client = new Client({ name: 'config-check', version: '0.0.0' });
    await client.connect(transport);
    try {
      const { tools } = await client.listTools();
      assert.deepEqual(tools.map((t) => t.name), ['rehearse_migration']);
    } finally {
      await client.close();
    }
  });
}
