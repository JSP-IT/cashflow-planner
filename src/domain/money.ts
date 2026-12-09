// Money arithmetic on whole minor units (cents). Floating-point numbers are never used for amounts.
//
// Rounding rule: a calculated amount (a scenario change of a payment, VAT added to an imported expense, a quotation
// total with more than two decimals) is rounded once, to whole cents, half away from zero (0.5 cent rounds up, −0.5
// cent down). Sums of whole cents are exact, so totals are never rounded again.
//
// Multiplications and divisions go through BigInt, so they are exact for any amount the limits allow. Sums stay plain
// numbers: the limits in types.ts keep every total far below Number.MAX_SAFE_INTEGER.

import { LIMITS, type CurrencyCode, type Language } from './types';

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

/** "12,5 %" or "12.5%"; with a sign when asked. */
export function formatPercent(basisPoints: number, language: Language, signed = false): string {
  const abs = Math.abs(basisPoints);
  let text = String(Math.floor(abs / 100));
  const fraction = abs % 100;
  if (fraction) text += (language === 'fi' ? ',' : '.') + String(fraction).padStart(2, '0').replace(/0$/, '');
  const sign = basisPoints < 0 ? MINUS : signed && basisPoints > 0 ? '+' : '';
  return language === 'fi' ? `${sign}${text}${NBSP}%` : `${sign}${text}%`;
}

/** The percentage as typed in an input field: "-12,5" or "-12.5". */
export function formatPercentInput(basisPoints: number, language: Language): string {
  return formatPercent(basisPoints, language).replace(NBSP, '').replace('%', '').replace(MINUS, '-');
}

const SYMBOLS: Record<CurrencyCode, string> = { EUR: '€', SEK: 'kr', NOK: 'kr', DKK: 'kr', USD: '$', GBP: '£' };

/** Formats an amount without a currency: "1 234,50" or "1,234.50"; negative amounts with a minus sign. */
export function formatAmount(cents: number, language: Language, decimals = true): string {
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const wholeNumber = decimals ? Math.floor(abs / 100) : Math.floor((abs + 50) / 100);
  const whole = String(wholeNumber);
  const group = language === 'fi' ? NBSP : ',';
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, group);
  const sign = negative && (decimals ? abs > 0 : wholeNumber > 0) ? MINUS : '';
  if (!decimals) return `${sign}${grouped}`;
  const fraction = String(abs % 100).padStart(2, '0');
  return `${sign}${grouped}${language === 'fi' ? ',' : '.'}${fraction}`;
}

/** Formats an amount with its currency: "1 234,50 €" in Finnish, "€1,234.50" in English, "kr" after the amount. */
export function formatMoney(cents: number, currency: CurrencyCode, language: Language, decimals = true): string {
  const amount = formatAmount(cents, language, decimals);
  const symbol = SYMBOLS[currency];
  if (language === 'fi' || symbol === 'kr') return `${amount}${NBSP}${symbol}`;
  if (amount.startsWith(MINUS)) return `${MINUS}${symbol}${amount.slice(1)}`;
  return `${symbol}${amount}`;
}

/** The amount as typed in an input field or written to CSV: "1234,50" or "-1234.50", no grouping. */
export function formatMoneyInput(cents: number, language: Language): string {
  return formatAmount(cents, language).replace(language === 'fi' ? new RegExp(NBSP, 'g') : /,/g, '').replace(MINUS, '-');
}

/** A short amount for chart axes: "12 000", "1,2 M" / "12,000", "1.2M". Rounded to whole units. */
export function formatAxisAmount(cents: number, language: Language): string {
  const units = Math.round(cents / 100);
  const abs = Math.abs(units);
  const sign = units < 0 ? MINUS : '';
  if (abs >= 1_000_000) {
    const millions = Math.round(abs / 100_000) / 10;
    const text = String(millions).replace('.', language === 'fi' ? ',' : '.');
    return language === 'fi' ? `${sign}${text}${NBSP}M` : `${sign}${text}M`;
  }
  return `${sign}${formatAmount(abs * 100, language, false)}`;
}
