import { describe, expect, it } from 'vitest';
import {
  MINUS,
  NBSP,
  applyChange,
  formatAmount,
  formatAxisAmount,
  formatMoney,
  formatMoneyInput,
  formatPercent,
  formatPercentInput,
  mulDivRound,
  parseDecimal,
  parseMoney,
  parsePercent,
  parseSignedMoney,
} from '../src/domain/money';

describe('rounding', () => {
  it('rounds half away from zero', () => {
    expect(mulDivRound(5, 1, 10)).toBe(1); // 0.5 -> 1
    expect(mulDivRound(-5, 1, 10)).toBe(-1); // -0.5 -> -1
    expect(mulDivRound(4, 1, 10)).toBe(0);
    expect(mulDivRound(-4, 1, 10)).toBe(0);
    expect(mulDivRound(15, 1, 10)).toBe(2);
    expect(mulDivRound(25, 1, 10)).toBe(3);
  });

  it('applies a percentage change once per amount', () => {
    expect(applyChange(10_000, 1250)).toBe(11_250);
    expect(applyChange(10_000, -2000)).toBe(8000);
    // 333 cents - 10 % = 299.7 -> 300
    expect(applyChange(333, -1000)).toBe(300);
    // 5 cents + 10 % = 5.5 -> 6
    expect(applyChange(5, 1000)).toBe(6);
    expect(applyChange(12_345, 0)).toBe(12_345);
    expect(applyChange(12_345, -10_000)).toBe(0);
  });

  it('is exact for the largest amounts', () => {
    expect(mulDivRound(10_000_000_000, 1_255_000, 1_000_000)).toBe(12_550_000_000);
    expect(mulDivRound(9_999_999_999, 20_000, 10_000)).toBe(19_999_999_998);
  });

  it('refuses unsafe input', () => {
    expect(() => mulDivRound(1.5, 1, 1)).toThrow(RangeError);
    expect(() => mulDivRound(1, 1, 0)).toThrow(RangeError);
  });
});

describe('parsing', () => {
  it('reads amounts in Finnish and English formats', () => {
    expect(parseMoney('12')).toBe(1200);
    expect(parseMoney('12,5')).toBe(1250);
    expect(parseMoney('1 234,50')).toBe(123_450);
    expect(parseMoney(`1${NBSP}234,50 €`)).toBe(123_450);
    expect(parseMoney('1,234.50')).toBe(123_450);
    expect(parseMoney('1.234,50')).toBe(123_450);
    expect(parseMoney('€ 99.99')).toBe(9999);
    expect(parseMoney('0')).toBe(0);
  });

  it('refuses ambiguous, negative and too large amounts', () => {
    expect(parseMoney('1,234')).toBeNull();
    expect(parseMoney('12.345')).toBeNull();
    expect(parseMoney('-5')).toBeNull();
    expect(parseMoney('abc')).toBeNull();
    expect(parseMoney('')).toBeNull();
    expect(parseMoney('100000000.01')).toBeNull();
    expect(parseMoney('100000000')).toBe(10_000_000_000);
  });

  it('reads signed amounts', () => {
    expect(parseSignedMoney('-1 200,00')).toBe(-120_000);
    expect(parseSignedMoney(`${MINUS}5`)).toBe(-500);
    expect(parseSignedMoney('+7,5')).toBe(750);
    expect(parseSignedMoney('-0')).toBe(0);
  });

  it('reads percentages within the scenario limits', () => {
    expect(parsePercent('12,5')).toBe(1250);
    expect(parsePercent('-20 %')).toBe(-2000);
    expect(parsePercent('100')).toBe(10_000);
    expect(parsePercent('-100')).toBe(-10_000);
    expect(parsePercent('101')).toBeNull();
    expect(parsePercent('1,234')).toBeNull();
  });

  it('reads decimals with a given precision', () => {
    expect(parseDecimal('25.5', 4)).toBe(255_000);
    expect(parseDecimal('25,1234', 4)).toBe(251_234);
    expect(parseDecimal('25,12345', 4)).toBeNull();
    expect(parseDecimal('7', 0)).toBe(7);
    expect(parseDecimal('7.5', 0)).toBeNull();
  });
});

