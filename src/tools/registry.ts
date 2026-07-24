import { zodToJsonSchema } from 'zod-to-json-schema';
import type { ZodType } from 'zod';

export type { ToolDef } from '../types.js';
export { defineTool } from '../types.js';

export function inputSchemaFromZod<T>(schema: ZodType<T>): Record<string, unknown> {
  return zodToJsonSchema(schema, {
    target: 'jsonSchema7',
    $refStrategy: 'none',
  }) as Record<string, unknown>;
}
