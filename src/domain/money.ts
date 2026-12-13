// Money arithmetic on whole minor units (cents). Floating-point numbers are never used for amounts.
//
// Rounding rule: a calculated amount (a scenario change of a payment, VAT added to an imported expense, a quotation
// total with more than two decimals) is rounded once, to whole cents, half away from zero (0.5 cent rounds up, −0.5
// cent down). Sums of whole cents are exact, so totals are never rounded again.
//
// Multiplications and divisions go through BigInt, so they are exact for any amount the limits allow. Sums stay plain
// numbers: the limits in types.ts keep every total far below Number.MAX_SAFE_INTEGER.

import { LIMITS, type CurrencyCode, type Language } from './types.ts';

export const NBSP = String.fromCharCode(0xa0);
export const MINUS = String.fromCharCode(0x2212);

/** a × b ÷ c rounded half away from zero, for integers with c > 0. Exact for any safe integers. */
export function mulDivRound(a: number, b: number, c: number): number {
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || !Number.isSafeInteger(c) || c <= 0) {
    throw new RangeError('mulDivRound needs safe integers and c > 0');
  }
  const p = BigInt(a) * BigInt(b);
  const d = BigInt(c);
  const abs = p < 0n ? -p : p;
  const q = (2n * abs + d) / (2n * d);
  const result = Number(p < 0n ? -q : q);
  if (!Number.isSafeInteger(result)) throw new RangeError('mulDivRound result is not a safe integer');
  return result;
}

/** An amount changed by a percentage in basis points: 10 000 cents with +1250 (12.5 %) is 11 250. */
export function applyChange(amount: number, basisPoints: number): number {
  if (basisPoints === 0) return amount;
  return mulDivRound(amount, 10_000 + basisPoints, 10_000);
}

/**
 * Reads a decimal number such as "12,5", "-1 234,50", "1,234.50" or "25.5 %" into an integer scaled by 10^decimals
 * ("12,5" with 2 decimals is 1250). When both "," and "." occur, the last one is the decimal separator. A number with
 * more decimals than allowed is refused instead of rounded, so an ambiguous "1,234" with two decimals is never guessed.
 * Returns null when the text is not such a number.
 */
