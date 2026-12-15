import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs, type ParseArgsOptionsConfig } from 'node:util';
import { ConfigError, loadDrizzleFolder, loadCaseFile, withMigrationFile, type CaseConfig } from '../engine/config.js';
import { buildPlan } from '../engine/rehearse.js';
import { rehearseCase } from '../engine/run.js';
import type { Report } from '../engine/report.js';
import { TOOL_VERSION } from '../version.js';
import { formatHuman, formatMarkdown, toJson } from './format.js';
import { loadSince } from './base.js';
import { ciRecipe } from './ci-recipe.js';

/** Documented exit codes. */
export const EXIT = {
  PASS: 0,
  FAIL: 1,
  INCONCLUSIVE: 2,
  USAGE: 3,
  INTERNAL: 4,
} as const;

export interface Io {
  stdout: (s: string) => void;
  stderr: (s: string) => void;
  cwd: string;
}

const MAIN_HELP = `rowwitness ${TOOL_VERSION}
Rehearse SQLite migrations on throwaway databases with seeded synthetic data.

Usage:
  rowwitness rehearse --config <case.json> [options]
  rowwitness drizzle --dir <folder> [--base REV | --pending N] [options]
  rowwitness demo             run a built-in regression and its fix
  rowwitness validate --config <case.json> [--format human|json]
  rowwitness ci-recipe [--config <case.json>]
  rowwitness help [command]
  rowwitness --version

Exit codes:
  0  pass (every declared row, link and field preserved) / valid config
  1  fail (data loss, moved link, changed field, lost object, SQL error, incompatible schema)
  2  inconclusive (unsupported or broken schema, rejected seed, incomplete coverage or ambiguous key)
  3  usage or configuration error
  4  internal error

Run "rowwitness help rehearse" for the rehearse options.
`;

const REHEARSE_HELP = `rowwitness rehearse --config <case.json> [options]

Builds a fresh in-memory SQLite database, applies the initial schema, inserts
synthetic rows generated from the seed, runs the migration and checks the
preservation rules. On failure it tries to reduce the example and can write reproduction SQL.

Options:
  -c, --config <file>       case file (JSON, see schema/case.schema.json)  [required]
  -s, --seed <n>            integer seed, overrides the case seed (default 42)
  -m, --migration <file>    run this migration instead of the one in the case
  -f, --format <fmt>        human (default), json or markdown
      --project-orm         load drizzle-orm 0.45.x from the trusted current project
      --runner <name>       sql, transaction or drizzle (case file only)
      --repro <file>        write reproduction SQL to a new file
      --max-attempts <n>    reduction budget (default 200)
      --no-reduce           report the failure without shrinking it
      --allow-root <dir>    extra folder case files may read from (repeatable)
  -h, --help                show this help

Examples:
  rowwitness rehearse --config examples/cascade.json --seed 42
  rowwitness rehearse -c examples/cascade.json -m examples/blog/add-email.fixed.sql
  rowwitness rehearse -c examples/reparent.json --format json
`;

const VALIDATE_HELP = `rowwitness validate --config <case.json> [--format human|json]

Checks the case file, the SQL guard and that the initial schema fits the
supported model, without running the migration.
`;

const CI_HELP = `rowwitness ci-recipe [--config <case.json>]

Prints a GitHub Actions workflow that rehearses a case on every pull request.
`;

const HELP: Record<string, string> = {
  rehearse: REHEARSE_HELP,
  drizzle: `rowwitness drizzle --dir <folder> [--base REV | --pending N] [options]
Reads a Drizzle SQLite meta/_journal.json. Tests the last N entries together
(default 1), building the baseline from earlier entries. Protects all tables.
Use --base REV to discover every new entry in an append-only journal.\nOptions: --seed, --format, --repro, --no-reduce, --max-attempts.\nUse --project-orm only in a trusted project to load its installed drizzle-orm 0.45.x.
Use a file-backed case for custom rows, values, renames and preservation rules.
`,
  demo: 'rowwitness demo  Verify that a table rebuild loses child rows and the fix passes.\n',
  validate: VALIDATE_HELP,
  'ci-recipe': CI_HELP,
};

class UsageError extends Error {}

