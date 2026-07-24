import { describe, it, expect } from 'vitest';
import { resolveTypeName } from '../../src/db/types-map.js';

describe('resolveTypeName', () => {
  it('resolves common primitive OIDs to type names', () => {
    expect(resolveTypeName(16)).toBe('boolean');
    expect(resolveTypeName(23)).toBe('integer');
    expect(resolveTypeName(20)).toBe('bigint');
    expect(resolveTypeName(25)).toBe('text');
    expect(resolveTypeName(1043)).toBe('varchar');
  });

  it('resolves temporal type OIDs', () => {
    expect(resolveTypeName(1082)).toBe('date');
    expect(resolveTypeName(1114)).toBe('timestamp');
    expect(resolveTypeName(1184)).toBe('timestamptz');
    expect(resolveTypeName(1186)).toBe('interval');
  });

  it('resolves JSON, UUID, numeric, and floating point types', () => {
    expect(resolveTypeName(114)).toBe('json');
    expect(resolveTypeName(3802)).toBe('jsonb');
    expect(resolveTypeName(2950)).toBe('uuid');
    expect(resolveTypeName(1700)).toBe('numeric');
    expect(resolveTypeName(700)).toBe('real');
    expect(resolveTypeName(701)).toBe('double precision');
  });

  it('resolves array OIDs', () => {
    expect(resolveTypeName(1007)).toBe('integer[]');
    expect(resolveTypeName(1009)).toBe('text[]');
    expect(resolveTypeName(1016)).toBe('bigint[]');
    expect(resolveTypeName(2951)).toBe('uuid[]');
    expect(resolveTypeName(3807)).toBe('jsonb[]');
    expect(resolveTypeName(1185)).toBe('timestamptz[]');
  });

  it('falls back to oid:<N> for unknown OIDs', () => {
    expect(resolveTypeName(99999)).toBe('oid:99999');
    expect(resolveTypeName(0)).toBe('oid:0');
  });

  it('handles negative OIDs (defensive)', () => {
    expect(resolveTypeName(-1)).toBe('oid:-1');
  });
});
