import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { inputSchemaFromZod } from '../../src/tools/registry.js';

describe('inputSchemaFromZod', () => {
  it('converts a simple object schema with required fields', () => {
    const schema = inputSchemaFromZod(z.object({ x: z.string() }));
    expect(schema).toMatchObject({
      type: 'object',
      properties: { x: { type: 'string' } },
      required: ['x'],
    });
  });

  it('preserves defaults from Zod', () => {
    const schema = inputSchemaFromZod(
      z.object({ schema: z.string().optional().default('public') }),
    );
    const props = schema.properties as Record<string, { type: string; default?: string }>;
    expect(props.schema?.type).toBe('string');
    expect(props.schema?.default).toBe('public');
  });

  it('marks optional fields as not required', () => {
    const schema = inputSchemaFromZod(
      z.object({
        required_field: z.string(),
        optional_field: z.string().optional(),
      }),
    );
    expect(schema.required).toEqual(['required_field']);
  });

  it('handles boolean and number types', () => {
    const schema = inputSchemaFromZod(
      z.object({
        flag: z.boolean(),
        count: z.number().int(),
      }),
    );
    const props = schema.properties as Record<string, { type: string }>;
    expect(props.flag?.type).toBe('boolean');
    expect(props.count?.type).toBe('integer');
  });
});
