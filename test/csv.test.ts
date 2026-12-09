import { describe, expect, it } from 'vitest';
import { baseScenario, defaultCategories, newPlannedItem, newScenario } from '../src/domain/defaults';
import { buildForecast } from '../src/forecast/forecast';
import {
  CsvFormatError,
  createImportedCategories,
  csvField,
  detectDelimiter,
  exportActualsCsv,
  exportForecastCsv,
  exportItemsCsv,
  importActualsCsv,
  importItemsCsv,
  normalizeHeader,
  parseCsv,
  withCategoryIds,
} from '../src/io/csv';
import { BOM } from '../src/io/files';
import { actual, input, recurring, settings } from './helpers';

const categories = defaultCategories('en');
const scenarios = [baseScenario('en'), { ...newScenario('Van purchase', [0]), id: 'van' }];

describe('CSV basics', () => {
  it('detects the delimiter and parses quoted fields', () => {
    expect(detectDelimiter('a;b;c\n1,5;2;3')).toBe(';');
    expect(detectDelimiter('a,b,c')).toBe(',');
    expect(detectDelimiter('a\tb\tc')).toBe('\t');
    expect(parseCsv(`${BOM}Name,Notes\r\n"Rent, office","Line 1\nLine ""2"""\r\n\r\nB,\n`)).toEqual([
      { line: 1, fields: ['Name', 'Notes'] },
      { line: 2, fields: ['Rent, office', 'Line 1\nLine "2"'] },
      { line: 5, fields: ['B', ''] },
    ]);
    expect(() => parseCsv('a,"b\n')).toThrow(CsvFormatError);
  });

  it('protects against spreadsheet formulas', () => {
    expect(csvField('=SUM(A1)', ',')).toBe("'=SUM(A1)");
    expect(csvField('-5+A1', ',')).toBe("'-5+A1");
    expect(csvField('-1234,50', ';')).toBe('-1234,50');
    expect(csvField('a;b', ';')).toBe('"a;b"');
    expect(csvField('plain', ',')).toBe('plain');
  });

  it('normalizes headers in both languages', () => {
    expect(normalizeHeader('Päättyy')).toBe('paattyy');
    expect(normalizeHeader(' Amount includes VAT ')).toBe('amount_includes_vat');
    expect(normalizeHeader('Summa sisältää alv:n')).toBe('summa_sisaltaa_alv_n');
  });
});

describe('planned payments', () => {
  const items = [
    newPlannedItem({ name: 'Rent', direction: 'out', amount: 215_000, date: '2026-12-01', recurrence: recurring({ weekend: 'next' }), categoryId: 'premises' }),
    newPlannedItem({ name: '=cmd', direction: 'in', amount: 5, date: '2026-12-24', notes: 'Line 1\nLine 2; "quoted"' }),
    newPlannedItem({ name: 'Loan', direction: 'out', amount: 240_000, date: '2027-02-28', recurrence: recurring({ interval: 3, count: 8, until: '2029-12-31' }), scenarioId: 'van' }),
  ];

  it.each(['en', 'fi'] as const)('exports and imports back unchanged (%s)', (language) => {
    const csv = exportItemsCsv(items, categories, scenarios, language);
    expect(csv.startsWith(BOM)).toBe(true);
    expect(csv).toContain('\r\n');
    const result = importItemsCsv(csv, { categories, scenarios }, language);
    expect(result.problems).toEqual([]);
    expect(result.newCategories).toEqual([]);
    const strip = ({ id: _id, createdAt: _c, updatedAt: _u, source: _s, ...rest }: (typeof items)[number]) => rest;
    expect(result.rows.map(strip)).toEqual([...items].sort((a, b) => a.date.localeCompare(b.date)).map(strip));
    expect(result.rows.every((r) => r.source === 'csv')).toBe(true);
  });

  it('writes the Finnish format with semicolons and decimal commas', () => {
    const csv = exportItemsCsv(items.slice(0, 1), categories, scenarios, 'fi');
    expect(csv.split('\r\n')[0]).toBe(`${BOM}Nimi;Suunta;Summa;Päivä;Toisto;Välein;Päättyy;Kertoja;Viikonloppu;Kategoria;Skenaario;Muistiinpanot`);
    expect(csv.split('\r\n')[1]).toBe('Rent;meno;2150,00;2026-12-01;kuukausittain;1;;;seuraava arkipäivä;Rent and premises;;');
  });

  it('reads a minimal file with signed amounts, Finnish dates and new categories', () => {
    const csv = 'Description;Amount;Date;Repeat;Category\nCustomer A;1 200,50;15.1.2027;quarterly;Consulting\nOffice;-800;2027-01-05;monthly;Rent and premises\n';
    const result = importItemsCsv(csv, { categories, scenarios }, 'en');
    expect(result.problems).toEqual([]);
    expect(result.rows[0]).toMatchObject({ name: 'Customer A', direction: 'in', amount: 120_050, date: '2027-01-15', recurrence: { frequency: 'monthly', interval: 3 } });
    expect(result.rows[1]).toMatchObject({ direction: 'out', amount: 80_000, categoryId: 'premises' });
    expect(result.newCategories).toEqual([{ name: 'Consulting', direction: 'in' }]);
    const { categories: created, ids } = createImportedCategories(result.newCategories);
    const rows = withCategoryIds(result.rows, ids);
    expect(rows[0]!.categoryId).toBe(created[0]!.id);
  });

  it('lists every problem with its line and skips those rows', () => {
    const csv = [
      'Name,Direction,Amount,Date,Repeat,Every,Until,Occurrences,Weekend,Scenario',
      ',income,10,2027-01-01,,,,,,',
      'Bad amount,income,"1,234",2027-01-01,,,,,,',
      'Bad date,payment,10,01/02/2027,,,,,,',
      'Bad repeat,payment,10,2027-01-01,daily,,,,,',
      'Bad end,payment,10,2027-01-01,monthly,1,2026-12-01,,,',
      'Bad scenario,payment,10,2027-01-01,,,,,,Nope',
      'Bad direction,sideways,10,2027-01-01,,,,,,',
      'Good,payment,10,2027-01-01,weekly,2,,,previous,Van purchase',
    ].join('\n');
    const result = importItemsCsv(csv, { categories, scenarios }, 'en');
    expect(result.total).toBe(8);
    expect(result.rows.map((r) => r.name)).toEqual(['Good']);
    expect(result.rows[0]).toMatchObject({ scenarioId: 'van', recurrence: { frequency: 'weekly', interval: 2, weekend: 'previous' } });
    expect(result.problems.map((p) => [p.line, p.code])).toEqual([
      [2, 'required'],
      [3, 'invalidAmount'],
      [4, 'invalidDate'],
      [5, 'unknownValue'],
      [6, 'untilBeforeDate'],
      [7, 'unknownScenario'],
      [8, 'unknownValue'],
    ]);
  });

  it('refuses files without the required columns', () => {
    expect(() => importItemsCsv('Name,Amount\nA,1', { categories, scenarios }, 'en')).toThrow(/missingColumn: Date/);
    expect(() => importItemsCsv('', { categories, scenarios }, 'en')).toThrow(/empty/);
  });
});

