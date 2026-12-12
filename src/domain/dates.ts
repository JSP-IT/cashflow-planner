// Calendar dates as ISO strings (YYYY-MM-DD). A date is a day in the calendar, not a moment in time: there are no
// time zones and no daylight-saving jumps. Arithmetic goes through day numbers (days since 1970-01-01).

import { LIMITS } from './types.ts';

const DAY_MS = 86_400_000;

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** A date within the supported range (2000–2099). */
export function isPlanDate(value: string): boolean {
  return isIsoDate(value) && value >= LIMITS.minDate && value <= LIMITS.maxDate;
}

export function toDay(iso: string): number {
  return Math.round(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / DAY_MS);
}

export function fromDay(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  return days === 0 ? iso : fromDay(toDay(iso) + days);
}

export function daysBetween(from: string, to: string): number {
  return toDay(to) - toDay(from);
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** Days in a month, month 1–12. */
export function daysInMonth(year: number, month: number): number {
  return [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]!;
}

export function ymd(iso: string): { year: number; month: number; day: number } {
  return { year: Number(iso.slice(0, 4)), month: Number(iso.slice(5, 7)), day: Number(iso.slice(8, 10)) };
}

export function isoOf(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * The date `months` months later on the given day of the month, or on the last day of the month when it is shorter.
 * The day comes from the original date, not from the previous result, so a payment on the 31st is paid on 31 January,
 * 28 (or 29) February and 31 March, and never drifts to the 28th.
 */
export function addMonths(iso: string, months: number, anchorDay = ymd(iso).day): string {
  const { year, month } = ymd(iso);
  const index = year * 12 + (month - 1) + months;
  const y = Math.floor(index / 12);
  const m = (index % 12) + 1;
  return isoOf(y, m, Math.min(anchorDay, daysInMonth(y, m)));
}

/** Whole months from the month of `from` to the month of `to` (days ignored). */
export function monthsBetween(from: string, to: string): number {
  const a = ymd(from);
  const b = ymd(to);
  return (b.year - a.year) * 12 + (b.month - a.month);
}

/** ISO weekday: 1 = Monday … 7 = Sunday. */
export function isoWeekday(iso: string): number {
  return ((((toDay(iso) + 3) % 7) + 7) % 7) + 1;
}

export function startOfMonth(iso: string): string {
  return `${iso.slice(0, 8)}01`;
}

export function endOfMonth(iso: string): string {
  const { year, month } = ymd(iso);
  return isoOf(year, month, daysInMonth(year, month));
}

/** The Monday of the ISO week of the date. */
export function startOfWeek(iso: string): string {
  return addDays(iso, 1 - isoWeekday(iso));
}

export function endOfWeek(iso: string): string {
  return addDays(iso, 7 - isoWeekday(iso));
}

/** The ISO 8601 week: weeks start on Monday, and week 1 is the week with the year's first Thursday. */
export function isoWeek(iso: string): { year: number; week: number } {
  const thursday = addDays(iso, 4 - isoWeekday(iso));
  const year = ymd(thursday).year;
  const week = Math.floor(daysBetween(isoOf(year, 1, 1), thursday) / 7) + 1;
  return { year, week };
}

/** The local calendar date of a moment, in the browser's time zone. */
export function localIsoDate(date = new Date()): string {
  return isoOf(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

/**
 * Reads a date typed by a person or found in a file: ISO "2026-12-31" or the Finnish "31.12.2026". A two-digit year
 * ("31.12.26") is refused, because the century would be a guess, and so are slashes: "01/02/2026" means different
 * days in different countries. Returns the ISO date or null.
 */
export function parseDate(input: string): string | null {
  const s = input.trim();
  if (isPlanDate(s)) return s;
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s);
  if (!m) return null;
  const iso = isoOf(Number(m[3]), Number(m[2]), Number(m[1]));
  return isPlanDate(iso) ? iso : null;
}

export function minDate(a: string, b: string): string {
  return a < b ? a : b;
}

export function maxDate(a: string, b: string): string {
  return a > b ? a : b;
}
