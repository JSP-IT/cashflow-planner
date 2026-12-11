import { describe, expect, it } from 'vitest';
import { en } from '../src/i18n/en';
import { fi } from '../src/i18n/fi';

// The type checker already refuses a Finnish text without an English key and the other way round. This test checks
// the same at run time, and what types cannot: the placeholders of each text and that no text is empty.

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('translations', () => {
  it('have the same keys in Finnish and English', () => {
    expect(Object.keys(fi).sort()).toEqual(Object.keys(en).sort());
  });

  it('have the same placeholders in both languages', () => {
    const english: Record<string, string> = en;
    const differing = Object.entries(fi)
      .filter(([key, text]) => JSON.stringify(placeholders(text)) !== JSON.stringify(placeholders(english[key] ?? '')))
      .map(([key]) => key);
    expect(differing).toEqual([]);
  });

  it('have no empty texts', () => {
    const empty = [...Object.entries(en), ...Object.entries(fi)].filter(([, text]) => text.trim() === '').map(([key]) => key);
    expect(empty).toEqual([]);
  });
});
