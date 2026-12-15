#!/usr/bin/env node
import './quiet-warnings.js';

// stdout belongs to the MCP protocol; every log line goes to stderr.
const log = (message: string): void => {
  process.stderr.write(`[rowwitness-mcp] ${message}\n`);
};

const { StdioServerTransport } = await import('@modelcontextprotocol/sdk/server/stdio.js');
const { createServer, rootsFromEnv } = await import('../mcp/server.js');
const { TOOL_VERSION } = await import('../version.js');

if (process.argv.includes('--help') || process.argv.includes('-h')) {
  process.stderr.write(
    `rowwitness-mcp ${TOOL_VERSION}\n` +
      'Local MCP server over stdio. Tool: rehearse_migration.\n' +
      'Env ROWWITNESS_ALLOWED_ROOTS: folders it may read (path-delimited). Default: working directory.\n',
  );
  process.exit(0);
}

const cwd = process.cwd();
const allowedRoots = rootsFromEnv(process.env, cwd);
const server = createServer({ allowedRoots, cwd, log });
const transport = new StdioServerTransport();
await server.connect(transport);
log(`ready (version ${TOOL_VERSION}, roots: ${allowedRoots.length})`);

const shutdown = async (): Promise<void> => {
  await server.close();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
