import { DatabaseSync } from 'node:sqlite';

/**
 * Open a throwaway in-memory database. Nothing is ever written to disk and
 * extensions stay disabled. Foreign keys follow the case configuration
 * (on by default, matching the rehearsal contract).
 */
export function openScratchDb(foreignKeys: boolean): DatabaseSync {
  const db = new DatabaseSync(':memory:', {
    enableForeignKeyConstraints: foreignKeys,
    allowExtension: false,
  });
  db.exec(`PRAGMA foreign_keys = ${foreignKeys ? 'ON' : 'OFF'};`);
  return db;
}

export type { DatabaseSync };
