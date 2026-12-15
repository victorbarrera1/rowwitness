/**
 * Regenerate schema/case.schema.json from the zod definition so editors can
 * validate case files. Run with: npm run build && node dist/scripts/write-schema.js
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { caseJsonSchema } from '../src/engine/json-schema.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
mkdirSync(path.join(root, 'schema'), { recursive: true });
const out = path.join(root, 'schema', 'case.schema.json');
writeFileSync(out, `${JSON.stringify(caseJsonSchema(), null, 2)}\n`);
process.stderr.write(`wrote ${path.relative(root, out)}\n`);