export function parseDecimal(input: string, decimals: number, allowNegative = false): number | null {
  let s = input.normalize('NFKC').replace(/[\s']/g, '').replace(MINUS, '-');
  s = s.replace(/^(€|\$|£|kr|EUR|SEK|NOK|DKK|USD|GBP)/i, '').replace(/(€|\$|£|kr|EUR|SEK|NOK|DKK|USD|GBP|%)$/i, '');
  let negative = false;
  if (s.startsWith('-')) {
    negative = true;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }
  if (s === '' || (negative && !allowNegative)) return null;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    const decimal = lastComma > lastDot ? ',' : '.';
    const group = decimal === ',' ? '.' : ',';
    s = s.split(group).join('');
    if (decimal === ',') s = s.replace(',', '.');
  } else if (lastComma >= 0) {
    s = s.replace(',', '.');
  }
  const m = (decimals > 0 ? new RegExp(`^(\\d+)(?:\\.(\\d{1,${decimals}}))?$`) : /^(\d+)()$/).exec(s);
  if (!m) return null;
  const whole = m[1]!.replace(/^0+(?=\d)/, '');
  if (whole.length > 13) return null;
  const value = Number(whole) * 10 ** decimals + Number((m[2] ?? '').padEnd(decimals, '0') || '0');
  if (!Number.isSafeInteger(value)) return null;
  return negative && value !== 0 ? -value : value;
}

/** Parses a positive amount typed by a person or read from a file to cents, or null. */
export function parseMoney(input: string): number | null {
  const cents = parseDecimal(input, 2);
  return cents !== null && cents <= LIMITS.maxAmount ? cents : null;
}

/** Parses an amount that may be negative (an opening balance, a signed bank-statement amount) to cents, or null. */
export function parseSignedMoney(input: string): number | null {
  const cents = parseDecimal(input, 2, true);
  return cents !== null && Math.abs(cents) <= LIMITS.maxBalance ? cents : null;
}

/** Parses a percentage change such as "-12,5" or "+20 %" to basis points within the scenario limits, or null. */
export function parsePercent(input: string): number | null {
  const bp = parseDecimal(input, 2, true);
  return bp !== null && bp >= LIMITS.minChange && bp <= LIMITS.maxChange ? bp : null;
}

// Amounts and percentages for people are formatted with the platform's locale data (Intl.NumberFormat, CLDR), as the
// JSP-IT interoperability standard asks: "1 234,50 €" in Finnish, "€1,234.50" in English. Grouping, the minus sign and
// the place of the currency come from the locale, so they can differ slightly between browser versions. Values reach
// Intl as exact decimal strings ("123450e-2"), never as binary fractions. Values typed into fields and written to CSV
// files are not locale formatted: they have no grouping and a plain "-" (formatMoneyInput, formatPercentInput).

/** The locale of each language of the app. */
export const LOCALES: Record<Language, string> = { fi: 'fi-FI', en: 'en-GB' };

const formatters = new Map<string, Intl.NumberFormat>();

function numberFormat(language: Language, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `${language} ${JSON.stringify(options)}`;
  let format = formatters.get(key);
  if (!format) {
    format = new Intl.NumberFormat(LOCALES[language], options);
    formatters.set(key, format);
  }
  return format;
}

/** An integer divided by 10^exponent as an exact decimal for Intl.NumberFormat: 123450 with 2 is 1234.50. */
function exact(value: number, exponent: number): Intl.StringNumericLiteral {
  return `${value}e-${exponent}` as Intl.StringNumericLiteral;
}

/** "12,5 %" or "12.5%"; with a sign when asked. */
export function formatPercent(basisPoints: number, language: Language, signed = false): string {
  return numberFormat(language, { style: 'percent', maximumFractionDigits: 2, signDisplay: signed ? 'exceptZero' : 'negative' }).format(
    exact(basisPoints, 4),
  );
}

/** A rate in millionths with up to four decimals of a percent, such as a VAT rate: 255000 is "25,5 %" or "25.5%". */
export function formatRate(millionths: number, language: Language): string {
  return numberFormat(language, { style: 'percent', maximumFractionDigits: 4 }).format(exact(millionths, 6));
}

/** The percentage as typed in an input field: "-12,5" or "-12.5". */
export function formatPercentInput(basisPoints: number, language: Language): string {
  const abs = Math.abs(basisPoints);
  let text = String(Math.floor(abs / 100));
  const fraction = abs % 100;
  if (fraction) text += (language === 'fi' ? ',' : '.') + String(fraction).padStart(2, '0').replace(/0$/, '');
  return basisPoints < 0 ? `-${text}` : text;
}

/** Formats an amount without a currency: "1 234,50" or "1,234.50"; without decimals rounded half away from zero. */
export function formatAmount(cents: number, language: Language, decimals = true): string {
  const digits = decimals ? 2 : 0;
  return numberFormat(language, { minimumFractionDigits: digits, maximumFractionDigits: digits, signDisplay: 'negative' }).format(
    exact(cents, 2),
  );
}

/** Formats an amount with its currency: "1 234,50 €" in Finnish, "€1,234.50" in English. */
export function formatMoney(cents: number, currency: CurrencyCode, language: Language, decimals = true): string {
  const digits = decimals ? 2 : 0;
  return numberFormat(language, {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    signDisplay: 'negative',
  }).format(exact(cents, 2));
}

/** The amount as typed in an input field or written to CSV: "1234,50" or "-1234.50", no grouping. */
export function formatMoneyInput(cents: number, language: Language): string {
  const abs = Math.abs(cents);
  const text = `${Math.floor(abs / 100)}${language === 'fi' ? ',' : '.'}${String(abs % 100).padStart(2, '0')}`;
  return cents < 0 ? `-${text}` : text;
}

/** A short amount for chart axes: "12 000", "1,2 M" / "12,000", "1.2M". Rounded to whole units. */
export function formatAxisAmount(cents: number, language: Language): string {
  const units = Math.round(cents / 100);
  if (Math.abs(units) >= 1_000_000) {
    const tenths = Math.sign(units) * Math.round(Math.abs(units) / 100_000);
    const text = numberFormat(language, { maximumFractionDigits: 1, signDisplay: 'negative' }).format(exact(tenths, 1));
    return language === 'fi' ? `${text}${NBSP}M` : `${text}M`;
  }
  return formatAmount(units * 100, language, false);
}
