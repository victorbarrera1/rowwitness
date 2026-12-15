import { execFileSync } from 'node:child_process';
import path from 'node:path';
import type { CaseConfig } from '../engine/config.js';
import { ConfigError, loadDrizzleFolder } from '../engine/config.js';

/** Find the append-only batch added after a Git revision. Never check it out. */
export function loadSince(folder: string, base: string): CaseConfig {
  if (!/^[a-zA-Z0-9_][a-zA-Z0-9_./~^-]*$/.test(base)) throw new ConfigError('invalid --base Git revision');
  const current = loadDrizzleFolder(folder);
  const journal = current.journal!;
  const files = [...journal.baseline, ...journal.pending];
  const git = (...args: string[]) => {
    try {
      return execFileSync('git', ['-C', folder, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    } catch {
      throw new ConfigError(
        'cannot read baseline at ' + base + '. Fetch the base commit and its migration files first',
      );
    }
  };
  const prefix = git('rev-parse', '--show-prefix').trimEnd();
  if (path.isAbsolute(prefix)) throw new ConfigError('invalid Git prefix');
  const read = (name: string) => git('show', base + ':' + prefix + name).replace(/\r\n/g, '\n');
  let previous: { entries?: { tag: string; when: number }[] };
  const contents = read('meta/_journal.json');
  try {
    previous = JSON.parse(contents);
  } catch {
    throw new ConfigError('invalid journal at ' + base);
  }
  const entries = previous?.entries;
  if (!Array.isArray(entries) || !entries.length) throw new ConfigError('base journal has no migrations');
  for (const [i, old] of entries.entries()) {
    const now = files[i];
    if (
      !now ||
      old?.tag !== now.tag ||
      old.when !== now.when ||
      read(now.tag + '.sql') !== now.sql.replace(/\r\n/g, '\n')
    ) {
      throw new ConfigError('migration history was edited or reordered. Expected an append-only journal');
    }
  }
  const pending = files.length - entries.length;
  if (pending < 1) throw new ConfigError('no pending migrations since ' + base);
  return loadDrizzleFolder(folder, pending);
}
