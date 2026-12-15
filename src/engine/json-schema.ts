import { z } from 'zod';
import { caseSchema } from './config.js';

/** JSON Schema (draft 2020-12) for case files, derived from the zod schema. */
export function caseJsonSchema(): Record<string, unknown> {
  const schema = z.toJSONSchema(caseSchema, { target: 'draft-2020-12' }) as Record<string, unknown>;
  return {
    ...schema,
    oneOf: [
      { required: ['schema', 'migration'], not: { required: ['drizzle'] } },
      { required: ['drizzle'], not: { anyOf: ['schema', 'migration', 'runner'].map((k) => ({ required: [k] })) } },
    ],
    $id: 'https://raw.githubusercontent.com/victorbarrera1/rowwitness/main/schema/case.schema.json',
    title: 'RowWitness case',
    description: 'Initial schema, migration under test and the data it must preserve.',
  };
}
