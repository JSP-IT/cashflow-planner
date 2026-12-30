import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_NAMES, appName } from '../src/domain/app-names';
import { en } from '../src/i18n/en';
import { fi } from '../src/i18n/fi';

// The type checker already refuses a Finnish text without an English key and the other way round. This test checks
// the same at run time, and what types cannot: the placeholders of each text and that no text is empty.

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

/** The apps by id: the English and the Finnish name. The two languages never mix. */
const NAMES: Record<string, [string, string]> = {
  'business-checklists': ['Business Checklists', 'Tarkistuslistat'],
  'meeting-minutes': ['Meeting Minutes', 'Kokousmuistio'],
  'office-booking': ['Office Booking', 'Tilavaraus'],
  'contract-reminder': ['Contract Reminder', 'Sopimusmuistuttaja'],
  'document-expiry-tracker': ['Document Expiry Tracker', 'Asiakirjaseuranta'],
  'employee-onboarding': ['Employee Onboarding', 'Perehdytys'],
  'quotation-calculator': ['Quotation Calculator', 'Tarjouslaskuri'],
  'business-calendar': ['Business Calendar', 'Vuosikello'],
  'price-list-builder': ['Price List Builder', 'Hinnastotyökalu'],
  'equipment-checkout': ['Equipment Checkout', 'Lainausrekisteri'],
  'handover-log': ['Handover Log', 'Vuoronvaihto'],
  'cashflow-planner': ['Cashflow Planner', 'Kassavirtasuunnittelu'],
  'staff-manager': ['Staff Manager', 'Henkilöstö'],
  timesheet: ['Timesheet', 'Tuntikirjaus'],
  'expense-calculator': ['Expense Calculator', 'Kululaskuri'],
  'csv-excel-toolbox': ['CSV and Excel Toolbox', 'CSV- ja Excel-työkalut'],
  'stock-counter': ['Stock Counter', 'Inventaariolaskuri'],
  'mileage-tracker': ['Mileage Tracker', 'Ajopäiväkirja'],
  'customer-management': ['Customer Management', 'Asiakkuudenhallinta'],
  'project-management': ['Project Management', 'Projektinhallinta'],
  invoicing: ['Invoicing', 'Laskutus'],
};

describe('the names of the apps', () => {
  it('are known for all 21 apps in both languages', () => {
    expect(Object.fromEntries(Object.entries(APP_NAMES).map(([id, n]) => [id, [n.en, n.fi]]))).toEqual(NAMES);
    expect(Object.keys(APP_NAMES)).toHaveLength(21);
    expect(appName('timesheet', 'fi')).toBe('Tuntikirjaus');
    expect(appName('timesheet', 'en')).toBe('Timesheet');
    expect(appName('other-app', 'fi')).toBe('other-app');
    expect(appName('other-app', 'fi', 'Other App')).toBe('Other App');
    expect(appName('constructor', 'fi')).toBe('constructor');
  });

  it('are never mixed in the texts, and neither an app nor the suite has "JSP" in front', () => {
    const found = (texts: Record<string, string>, names: string[]) =>
      Object.values(texts)
        .map((text) => text.replace(/https?:\/\/\S+/g, ''))
        .filter((text) => names.some((name) => text.includes(name)) || /JSP-(?!IT Solutions)/.test(text));
    expect(found(fi, Object.values(NAMES).map(([english]) => english))).toEqual([]);
    expect(found(en, Object.values(NAMES).map(([, finnish]) => finnish))).toEqual([]);
  });

  it('are in the web app manifests, one for each language', () => {
    const manifest = (file: string) => JSON.parse(readFileSync(`public/${file}`, 'utf8')) as Record<string, unknown>;
    const { name, short_name: _short, description: _text, lang, ...finnish } = manifest('manifest.fi.webmanifest');
    const { name: englishName, short_name: _shortEn, description: _textEn, ...english } = manifest('manifest.webmanifest');
    expect([name, lang, englishName]).toEqual(['Kassavirtasuunnittelu', 'fi', 'Cashflow Planner']);
    expect(finnish).toEqual(english);
  });
});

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
