// One sale is counted once while it goes from a quotation to a contract, to invoices and to their payment. What a
// record has taken over is only what the apps tell by id (origin and covers in the cashflow endpoint of the suite's
// integration contract), never what looks the same.
import { describe, expect, it } from 'vitest';
import { baseScenario, newPlannedItem, newSourceLink } from '../src/domain/defaults';
import type { SourceLink } from '../src/domain/types';
import { plannedFlows } from '../src/forecast/forecast';
import { inForecast, linkedLines, type LinkedAnswer, type LinkedCover, type LinkedItem, type LinkedSource } from '../src/forecast/linked';

const QUOTES = 'quotation-calculator';
const CONTRACTS = 'contract-reminder';
const INVOICES = 'invoicing';
const NOW = '2027-01-01T08:00:00.000Z';

const item = (id: string, amount: number, date: string, fields: Partial<LinkedItem> = {}): LinkedItem => ({
  id,
  source: id,
  direction: 'in',
  date,
  amount,
  vat: null,
  title: `Club room ${id}`,
  counterparty: 'Asunto Oy Koivurinne',
  status: 'active',
  probability: null,
  url: null,
  ...fields,
});
const app = (id: string, items: LinkedItem[], fields: Partial<LinkedSource> = {}): LinkedSource => ({
  app: id,
  name: id,
  state: 'ok',
  currency: 'EUR',
  fetchedAt: NOW,
  stale: false,
  items,
  ...fields,
});
const cover = (by: string, record: [string, string], amount: number, payment: string | null = null, invoice: Partial<LinkedCover> = {}): LinkedCover => ({
  by,
  app: record[0],
  source: record[1],
  item: payment,
  amount,
  date: null,
  title: null,
  url: null,
  ...invoice,
});
const answer = (...sources: LinkedSource[]): LinkedAnswer => ({ range: { from: '2027-01-01', to: '2027-12-31' }, signIn: false, sources });
const lines = (a: LinkedAnswer, links: SourceLink[] = []) => linkedLines(a, links, (_s, i) => i.title);
/** What the forecast counts: the item's id and the amount. */
const counted = (a: LinkedAnswer, links: SourceLink[] = []) =>
  Object.fromEntries(
    lines(a, links)
      .filter((l) => l.planned)
      .map((l) => [l.item.id, l.planned!.amount]),
  );
const months = (source: string, days: string[], amount = 124_000, fields: Partial<LinkedItem> = {}) => days.map((d) => item(`${source}:${d}`, amount, d, { source, ...fields }));

const quote = item('quote:42', 746_000, '2027-02-10', { status: 'accepted', probability: 100 });
const ofQuote = { origin: { app: QUOTES, source: 'quote:42' } };

