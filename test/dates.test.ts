import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  daysInMonth,
  endOfMonth,
  endOfWeek,
  isIsoDate,
  isoWeek,
  isoWeekday,
  localIsoDate,
  parseDate,
  startOfWeek,
} from '../src/domain/dates';

describe('calendar dates', () => {
  it('validates ISO dates', () => {
    expect(isIsoDate('2026-02-28')).toBe(true);
    expect(isIsoDate('2026-02-29')).toBe(false);
    expect(isIsoDate('2028-02-29')).toBe(true);
    expect(isIsoDate('2026-13-01')).toBe(false);
    expect(isIsoDate('2026-1-1')).toBe(false);
  });

  it('adds days across month and year boundaries', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    // No daylight-saving effects: 29 March 2026 is the change in Finland.
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30');
  });

  it('adds months and keeps the day of the month where it can', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-01-31', 2)).toBe('2026-03-31');
    expect(addMonths('2026-02-28', 1, 31)).toBe('2026-03-31');
    expect(addMonths('2026-11-15', 3)).toBe('2027-02-15');
    expect(addMonths('2026-03-15', -3)).toBe('2025-12-15');
    expect(daysInMonth(2100, 2)).toBe(28);
    expect(daysInMonth(2000, 2)).toBe(29);
    expect(endOfMonth('2026-04-10')).toBe('2026-04-30');
  });

  it('uses ISO weeks from Monday to Sunday', () => {
    expect(isoWeekday('2026-12-07')).toBe(1);
    expect(isoWeekday('2026-12-13')).toBe(7);
    expect(startOfWeek('2026-12-09')).toBe('2026-12-07');
    expect(endOfWeek('2026-12-09')).toBe('2026-12-13');
    expect(isoWeek('2026-12-09')).toEqual({ year: 2026, week: 50 });
    // 1 January 2027 is a Friday: it belongs to week 53 of 2026.
    expect(isoWeek('2027-01-01')).toEqual({ year: 2026, week: 53 });
    expect(isoWeek('2027-01-04')).toEqual({ year: 2027, week: 1 });
    // 29 December 2025 is a Monday in week 1 of 2026.
    expect(isoWeek('2025-12-29')).toEqual({ year: 2026, week: 1 });
  });

  it('reads ISO and Finnish dates and refuses ambiguous ones', () => {
    expect(parseDate('2026-12-31')).toBe('2026-12-31');
    expect(parseDate(' 31.12.2026 ')).toBe('2026-12-31');
    expect(parseDate('1.2.2026')).toBe('2026-02-01');
    expect(parseDate('31.12.26')).toBeNull();
    expect(parseDate('01/02/2026')).toBeNull();
    expect(parseDate('30.2.2026')).toBeNull();
    expect(parseDate('1999-12-31')).toBeNull();
  });

  it('gives the local date of a moment', () => {
    expect(localIsoDate(new Date(2026, 11, 9, 23, 59))).toBe('2026-12-09');
  });
});
