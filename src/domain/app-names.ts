// The names of the JSP-IT apps in the page's language, by id: Finnish names in Finnish, English names in English. The
// server uses the same list. The suite itself is "Business Suite" in both languages.

import type { Language } from './types.ts';

export const APP_NAMES: Readonly<Record<string, Readonly<Record<Language, string>>>> = {
  'business-checklists': { en: 'Business Checklists', fi: 'Tarkistuslistat' },
  'meeting-minutes': { en: 'Meeting Minutes', fi: 'Kokousmuistio' },
  'office-booking': { en: 'Office Booking', fi: 'Tilavaraus' },
  'contract-reminder': { en: 'Contract Reminder', fi: 'Sopimusmuistuttaja' },
  'document-expiry-tracker': { en: 'Document Expiry Tracker', fi: 'Asiakirjaseuranta' },
  'employee-onboarding': { en: 'Employee Onboarding', fi: 'Perehdytys' },
  'quotation-calculator': { en: 'Quotation Calculator', fi: 'Tarjouslaskuri' },
  'business-calendar': { en: 'Business Calendar', fi: 'Vuosikello' },
  'price-list-builder': { en: 'Price List Builder', fi: 'Hinnastotyökalu' },
  'equipment-checkout': { en: 'Equipment Checkout', fi: 'Lainausrekisteri' },
  'handover-log': { en: 'Handover Log', fi: 'Vuoronvaihto' },
  'cashflow-planner': { en: 'Cashflow Planner', fi: 'Kassavirtasuunnittelu' },
  'staff-manager': { en: 'Staff Manager', fi: 'Henkilöstö' },
  timesheet: { en: 'Timesheet', fi: 'Tuntikirjaus' },
  'expense-calculator': { en: 'Expense Calculator', fi: 'Kululaskuri' },
  'csv-excel-toolbox': { en: 'CSV and Excel Toolbox', fi: 'CSV- ja Excel-työkalut' },
  'stock-counter': { en: 'Stock Counter', fi: 'Inventaariolaskuri' },
  'mileage-tracker': { en: 'Mileage Tracker', fi: 'Ajopäiväkirja' },
  'customer-management': { en: 'Customer Management', fi: 'Asiakkuudenhallinta' },
  'project-management': { en: 'Project Management', fi: 'Projektinhallinta' },
  invoicing: { en: 'Invoicing', fi: 'Laskutus' },
};

/** Whether the id is one of the JSP-IT apps. */
export const isKnownApp = (app: string): boolean => Object.hasOwn(APP_NAMES, app);

/**
 * The name shown for an app: the JSP-IT app's name in the language, else `fallback` (the name another app gave, or
 * the id itself).
 */
export function appName(app: string, lang: Language, fallback: string = app): string {
  return isKnownApp(app) ? APP_NAMES[app]![lang] : fallback;
}