describe('a sale on its way from a quotation to the bank', () => {
  it('is in the forecast once at every step, and the plan’s own payments stay', () => {
    const own = newPlannedItem({ name: 'Club room quote:42', direction: 'in', amount: 746_000, date: '2027-02-10' });
    const contract = item('contract:17', 746_000, '2027-02-01', ofQuote);
    const steps: [string, LinkedAnswer, number][] = [
      ['quotation', answer(app(QUOTES, [quote])), 746_000],
      // Quotation Calculator still gives the quotation: it was asked before the contract, or its link was not saved.
      ['contract, quotation still given', answer(app(QUOTES, [quote]), app(CONTRACTS, [contract])), 746_000],
      ['contract', answer(app(QUOTES, []), app(CONTRACTS, [contract])), 746_000],
      // Half is invoiced: the other half is still expected by the contract.
      ['first invoice', answer(app(CONTRACTS, [contract]), app(INVOICES, [item('invoice:31', 373_000, '2027-02-15')], { covers: [cover('invoice:31', [CONTRACTS, 'contract:17'], 373_000)] })), 746_000],
      // 1,000.00 of the invoice has been paid (it is in the actual payments): only the open part is expected.
      ['part paid', answer(app(CONTRACTS, [contract]), app(INVOICES, [item('invoice:31', 273_000, '2027-02-15', { status: 'partially_paid' })], { covers: [cover('invoice:31', [CONTRACTS, 'contract:17'], 373_000)] })), 646_000],
      ['paid', answer(app(CONTRACTS, [contract]), app(INVOICES, [], { covers: [cover('invoice:31', [CONTRACTS, 'contract:17'], 373_000)] })), 373_000],
      [
        'everything invoiced and paid',
        answer(app(QUOTES, [quote]), app(CONTRACTS, [contract]), app(INVOICES, [], { covers: [cover('invoice:31', [CONTRACTS, 'contract:17'], 373_000), cover('invoice:32', [CONTRACTS, 'contract:17'], 373_000)] })),
        0,
      ],
      // A credit note made the cover of the second invoice smaller: that part is expected again.
      ['credited', answer(app(CONTRACTS, [contract]), app(INVOICES, [], { covers: [cover('invoice:31', [CONTRACTS, 'contract:17'], 373_000), cover('invoice:32', [CONTRACTS, 'contract:17'], 200_000)] })), 173_000],
    ];
    for (const [step, a, expected] of steps) {
      const planned = lines(a).flatMap((l) => (l.planned ? [l.planned] : []));
      expect(planned.reduce((sum, p) => sum + p.amount, 0), step).toBe(expected);
      const flows = plannedFlows([own, ...planned], baseScenario('en'), { start: '2027-01-01', end: '2027-12-31' });
      expect(flows.filter((f) => f.sourceId === own.id).map((f) => f.amount), step).toEqual([746_000]);
      expect(flows.reduce((sum, f) => sum + f.amount, 0), step).toBe(746_000 + expected);
    }
  });

  it('never matches records by name, customer or amount', () => {
    const a = answer(app(QUOTES, [quote]), app(CONTRACTS, [item('contract:17', 746_000, '2027-02-10', { title: quote.title })]), app(INVOICES, [item('invoice:31', 746_000, '2027-02-10', { title: quote.title })], { covers: [] }));
    expect(counted(a)).toEqual({ 'quote:42': 746_000, 'contract:17': 746_000, 'invoice:31': 746_000 });
    // The same record id in another app is another record.
    const other = answer(app('other-quotes', [quote]), app(INVOICES, [], { covers: [cover('invoice:31', [QUOTES, 'quote:42'], 746_000)] }));
    expect(counted(other)).toEqual({ 'quote:42': 746_000 });
  });

  it('takes the invoice of a quotation from the contract made from it', () => {
    const contract = months('contract:17', ['2027-02-01', '2027-03-01', '2027-04-01'], 100_000, ofQuote);
    const invoices = app(INVOICES, [], { covers: [cover('invoice:31', [QUOTES, 'quote:42'], 150_000)] });
    const expected = { 'contract:17:2027-03-01': 50_000, 'contract:17:2027-04-01': 100_000 };
    expect(counted(answer(app(CONTRACTS, contract), invoices))).toEqual(expected);
    // Also while the quotation is still given: it has given way to the contract.
    expect(counted(answer(app(QUOTES, [quote]), app(CONTRACTS, contract), invoices))).toEqual(expected);
    // Without the origin (an older Contract Reminder) nothing tells that the contract is of the same sale.
    const old = contract.map(({ origin: _origin, ...rest }) => rest);
    expect(counted(answer(app(CONTRACTS, old), invoices))).toEqual({ 'contract:17:2027-02-01': 100_000, 'contract:17:2027-03-01': 100_000, 'contract:17:2027-04-01': 100_000 });
  });
});

