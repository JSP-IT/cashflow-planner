import { describe, expect, it } from 'vitest';
import { newSourceLink } from '../src/domain/defaults';
import { buildForecast } from '../src/forecast/forecast';
import { reviewReceived, type ReceivedAnswer, type ReceivedPayment } from '../src/forecast/received';
import { checkReceivedAnswer } from '../src/received';
import { actual, input, item, settings } from './helpers';

const APP = 'invoicing';
const payment = (fields: Partial<ReceivedPayment> & Pick<ReceivedPayment, 'id'>): ReceivedPayment => ({
  source: 'invoice:31',
  direction: 'in',
  date: '2026-01-20',
  amount: 12_550,
  title: 'Invoice 31',
  counterparty: 'Example Oy',
  url: null,
  ...fields,
});
const answer = (payments: ReceivedPayment[], fields: Partial<ReceivedAnswer> = {}): ReceivedAnswer => ({
  state: 'ok',
  app: APP,
  name: 'Invoicing',
  currency: 'EUR',
  range: { from: '2026-01-01', to: '2026-02-10' },
  partial: false,
  payments,
  ...fields,
});
const ref = (id: string, fields = {}) => ({ app: APP, id, source: 'invoice:31', date: '2026-01-20', ...fields });
const left = (id: string, excluded = true) => ({ ...newSourceLink(APP, id), excluded });

describe('the recorded payments and the actual payments of the plan', () => {
  it('wait until they are in the plan or have been left out', () => {
    const known = actual({ date: '2026-01-20', amount: 12_550, direction: 'in', payment: ref('payment:a') });
    const review = reviewReceived(answer([payment({ id: 'payment:a' }), payment({ id: 'payment:b' }), payment({ id: 'payment:c' }), payment({ id: 'payment:d' })]), [known], [left('payment:c'), left('payment:d', false)]);
    expect(review.waiting.map((w) => w.payment.id)).toEqual(['payment:b', 'payment:d']);
    expect(review.leftOut.map((p) => p.id)).toEqual(['payment:c']);
    expect(review.removed).toEqual([]);
  });

  it('suggest an entry of the same amount, direction and week, each entry for one payment only', () => {
    const near = actual({ date: '2026-01-21', amount: 12_550, direction: 'in' });
    const edge = actual({ date: '2026-01-13', amount: 12_550, direction: 'in' });
    const others = [
      actual({ date: '2026-01-28', amount: 12_550, direction: 'in' }),
      actual({ date: '2026-01-20', amount: 12_551, direction: 'in' }),
      actual({ date: '2026-01-20', amount: 12_550, direction: 'out' }),
      actual({ date: '2026-01-20', amount: 12_550, direction: 'in', payment: ref('payment:z', { app: 'another-app' }) }),
    ];
    const { waiting } = reviewReceived(answer([payment({ id: 'payment:a' }), payment({ id: 'payment:b', date: '2026-01-21' }), payment({ id: 'payment:c', amount: 1 })]), [edge, near, ...others], []);
    expect(waiting.map((w) => w.similar.map((a) => a.id))).toEqual([[near.id, edge.id], [near.id, others[0]!.id], []]);
    // The same day is nearer, so the other payment gets the entry that is left for it.
    expect(waiting.map((w) => w.suggested?.id ?? null)).toEqual([edge.id, near.id, null]);
  });

  it('tell an entry whose payment has been removed, but only from a whole answer and for the days asked', () => {
    const gone = actual({ date: '2026-01-22', amount: 12_550, direction: 'in', payment: ref('payment:gone') });
    const older = actual({ date: '2025-12-30', amount: 1, direction: 'in', payment: ref('payment:older', { date: '2025-12-30' }) });
    const entries = [gone, older, actual({ date: '2026-01-22', amount: 5, direction: 'in' })];
    expect(reviewReceived(answer([]), entries, []).removed).toEqual([gone]);
    expect(reviewReceived(answer([], { partial: true }), entries, []).removed).toEqual([]);
    for (const state of ['unavailable', 'sign_in', 'forbidden', 'unsupported', 'currency'] as const) {
      expect(reviewReceived(answer([payment({ id: 'payment:a' })], { state }), entries, [])).toEqual({ waiting: [], leftOut: [], removed: [] });
    }
    expect(reviewReceived(null, entries, []).removed).toEqual([]);
  });
});

describe('the forecast with recorded payments', () => {
  const rent = item({ name: 'Rent', amount: 1000, date: '2026-01-25' });
  const paid = actual({ date: '2026-01-20', amount: 12_550, direction: 'in', payment: ref('payment:a') });
  const own = actual({ date: '2026-01-21', amount: 700, direction: 'in' });
  const flows = (fields: Parameters<typeof input>[0], through = '') =>
    buildForecast(input({ settings: settings({ openingBalance: 10_000, horizonMonths: 1, actualsThrough: through }), items: [rent], actuals: [own, paid], ...fields }), 'month').flows.map((f) => [f.date, f.amount, f.kind]);

  it('has a payment on its day although the actual payments are not recorded that far', () => {
    expect(flows({})).toEqual([
      ['2026-01-20', 12_550, 'actual'],
      ['2026-01-25', -1000, 'planned'],
    ]);
    expect(flows({}, '2026-01-10')).toEqual(flows({}));
  });

  it('has it once when they are', () => {
    expect(flows({}, '2026-01-21')).toEqual([
      ['2026-01-20', 12_550, 'actual'],
      ['2026-01-21', 700, 'actual'],
      ['2026-01-25', -1000, 'planned'],
    ]);
    expect(flows({}, '2026-01-31')).toEqual([
      ['2026-01-20', 12_550, 'actual'],
      ['2026-01-21', 700, 'actual'],
    ]);
  });

  it('leaves it out with its invoice, which the plan then has as an item of its own', () => {
    const links = [{ ...newSourceLink(APP, 'invoice:31'), excluded: true }];
    expect(flows({ links })).toEqual([['2026-01-25', -1000, 'planned']]);
    // What has been recorded through the date is what happened, whatever the plan leaves out.
    expect(flows({ links }, '2026-01-21')).toHaveLength(3);
  });
});

describe('the answer of the app’s server', () => {
  it('is checked once more: a payment that is not valid is left out, and nothing is then told to be removed', () => {
    const good = payment({ id: 'payment:a', url: 'https://invoices.example.com/invoices/31' });
    expect(checkReceivedAnswer(answer([good]))).toEqual(answer([good]));
    for (const bad of [{ amount: 0 }, { amount: 1.5 }, { date: '2026-02-30' }, { direction: 'both' }, { title: ' ' }, { id: 'payment a' }, { source: '' }]) {
      expect(checkReceivedAnswer(answer([good, { ...good, id: 'payment:b', ...bad } as ReceivedPayment]))).toEqual(answer([good], { partial: true }));
    }
    expect(checkReceivedAnswer(answer([{ ...good, url: 'javascript:alert(1)' }]))!.payments[0]!.url).toBeNull();
    for (const bad of [null, [], { ...answer([]), state: 'maybe' }, { ...answer([]), app: 'In voicing' }, { ...answer([]), payments: null }]) expect(checkReceivedAnswer(bad)).toBeNull();
  });
});
