import type { DatabaseSync } from 'node:sqlite';
import type { ResolvedRule } from './rehearse.js';
import type { Finding, RelationCoverage } from './types.js';
import { quoteIdent as ident } from './sql.js';

/** Measure the inserted database, including any changes made by seed triggers. */
export function measureCoverage(db: DatabaseSync, rules: ResolvedRule[]): RelationCoverage[] {
  return rules.flatMap((rule) =>
    rule.links.map((link) => {
      const q = db
        .prepare(
          `SELECT
      (SELECT COUNT(*) FROM ${ident(link.parentTable)}) AS parentRows,
      (SELECT COUNT(*) FROM ${ident(rule.table)}) AS childRows,
      (SELECT COUNT(*) FROM ${ident(link.parentTable)} AS p
        WHERE EXISTS (SELECT 1 FROM ${ident(rule.table)} AS c
        WHERE p.${ident(link.parentKey)} = c.${ident(link.column)})) AS coveredParents`,
        )
        .get() as Record<string, number>;
      const { parentRows = 0, childRows = 0, coveredParents = 0 } = q;
      return {
        table: rule.table,
        column: link.column,
        parentTable: link.parentTable,
        parentRows,
        childRows,
        coveredParents,
        complete: parentRows > 0 && coveredParents === parentRows,
      };
    }),
  );
}

interface Item {
  type: 'index' | 'trigger';
  name: string;
  tbl_name: string;
}
function inventory(db: DatabaseSync): Item[] {
  return db
    .prepare(
      "SELECT type, name, tbl_name FROM sqlite_schema WHERE type IN ('index','trigger') AND sql IS NOT NULL ORDER BY type, name",
    )
    .all() as unknown as Item[];
}

export function watchObjects(db: DatabaseSync, rules: ResolvedRule[]) {
  const before = inventory(db);
  return () => {
    const after = inventory(db);
    const out: Finding[] = [];
    for (const rule of rules) {
      for (const item of before) {
        if (item.tbl_name !== rule.table || rule.allowDrop.includes(item.name)) continue;
        if (!after.some((x) => x.type === item.type && x.name === item.name && x.tbl_name === rule.afterTable)) {
          out.push({
            kind: 'object_lost',
            table: rule.table,
            afterTable: rule.afterTable,
            objectType: item.type,
            name: item.name,
          });
        }
      }
    }
    return out;
  };
}
