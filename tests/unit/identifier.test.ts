import { describe, it, expect } from 'vitest';
import { escapeIdent, escapeQualifiedRef } from '../../src/db/identifier.js';

describe('escapeIdent', () => {
  it('envolve identificador simples em aspas duplas', () => {
    expect(escapeIdent('users')).toBe('"users"');
  });

  it('escapa aspas duplas internas duplicando-as', () => {
    expect(escapeIdent('user"s')).toBe('"user""s"');
  });

  it('lanca erro para string vazia', () => {
    expect(() => escapeIdent('')).toThrow('Invalid identifier');
  });

  it('lanca erro para string com NUL byte', () => {
    expect(() => escapeIdent('foo\0bar')).toThrow('Invalid identifier');
  });

  it('rejeita \\0 sozinho', () => {
    expect(() => escapeIdent('\0')).toThrow(/Invalid identifier/);
  });

  it('rejeita \\0 no inicio da string', () => {
    expect(() => escapeIdent('\0abc')).toThrow(/Invalid identifier/);
  });

  it('rejeita \\0 no fim da string', () => {
    expect(() => escapeIdent('abc\0')).toThrow(/Invalid identifier/);
  });

  it('preserva case do identificador', () => {
    expect(escapeIdent('USER_TABLE')).toBe('"USER_TABLE"');
  });

  it('escapa multiplas aspas duplas em sequencia', () => {
    expect(escapeIdent('a""b')).toBe('"a""""b"');
  });

  it('escapa identificador com espaco (valido em Postgres com aspas)', () => {
    expect(escapeIdent('my table')).toBe('"my table"');
  });
});

describe('escapeQualifiedRef', () => {
  it('combina schema e table com ponto separador', () => {
    expect(escapeQualifiedRef('public', 'users')).toBe('"public"."users"');
  });

  it('escapa schema e table independentemente', () => {
    expect(escapeQualifiedRef('my"schema', 'my"table')).toBe('"my""schema"."my""table"');
  });

  it('lanca erro se schema for vazio', () => {
    expect(() => escapeQualifiedRef('', 'users')).toThrow('Invalid identifier');
  });

  it('lanca erro se table for vazio', () => {
    expect(() => escapeQualifiedRef('public', '')).toThrow('Invalid identifier');
  });
});
