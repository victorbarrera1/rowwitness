import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { ConfigError, loadCaseFile, parseCase, withMigrationFile, type CaseConfig } from '../engine/config.js';
import { rehearseCase } from '../engine/run.js';
import { formatHuman, toJson } from '../cli/format.js';
import { TOOL_VERSION } from '../version.js';

export interface ServerOptions {
  /** Folders the server may read case and SQL files from. */
  allowedRoots: string[];
  /** Base folder for relative paths in tool arguments. */
  cwd: string;
  log: (message: string) => void;
}

/** Roots from ROWWITNESS_ALLOWED_ROOTS (path-delimited) or the working directory. */
export function rootsFromEnv(env: NodeJS.ProcessEnv, cwd: string): string[] {
  const raw = env['ROWWITNESS_ALLOWED_ROOTS'];
  if (!raw) return [cwd];
  return raw
    .split(path.delimiter)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => path.resolve(cwd, p));
}

const inputShape = {
  config: z
    .string()
    .min(1)
    .optional()
    .describe('Path to a case file (JSON). Relative paths start at the server working directory.'),
  case: z
    .record(z.string(), z.unknown())
    .optional()
    .describe('Inline case object (same format as a case file); schema and migration must be { "sql": "..." }.'),
  migration: z
    .string()
    .min(1)
    .optional()
    .describe('Optional .sql file that replaces the migration of the case, e.g. a fixed version.'),
  seed: z.number().int().optional().describe('Integer seed for the synthetic rows. Default: the case seed or 42.'),
  reduce: z.boolean().optional().describe('Shrink a failure to the smallest failing set of rows. Default true.'),
  maxAttempts: z.number().int().min(1).max(10000).optional().describe('Reduction budget. Default 200.'),
  includeRepro: z.boolean().optional().describe('Include the reproduction SQL in the result. Default true.'),
};

export function createServer(options: ServerOptions): McpServer {
  const server = new McpServer({ name: 'rowwitness', version: TOOL_VERSION });

  server.registerTool(
    'rehearse_migration',
    {
      title: 'Rehearse an SQLite migration',
      description:
        'Runs an SQLite migration on a throwaway in-memory database seeded with deterministic synthetic rows, ' +
        'checks that the declared rows, foreign key links and fields survive, and on failure returns the smallest ' +
        'set of rows that still fails plus reproduction SQL. Never opens real databases. Provide "config" (path) or "case" (inline).',
      inputSchema: inputShape,
      annotations: { readOnlyHint: true, openWorldHint: false, idempotentHint: true },
    },
    async (args) => {
      try {
        if ((args.config ? 1 : 0) + (args.case ? 1 : 0) !== 1) {
          throw new ConfigError('pass exactly one of "config" or "case"');
        }
        let config: CaseConfig;
        if (args.config) {
          const abs = path.resolve(options.cwd, args.config);
          config = loadCaseFile(abs, { allowedRoots: options.allowedRoots });
        } else {
          config = parseCase(args.case, { baseDir: null, allowedRoots: options.allowedRoots });
        }
        if (args.migration) {
          config = withMigrationFile(config, path.resolve(options.cwd, args.migration), options.allowedRoots);
        }
        const report = rehearseCase(config, {
          ...(args.seed !== undefined ? { seed: args.seed } : {}),
          ...(args.reduce !== undefined ? { reduce: args.reduce } : {}),
          ...(args.maxAttempts !== undefined ? { maxAttempts: args.maxAttempts } : {}),
        });
        if (args.includeRepro === false) delete report.repro;
        options.log(`rehearse_migration ${report.case.name}: ${report.status} ${report.category} (${report.durationMs} ms)`);
        const json = toJson(report);
        const text =
          formatHuman(report) + (report.repro ? `\nReproduction SQL:\n\n${report.repro.sql}` : '');
        return {
          content: [{ type: 'text' as const, text }],
          structuredContent: JSON.parse(json) as Record<string, unknown>,
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        options.log(`rehearse_migration error: ${message}`);
        const code = err instanceof ConfigError ? 'config_error' : 'internal_error';
        return {
          isError: true,
          content: [{ type: 'text' as const, text: `${code}: ${message}` }],
        };
      }
    },
  );

  return server;
}
