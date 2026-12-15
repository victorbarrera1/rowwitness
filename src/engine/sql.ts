/** Helpers to write SQL text safely and to screen untrusted migration SQL. */

export type SqlValue = null | number | bigint | string | Uint8Array;

/** Quote an identifier for SQLite ("name" with doubled inner quotes). */
export function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

/** Render a value as an SQLite literal. */
export function sqlLiteral(value: SqlValue): string {
  if (value === null) return 'NULL';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new RangeError(`cannot write non finite number ${value}`);
    return String(value);
  }
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'string') return `'${value.replace(/'/g, "''")}'`;
  return `X'${Buffer.from(value).toString('hex').toUpperCase()}'`;
}

/**
 * Remove comments, string literals and quoted identifiers so keyword checks
 * only look at real SQL tokens. Replaced spans become a single space.
 */
export function stripSqlNoise(sql: string): string {
  let out = '';
  let i = 0;
  const n = sql.length;
  while (i < n) {
    const c = sql[i] as string;
    const next = sql[i + 1];
    if (c === '-' && next === '-') {
      const end = sql.indexOf('\n', i + 2);
      i = end === -1 ? n : end + 1;
      out += ' ';
      continue;
    }
    if (c === '/' && next === '*') {
      const end = sql.indexOf('*/', i + 2);
      i = end === -1 ? n : end + 2;
      out += ' ';
      continue;
    }
    if (c === "'" || c === '"' || c === '`' || c === '[') {
      const close = c === '[' ? ']' : c;
      let j = i + 1;
      while (j < n) {
        if (sql[j] === close) {
          // Doubled quote is an escaped quote inside the literal.
          if (close !== ']' && sql[j + 1] === close) {
            j += 2;
            continue;
          }
          break;
        }
        j += 1;
      }
      i = j + 1;
      out += ' ';
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

export interface GuardViolation {
  rule: 'attach' | 'detach' | 'vacuum_into' | 'load_extension';
  message: string;
}

/**
 * RowWitness only rehearses against throwaway in-memory databases.
 * Statements that could reach another database file are refused before
 * anything runs, so a migration cannot touch real data by accident.
 */
export function findForbiddenSql(sql: string): GuardViolation[] {
  const text = stripSqlNoise(sql).toLowerCase();
  const found: GuardViolation[] = [];
  if (/\battach\b/.test(text)) {
    found.push({ rule: 'attach', message: 'ATTACH could open a real database file' });
  }
  if (/\bdetach\b/.test(text)) {
    found.push({ rule: 'detach', message: 'DETACH is not allowed in a rehearsal' });
  }
  if (/\bvacuum\b[^;]*\binto\b/.test(text)) {
    found.push({ rule: 'vacuum_into', message: 'VACUUM INTO writes a database file outside the sandbox' });
  }
  if (/\bload_extension\b/.test(text)) {
    found.push({ rule: 'load_extension', message: 'load_extension() is disabled' });
  }
  return found;
}