describe('actual payments', () => {
  it('round-trips the own format', () => {
    const actuals = [actual({ date: '2026-12-01', direction: 'out', amount: 215_000, name: 'Rent', categoryId: 'premises' }), actual({ date: '2026-12-03', direction: 'in', amount: 99, name: '+1' })];
    for (const language of ['en', 'fi'] as const) {
      const result = importActualsCsv(exportActualsCsv(actuals, categories, language), { categories }, language);
      expect(result.problems).toEqual([]);
      expect(result.rows.map((r) => [r.date, r.name, r.direction, r.amount, r.categoryId])).toEqual(actuals.map((a) => [a.date, a.name, a.direction, a.amount, a.categoryId]));
    }
  });

  it('reads a bank statement with signed amounts', () => {
    const csv = 'Kirjauspäivä;Saaja/Maksaja;Määrä EUR;Viesti\n01.12.2026;Vuokranantaja Oy;-2 150,00;Joulukuun vuokra\n03.12.2026;Asiakas Oy;5 400,00;Lasku 1042\n';
    const result = importActualsCsv(csv, { categories }, 'fi');
    expect(result.problems).toEqual([]);
    expect(result.rows.map((r) => [r.date, r.name, r.direction, r.amount, r.notes])).toEqual([
      ['2026-12-01', 'Vuokranantaja Oy', 'out', 215_000, 'Joulukuun vuokra'],
      ['2026-12-03', 'Asiakas Oy', 'in', 540_000, 'Lasku 1042'],
    ]);
  });
});

describe('forecast export', () => {
  it('writes one row per period', () => {
    const items = [newPlannedItem({ name: 'Rent', direction: 'out', amount: 100_000, date: '2026-01-05', recurrence: recurring({}) })];
    const f = buildForecast(input({ settings: settings({ openingBalance: 150_000, horizonMonths: 2 }), items }), 'month');
    const lines = exportForecastCsv(f, 'fi').split('\r\n');
    expect(lines[0]).toBe(`${BOM}Jakso;Alku;Loppu;Alkusaldo;Tulot;Menot;Netto;Loppusaldo;Alin saldo;Alin päivä;Tila`);
    expect(lines[1]).toBe('2026-01;2026-01-01;2026-01-31;1500,00;0,00;1000,00;-1000,00;500,00;500,00;2026-01-05;ok');
    expect(lines[2]).toBe("2026-02;2026-02-01;2026-02-28;500,00;0,00;1000,00;-1000,00;-500,00;-500,00;2026-02-05;negatiivinen");
  });
});
