import { describe, expect, it } from 'vitest';
import { ONCE } from '../src/domain/defaults';
import { adjustForWeekend, occurrences } from '../src/forecast/recurrence';
import { recurring } from './helpers';

describe('recurring payments', () => {
  it('pays a one-off payment once, inside the range only', () => {
    expect(occurrences('2026-03-10', ONCE, '2026-01-01', '2026-12-31')).toEqual(['2026-03-10']);
    expect(occurrences('2025-12-31', ONCE, '2026-01-01', '2026-12-31')).toEqual([]);
  });

  it('repeats monthly on the same day', () => {
    expect(occurrences('2026-01-15', recurring({}), '2026-01-01', '2026-04-30')).toEqual(['2026-01-15', '2026-02-15', '2026-03-15', '2026-04-15']);
  });

  it('pays on the last day of shorter months and returns to the original day', () => {
    expect(occurrences('2026-01-31', recurring({}), '2026-01-01', '2026-05-31')).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
      '2026-05-31',
    ]);
    expect(occurrences('2028-01-30', recurring({}), '2028-02-01', '2028-03-31')).toEqual(['2028-02-29', '2028-03-30']);
  });

  it('repeats every n months, quarterly for example', () => {
    expect(occurrences('2026-02-20', recurring({ interval: 3 }), '2026-01-01', '2026-12-31')).toEqual(['2026-02-20', '2026-05-20', '2026-08-20', '2026-11-20']);
  });

  it('starts counting from the first date even when the range starts later', () => {
    expect(occurrences('2020-02-20', recurring({ interval: 3 }), '2026-01-01', '2026-06-30')).toEqual(['2026-02-20', '2026-05-20']);
    expect(occurrences('2025-12-29', recurring({ frequency: 'weekly', interval: 2 }), '2026-01-05', '2026-02-01')).toEqual(['2026-01-12', '2026-01-26']);
  });

  it('repeats weekly on the same weekday', () => {
    expect(occurrences('2026-12-04', recurring({ frequency: 'weekly' }), '2026-12-01', '2026-12-31')).toEqual(['2026-12-04', '2026-12-11', '2026-12-18', '2026-12-25']);
  });

  it('repeats yearly, with 29 February on 28 February in other years', () => {
    expect(occurrences('2028-02-29', recurring({ frequency: 'yearly' }), '2028-01-01', '2032-12-31')).toEqual([
      '2028-02-29',
      '2029-02-28',
      '2030-02-28',
      '2031-02-28',
      '2032-02-29',
    ]);
  });

  it('stops at the end date and after the number of payments', () => {
    expect(occurrences('2026-01-10', recurring({ until: '2026-03-10' }), '2026-01-01', '2026-12-31')).toEqual(['2026-01-10', '2026-02-10', '2026-03-10']);
    expect(occurrences('2026-01-10', recurring({ until: '2026-03-09' }), '2026-01-01', '2026-12-31')).toHaveLength(2);
    expect(occurrences('2026-01-10', recurring({ count: 4 }), '2026-01-01', '2026-12-31')).toHaveLength(4);
    // Payments before the range still count towards the number of payments.
    expect(occurrences('2025-11-10', recurring({ count: 4 }), '2026-01-01', '2026-12-31')).toEqual(['2026-01-10', '2026-02-10']);
  });

  it('moves weekend payments to the Friday before or the Monday after', () => {
    expect(adjustForWeekend('2026-08-15', 'previous')).toBe('2026-08-14'); // Saturday
    expect(adjustForWeekend('2026-08-16', 'previous')).toBe('2026-08-14'); // Sunday
    expect(adjustForWeekend('2026-08-15', 'next')).toBe('2026-08-17');
    expect(adjustForWeekend('2026-08-16', 'next')).toBe('2026-08-17');
    expect(adjustForWeekend('2026-08-17', 'next')).toBe('2026-08-17');
    expect(adjustForWeekend('2026-08-15', 'none')).toBe('2026-08-15');
    // 31 Jan 2026 is a Saturday: paid on Friday 30 Jan; 28 Feb (Saturday) on Friday 27 Feb.
    expect(occurrences('2026-01-31', recurring({ weekend: 'previous' }), '2026-01-01', '2026-03-31')).toEqual(['2026-01-30', '2026-02-27', '2026-03-31']);
  });

  it('includes a payment moved into the range and leaves out one moved out of it', () => {
    // Sunday 1 Feb 2026 moves back to Friday 30 Jan.
    expect(occurrences('2026-02-01', recurring({ weekend: 'previous' }), '2026-01-01', '2026-01-31')).toEqual(['2026-01-30']);
    expect(occurrences('2026-02-01', { ...ONCE, weekend: 'previous' }, '2026-02-01', '2026-02-28')).toEqual([]);
    // Sunday 1 March 2026 moves back to Friday 27 February.
    expect(occurrences('2026-02-01', recurring({ weekend: 'previous' }), '2026-02-01', '2026-02-28')).toEqual(['2026-02-27']);
    // Saturday 31 Jan 2026 moves to Monday 2 Feb.
    expect(occurrences('2026-01-31', recurring({ weekend: 'next' }), '2026-01-01', '2026-01-31')).toEqual([]);
  });
});
