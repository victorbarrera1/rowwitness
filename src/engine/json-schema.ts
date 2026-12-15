import { z } from 'zod';
import { caseSchema } from './config.js';

/** JSON Schema (draft 2020-12) for case files, derived from the zod schema. */
export function caseJsonSchema(): Record<string, unknown> {
  const schema = z.toJSONSchema(caseSchema, { target: 'draft-2020-12' }) as Record<string, unknown>;
  return {
    ...schema,
    $id: 'https://github.com/victorbarrera1/rowwitness/schema/case.schema.json',
    title: 'RowWitness case',
    description: 'Initial schema, migration under test and the data it must preserve.',
  };
}
