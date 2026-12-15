import { DatabaseSync, constants } from 'node:sqlite';

/**
 * Open a throwaway in-memory database. SQLite may use temporary files and
 * extensions stay disabled. Foreign keys follow the case configuration
 * (on by default, matching the rehearsal contract).
 */
export function openScratchDb(foreignKeys: boolean): DatabaseSync {
  const db = new DatabaseSync(':memory:', {
    enableForeignKeyConstraints: foreignKeys,
    allowExtension: false,
  });
  // On newer runtimes enforce file boundaries at SQLite prepare time as well.
  const guarded = db as DatabaseSync & { setAuthorizer?: (fn: (action: number) => number) => void };
  const codes = constants as unknown as Record<string, number>;
  guarded.setAuthorizer?.((action) =>
    action === codes.SQLITE_ATTACH || action === codes.SQLITE_DETACH ? codes.SQLITE_DENY! : codes.SQLITE_OK!,
  );
  db.exec(`PRAGMA foreign_keys = ${foreignKeys ? 'ON' : 'OFF'};`);
  return db;
}

export type { DatabaseSync };