export async function main(argv: string[], io: Io): Promise<number> {
  const [command, ...rest] = argv;
  let json = rest.includes('--format=json') || hasPair(rest, ['-f', '--format'], 'json');
  try {
    if (!command || command === '-h' || command === '--help') {
      io.stdout(MAIN_HELP);
      return command ? EXIT.PASS : EXIT.USAGE;
    }
    if (command === '-v' || command === '--version') {
      io.stdout(`${TOOL_VERSION}\n`);
      return EXIT.PASS;
    }
    if (command === 'help') {
      const topic = rest[0];
      io.stdout(topic ? (HELP[topic] ?? MAIN_HELP) : MAIN_HELP);
      return EXIT.PASS;
    }
    if (rest.includes('-h') || rest.includes('--help')) {
      io.stdout(HELP[command] ?? MAIN_HELP);
      return EXIT.PASS;
    }
    switch (command) {
      case 'demo': {
        if (rest.length) throw new UsageError('demo takes no arguments');
        const dir = path.resolve(import.meta.dirname, '../../../examples');
        const broken = rehearseCase(loadCaseFile(path.join(dir, 'drizzle.json')));
        const fixed = rehearseCase(loadCaseFile(path.join(dir, 'drizzle-fixed.json')));
        io.stdout(formatHuman(broken) + '\nControl (safe migration):\n' + formatHuman(fixed));
        const ok = broken.category === 'data_loss' && fixed.status === 'pass';
        if (ok) io.stdout('Demo passed. The regression was caught and the fixed migration preserved all rows.\n');
        return ok ? EXIT.PASS : EXIT.FAIL;
      }
      case 'drizzle':
        return runRehearse(rest, io, true);
      case 'rehearse':
        return runRehearse(rest, io);
      case 'validate':
        return runValidate(rest, io);
      case 'ci-recipe':
        return runCiRecipe(rest, io);
      default:
        throw new UsageError(`unknown command "${command}". Run "rowwitness --help".`);
    }
  } catch (err) {
    json = json && command !== undefined;
    if (err instanceof UsageError || err instanceof ConfigError) {
      const issues = err instanceof ConfigError ? err.issues : [];
      if (json) {
        io.stdout(
          `${toJson({
            schema: 'rowwitness.error/v1',
            error: { code: err instanceof ConfigError ? 'config_error' : 'usage_error', message: err.message, issues },
          })}\n`,
        );
      } else {
        io.stderr(`rowwitness: ${err.message}\n`);
      }
      return EXIT.USAGE;
    }
    const message = err instanceof Error ? (err.stack ?? err.message) : String(err);
    if (json) {
      io.stdout(
        `${toJson({ schema: 'rowwitness.error/v1', error: { code: 'internal_error', message: String(err) } })}\n`,
      );
    }
    io.stderr(`rowwitness: internal error: ${message}\n`);
    return EXIT.INTERNAL;
  }
}

function hasPair(args: string[], names: string[], value: string): boolean {
  return args.some((a, i) => names.includes(a) && args[i + 1] === value);
}

type Values = Record<string, string | boolean | Array<string | boolean> | undefined>;

function parse(args: string[], extra: ParseArgsOptionsConfig): { values: Values } {
  try {
    const parsed = parseArgs({
      args,
      allowPositionals: false,
      strict: true,
      options: {
        config: { type: 'string', short: 'c' },
        format: { type: 'string', short: 'f' },
        'allow-root': { type: 'string', multiple: true },
        ...extra,
      },
    });
    return { values: parsed.values as Values };
  } catch (err) {
    throw new UsageError((err as Error).message);
  }
}

function formatOf(value: unknown, allowed: string[]): string {
  const f = typeof value === 'string' ? value : 'human';
  if (!allowed.includes(f)) throw new UsageError(`--format must be one of ${allowed.join(', ')} (got "${f}")`);
  return f;
}

function intOption(value: unknown, name: string, min: number, max: number): number | undefined {
  if (value === undefined) return undefined;
  const s = String(value);
  if (!/^-?\d+$/.test(s)) throw new UsageError(`${name} must be an integer (got "${s}")`);
  const n = Number(s);
  if (n < min || n > max) throw new UsageError(`${name} must be between ${min} and ${max}`);
  return n;
}

function loadFrom(values: Record<string, unknown>, io: Io): { config: CaseConfig; roots: string[] } {
  const configArg = values['config'];
  if (typeof configArg !== 'string') throw new UsageError('--config <file> is required');
  const configPath = path.resolve(io.cwd, configArg);
  const extra = ((values['allow-root'] as string[] | undefined) ?? []).map((d) => path.resolve(io.cwd, d));
  const roots = [path.dirname(configPath), ...extra];
  return { config: loadCaseFile(configPath, { allowedRoots: roots }), roots };
}