describe('a contract with several invoices', () => {
  const rent = app(CONTRACTS, months('contract:5', ['2027-01-01', '2027-02-01', '2027-03-01']));
  const contract: [string, string] = [CONTRACTS, 'contract:5'];

  it('subtracts a cover from the payment it names, and the rest from the earliest payment on', () => {
    const covers = [cover('invoice:2', contract, 50_000), cover('invoice:1', contract, 124_000, 'contract:5:2027-02-01')];
    expect(counted(answer(rent, app(INVOICES, [], { covers })))).toEqual({ 'contract:5:2027-01-01': 74_000, 'contract:5:2027-03-01': 124_000 });
    const more = [cover('invoice:1', contract, 150_000, 'contract:5:2027-02-01')];
    expect(counted(answer(rent, app(INVOICES, [], { covers: more })))).toEqual({ 'contract:5:2027-01-01': 98_000, 'contract:5:2027-03-01': 124_000 });
  });

  it('never goes under zero', () => {
    const covers = [cover('invoice:1', contract, 900_000)];
    const all = lines(answer(rent, app(INVOICES, [], { covers })));
    expect(all.map((l) => [l.rest, l.planned, l.share])).toEqual(Array(3).fill([0, null, { included: false, reason: 'covered' }]));
    expect(all.flatMap((l) => l.covered).reduce((sum, c) => sum + c.amount, 0)).toBe(372_000);
  });

  it('does not take a payment outside the days asked from the others', () => {
    // The payment of December was invoiced; it is not in the answer, which starts in January.
    const past = [cover('invoice:1', contract, 124_000, 'contract:5:2026-12-01')];
    expect(Object.keys(counted(answer(rent, app(INVOICES, [], { covers: past }))))).toHaveLength(3);
    // The contract's day was moved: the payment named is no longer there, but the money is still on the invoice.
    const moved = [cover('invoice:1', contract, 124_000, 'contract:5:2027-01-15')];
    expect(Object.keys(counted(answer(rent, app(INVOICES, [], { covers: moved }))))).toEqual(['contract:5:2027-02-01', 'contract:5:2027-03-01']);
  });

  it('does not take an invoice due before the days asked from payments that repeat', () => {
    const past = { date: '2026-12-31' };
    const all = { 'contract:5:2027-01-01': 124_000, 'contract:5:2027-02-01': 124_000, 'contract:5:2027-03-01': 124_000 };
    expect(counted(answer(rent, app(INVOICES, [], { covers: [cover('invoice:1', contract, 124_000, null, past)] })))).toEqual(all);
    // From the first day on, and without a date, it is taken from the earliest payment.
    for (const invoice of [{ date: '2027-01-01' }, {}]) {
      expect(Object.keys(counted(answer(rent, app(INVOICES, [], { covers: [cover('invoice:1', contract, 124_000, null, invoice)] }))))).toEqual(['contract:5:2027-02-01', 'contract:5:2027-03-01']);
    }
    // An invoice that names its payment is about that payment, whenever it was due.
    expect(Object.keys(counted(answer(rent, app(INVOICES, [], { covers: [cover('invoice:1', contract, 124_000, 'contract:5:2027-02-01', past)] }))))).toEqual(['contract:5:2027-01-01', 'contract:5:2027-03-01']);
    // A single payment has one invoice after another, whenever they were due.
    const once = app(CONTRACTS, [item('contract:17', 746_000, '2027-02-01')]);
    expect(counted(answer(once, app(INVOICES, [], { covers: [cover('invoice:1', [CONTRACTS, 'contract:17'], 373_000, null, past)] })))).toEqual({ 'contract:17': 373_000 });
  });

  it('follows the same rule when the invoice of a quotation reaches the contract made from it', () => {
    const invoices = app(INVOICES, [], { covers: [cover('invoice:1', [QUOTES, 'quote:42'], 124_000, null, { date: '2026-12-15' })] });
    const repeating = app(CONTRACTS, months('contract:5', ['2027-01-01', '2027-02-01'], 124_000, ofQuote));
    const once = app(CONTRACTS, [item('contract:17', 746_000, '2027-02-01', ofQuote)]);
    for (const quotes of [app(QUOTES, []), app(QUOTES, [quote])]) {
      expect(counted(answer(quotes, repeating, invoices))).toEqual({ 'contract:5:2027-01-01': 124_000, 'contract:5:2027-02-01': 124_000 });
      expect(counted(answer(quotes, once, invoices))).toEqual({ 'contract:17': 622_000 });
    }
  });

  it('leaves costs alone: an invoice to a customer is not a payment of a purchase contract', () => {
    const lease = app(CONTRACTS, months('contract:5', ['2027-01-01'], 124_000, { direction: 'out', ...ofQuote }));
    const invoices = app(INVOICES, [], { covers: [cover('invoice:1', contract, 124_000)] });
    expect(counted(answer(app(QUOTES, [quote]), lease, invoices))).toEqual({ 'quote:42': 746_000, 'contract:5:2027-01-01': 124_000 });
  });
});

describe('an open invoice from before the forecast', () => {
  const range = { from: '2027-01-10', to: '2027-12-31' };
  it('is expected on the first day, and other payments of those days are not', () => {
    for (const status of ['issued', 'partially_paid', 'overdue']) {
      const open = item('invoice:31', 1_000, '2027-01-09', { status });
      expect(inForecast(open, range)).toEqual({ ...open, date: '2027-01-10' });
      expect(inForecast({ ...open, direction: 'out' }, range)).toBeNull();
      expect(inForecast({ ...open, date: '2028-01-01' }, range)).toBeNull();
      expect(inForecast({ ...open, date: '2027-02-01' }, range)).toEqual({ ...open, date: '2027-02-01' });
    }
    expect(inForecast(item('contract:5:2027-01-09', 1_000, '2027-01-09', { source: 'contract:5' }), range)).toBeNull();
  });
});