describe('formatting', () => {
  // The expected texts are what the locale data of Node.js 24 gives (CLDR). Finnish groups with a no-break space and
  // writes a minus sign (U+2212); English writes a hyphen-minus.
  it('formats amounts in both languages with the locale data', () => {
    expect(formatAmount(123_450, 'fi')).toBe(`1${NBSP}234,50`);
    expect(formatAmount(123_450, 'en')).toBe('1,234.50');
    expect(formatAmount(-5, 'en')).toBe('-0.05');
    expect(formatAmount(-5, 'fi')).toBe(`${MINUS}0,05`);
    expect(formatAmount(123_456, 'en', false)).toBe('1,235');
    expect(formatAmount(-123_450, 'en', false)).toBe('-1,235');
    expect(formatAmount(-40, 'en', false)).toBe('0');
    expect(formatMoney(-123_450, 'EUR', 'en')).toBe('-€1,234.50');
    expect(formatMoney(123_450, 'EUR', 'fi')).toBe(`1${NBSP}234,50${NBSP}€`);
    expect(formatMoney(-123_450, 'EUR', 'fi')).toBe(`${MINUS}1${NBSP}234,50${NBSP}€`);
    expect(formatMoney(100, 'SEK', 'en')).toBe(`kr${NBSP}1.00`);
    expect(formatMoney(100, 'USD', 'en')).toBe('$1.00');
    expect(formatMoney(250_000, 'GBP', 'en', false)).toBe('£2,500');
  });

  it('formats every amount exactly, as the input format with grouping and the locale minus', () => {
    const values = [1, 5, 10, 99, 100, 105, 123_450, 999_999, 100_000_001, 2_147_483_647, 9_999_999_999, 10_000_000_000];
    for (const cents of [0, ...values, ...values.map((v) => -v)]) {
      for (const language of ['fi', 'en'] as const) {
        const shown = formatAmount(cents, language);
        const plain = (language === 'fi' ? shown.replace(/\s/g, '').replace(',', '.') : shown.replace(/,/g, '')).replace(MINUS, '-');
        expect(plain).toBe(formatMoneyInput(cents, language).replace(',', '.'));
        expect(parseSignedMoney(shown)).toBe(cents);
      }
    }
  });

  it('formats input values that parse back unchanged', () => {
    for (const cents of [0, 5, 123_450, 10_000_000_000]) {
      for (const language of ['fi', 'en'] as const) {
        expect(parseMoney(formatMoneyInput(cents, language))).toBe(cents);
      }
    }
    expect(parseSignedMoney(formatMoneyInput(-123_450, 'fi'))).toBe(-123_450);
  });

  it('formats percentages and axis amounts', () => {
    expect(formatPercent(1250, 'fi')).toBe(`12,5${NBSP}%`);
    expect(formatPercent(-2000, 'en')).toBe('-20%');
    expect(formatPercent(-2000, 'fi', true)).toBe(`${MINUS}20${NBSP}%`);
    expect(formatPercent(500, 'en', true)).toBe('+5%');
    expect(formatPercent(1205, 'en')).toBe('12.05%');
    expect(formatPercentInput(-1250, 'fi')).toBe('-12,5');
    expect(parsePercent(formatPercentInput(-1250, 'fi'))).toBe(-1250);
    expect(formatAxisAmount(1_200_000, 'en')).toBe('12,000');
    expect(formatAxisAmount(-1_200_000, 'en')).toBe('-12,000');
    expect(formatAxisAmount(-250_000_000, 'fi')).toBe(`${MINUS}2,5${NBSP}M`);
    expect(formatAxisAmount(300_000_000, 'en')).toBe('3M');
  });
});