function runRehearse(args: string[], io: Io, drizzle = false): number {
  const { values } = parse(args, {
    seed: { type: 'string', short: 's' },
    ...(drizzle
      ? { dir: { type: 'string' as const }, base: { type: 'string' as const }, pending: { type: 'string' as const } }
      : { migration: { type: 'string' as const, short: 'm' }, runner: { type: 'string' as const } }),
    'project-orm': { type: 'boolean' },
    repro: { type: 'string' },
    'max-attempts': { type: 'string' },
    'no-reduce': { type: 'boolean' },
  });
  const format = formatOf(values['format'], ['human', 'json', 'markdown']);
  const seed = intOption(values['seed'], '--seed', -2147483648, 4294967295);
  const maxAttempts = intOption(values['max-attempts'], '--max-attempts', 1, 10000);
  let config: CaseConfig;
  if (drizzle) {
    if (!values.dir || values.config || values['allow-root'])
      throw new UsageError('drizzle requires --dir and no --config/--allow-root');
    if (values.base && values.pending) throw new UsageError('pass only one of --base or --pending');
    const folder = path.resolve(io.cwd, String(values.dir));
    config = values.base
      ? loadSince(folder, String(values.base))
      : loadDrizzleFolder(folder, intOption(values.pending, '--pending', 1, 999));
  } else {
    const loaded = loadFrom(values, io);
    config = loaded.config;
    if (values.runner !== undefined) {
      if (config.journal) throw new UsageError('cannot override the runner for a journal');
      if (values.runner !== 'sql' && values.runner !== 'transaction' && values.runner !== 'drizzle') {
        throw new UsageError('--runner must be sql, transaction or drizzle');
      }
      config.runner = values.runner;
    }
    if (typeof values.migration === 'string') {
      config = withMigrationFile(config, path.resolve(io.cwd, values.migration), loaded.roots);
    }
  }
  if (values['project-orm']) {
    if (config.runner !== 'drizzle') throw new UsageError('--project-orm requires Drizzle');
    config.projectOrm = path.resolve(io.cwd, 'package.json');
  }
  const report = rehearseCase(config, {
    ...(seed !== undefined ? { seed } : {}),
    ...(maxAttempts !== undefined ? { maxAttempts } : {}),
    ...(values['no-reduce'] ? { reduce: false } : {}),
  });

  let reproPath: string | undefined;
  if (typeof values['repro'] === 'string' && report.repro) {
    reproPath = values['repro'] as string;
    try {
      writeFileSync(path.resolve(io.cwd, reproPath), report.repro.sql, { flag: 'wx' });
    } catch {
      throw new UsageError('cannot write --repro. Choose a new file in an existing writable directory');
    }
  }
  if (format === 'json') io.stdout(`${toJson(report)}\n`);
  else if (format === 'markdown') io.stdout(formatMarkdown(report));
  else io.stdout(formatHuman(report, reproPath));
  return exitFor(report);
}

export function exitFor(report: Report): number {
  if (report.status === 'pass') return EXIT.PASS;
  if (report.status === 'fail') return EXIT.FAIL;
  return EXIT.INCONCLUSIVE;
}

function runValidate(args: string[], io: Io): number {
  const { values } = parse(args, {});
  const format = formatOf(values['format'], ['human', 'json']);
  const { config } = loadFrom(values, io);
  const planned = buildPlan(config);
  const result = planned.ok
    ? {
        schema: 'rowwitness.validate/v1',
        valid: true,
        case: config.name,
        tables: planned.plan.order.map((t) => ({ table: t, rows: planned.plan.rows[t] ?? 0 })),
        preserve: planned.plan.rules.map((r) => ({
          table: r.table,
          afterTable: r.afterTable,
          key: r.key,
          links: r.links.map((l) => l.column),
          fields: r.fields.map((f) => f.column),
        })),
      }
    : {
        schema: 'rowwitness.validate/v1',
        valid: false,
        case: config.name,
        category: planned.category,
        message: planned.message,
        problems: planned.problems,
      };
  if (format === 'json') {
    io.stdout(`${toJson(result)}\n`);
  } else if (planned.ok) {
    io.stdout(
      `valid: case ${config.name}\n` +
        planned.plan.rules
          .map(
            (r) =>
              `  ${r.table}${r.afterTable !== r.table ? ` -> ${r.afterTable}` : ''}: key ${r.key}, ` +
              `links [${r.links.map((l) => l.column).join(', ')}], fields [${r.fields.map((f) => f.column).join(', ')}]`,
          )
          .join('\n') +
        '\n',
    );
  } else {
    io.stdout(`not supported: ${planned.message}\n${planned.problems.map((p) => `  - ${p}\n`).join('')}`);
  }
  return planned.ok ? EXIT.PASS : EXIT.INCONCLUSIVE;
}

function runCiRecipe(args: string[], io: Io): number {
  const { values } = parse(args, {});
  const configArg = typeof values['config'] === 'string' ? values['config'] : 'migrations/rowwitness.json';
  io.stdout(ciRecipe(configArg));
  return EXIT.PASS;
}