describe('what else can come in the answers', () => {
  const invoice = item('invoice:31', 186_000, '2027-02-15', { url: 'https://invoices.example.com/invoices/31', title: 'INV 31' });
  const covers = [cover('invoice:31', [QUOTES, 'quote:42'], 186_000)];

  it('tells what was covered and by which invoice, by name when the invoice is in the forecast', () => {
    const [line] = lines(answer(app(QUOTES, [quote]), app(INVOICES, [invoice], { covers })));
    expect(line).toMatchObject({ rest: 560_000, replacedBy: null, covered: [{ by: 'invoice:31', title: 'INV 31', url: 'https://invoices.example.com/invoices/31', amount: 186_000 }] });
    const [paid] = lines(answer(app(QUOTES, [quote]), app(INVOICES, [], { covers })));
    expect(paid!.covered).toMatchObject([{ by: 'invoice:31', title: null, url: null }]);
    const told = { title: '2027-0031 Asunto Oy Koivurinne', url: 'https://invoices.example.com/invoices/31' };
    const [named] = lines(answer(app(QUOTES, [quote]), app(INVOICES, [], { covers: covers.map((c) => ({ ...c, ...told })) })));
    expect(named!.covered).toMatchObject([{ by: 'invoice:31', ...told }]);
  });

  it('weights what is left of a sent quotation', () => {
    const sent = { ...quote, status: 'sent', probability: null };
    const a = answer(app(QUOTES, [sent]), app(INVOICES, [], { covers }));
    expect(counted(a)).toEqual({});
    expect(counted(a, [{ ...newSourceLink(QUOTES, 'quote:42'), probability: 50 }])).toEqual({ 'quote:42': 280_000 });
  });

  it('counts a record in full, or leaves it out, when the person chooses so', () => {
    const full = { ...newSourceLink(QUOTES, 'quote:42'), countInFull: true as const };
    const a = answer(app(QUOTES, [quote]), app(INVOICES, [invoice], { covers }));
    expect(counted(a, [full])).toEqual({ 'quote:42': 746_000, 'invoice:31': 186_000 });
    // It is still told what the invoice is about.
    expect(lines(a, [full])[0]!.covered).toHaveLength(1);
    expect(counted(a, [{ ...full, excluded: true }])).toEqual({ 'invoice:31': 186_000 });
    const contract = app(CONTRACTS, [item('contract:17', 746_000, '2027-02-01', ofQuote)]);
    expect(counted(answer(app(QUOTES, [quote]), contract), [full])).toEqual({ 'quote:42': 746_000, 'contract:17': 746_000 });
    expect(lines(answer(app(QUOTES, [quote]), contract))[0]).toMatchObject({ planned: null, share: { included: false, reason: 'replaced' }, replacedBy: { title: 'Club room contract:17' } });
  });

  it('uses the last known covers of an app that cannot be reached, and none of one in another currency', () => {
    const stale = app(INVOICES, [invoice], { covers, state: 'unavailable', stale: true });
    expect(counted(answer(app(QUOTES, [quote]), stale))).toEqual({ 'quote:42': 560_000, 'invoice:31': 186_000 });
    const sek = app(INVOICES, [], { covers, state: 'currency', currency: 'SEK' });
    expect(counted(answer(app(QUOTES, [quote]), sek))).toEqual({ 'quote:42': 746_000 });
  });

  it('subtracts only the cover for an invoice that also tells its origin', () => {
    const invoices = app(INVOICES, [{ ...invoice, ...ofQuote }], { covers });
    expect(counted(answer(app(QUOTES, [quote]), invoices))).toEqual({ 'quote:42': 560_000, 'invoice:31': 186_000 });
  });

  it('is not confused by records that point to themselves or to each other', () => {
    const circle = answer(
      app(QUOTES, [{ ...quote, origin: { app: CONTRACTS, source: 'contract:17' } }]),
      app(CONTRACTS, [item('contract:17', 746_000, '2027-02-01', ofQuote), item('contract:18', 1_000, '2027-02-01', { origin: { app: CONTRACTS, source: 'contract:17' } })]),
      app(INVOICES, [invoice], { covers: [cover('invoice:31', [INVOICES, 'invoice:31'], 186_000)] }),
    );
    expect(counted(circle)).toEqual({ 'quote:42': 746_000, 'contract:17': 746_000, 'contract:18': 1_000, 'invoice:31': 186_000 });
  });

  it('handles as many payments and covers as the contract allows', () => {
    const many = Array.from({ length: 2000 }, (_, i) => item(`quote:${i}`, 10_000, '2027-02-01'));
    const all = many.map((q, i) => cover(`invoice:${i}`, [QUOTES, q.source], 9_000));
    const started = Date.now();
    expect(Object.values(counted(answer(app(QUOTES, many), app(INVOICES, [], { covers: all })))).every((v) => v === 1_000)).toBe(true);
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});
