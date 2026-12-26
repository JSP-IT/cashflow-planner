// Example data for JSP-IT Business Suite (POST, DELETE and GET /api/suite/demo): the plan of the app's own example
// company, a small renovation business ("Rantakadun Remontti Oy", "Harbour Lane Renovations Ltd"), with planned
// payments, three scenarios and two months of actual payments, made by a few example people and by the administrator
// who asked for it, with changes earlier today so that the dashboard's feed has something to show.
//
// Every record the demo adds is marked (records.demo, users.demo), so that it can be removed again without touching
// real data. The default categories and the base plan are shared with the organisation's own plan and are not added
// twice; those that still have their default names in another language (the plan was started in that language) are
// given the names in the example's language, so that the example reads in one language. The plan settings are filled in only while they are still the defaults of a new plan; their earlier data is
// kept in records.demo_original and put back on removal, unless someone has changed them since. Demo people have no
// single sign-on subject, an address under the reserved .invalid domain, and are deactivated: nobody can sign in as
// them or be linked to them.
import type { Db } from '../db/database.ts';
import { transaction } from '../db/database.ts';
import { HttpError } from '../http.ts';
import type { Role } from '../auth/sessions.ts';
import {
  BASE_SCENARIO_ID,
  baseScenario,
  defaultCategories,
  LANGUAGES,
  LIMITS,
  sampleData,
  sharedSettings,
  type Category,
  type Language,
  type Scenario,
  type SharedSettings,
} from '../shared.ts';
import { addDays, dateInZone, instantInZone, startOfDayInZone } from './dates.ts';
import { SETTINGS_ID } from './records.ts';

export interface DemoStatus {
  present: boolean;
  /** The number of demo records stored: payments, scenarios, categories, people and filled-in settings. */
  items: number;
}

/** Who did something in the demo data: the administrator who asked for it, or one of the example people. */
type Who = 'me' | 'maija' | 'juha' | 'anna';

const PEOPLE: { key: Exclude<Who, 'me'>; name: string; email: string; role: Role }[] = [
  { key: 'maija', name: 'Maija Virtanen', email: 'maija.virtanen@demo.invalid', role: 'editor' },
  { key: 'juha', name: 'Juha Nieminen', email: 'juha.nieminen@demo.invalid', role: 'editor' },
  { key: 'anna', name: 'Anna Mäkinen', email: 'anna.makinen@demo.invalid', role: 'admin' },
];

/** The suite's example company, the same as in the other apps, in the place of the plan's own example company. */
const COMPANY: Record<Language, string> = { fi: 'Esimerkki Oy', en: 'Example Ltd' };
/** A payment of one of its customers, in the place of a customer that the other apps do not know. */
const STAIRWELL: Record<Language, { name: string; notes: string }> = {
  fi: { name: 'Pukuhuoneiden remontti, Kuntosali Voimala Oy', notes: 'Maksuehto 14 pv.' },
  en: { name: 'Changing room renovation, Voimala Gym Ltd', notes: 'Payment term 14 days.' },
};

/** When and by whom: `day` days before today (0 is today) at a wall-clock time in the requested time zone. */
interface Stamp {
  day: number;
  time: string;
  by: Who;
}

interface History {
  created: Stamp;
  changed?: Stamp;
  version: number;
}

/** Anna set the plan up two months ago, when the plan starts. */
const SETTINGS_HISTORY: History = { created: { day: 62, time: '09:00', by: 'anna' }, changed: { day: 33, time: '10:40', by: 'anna' }, version: 3 };
const CATEGORY_HISTORY: History = { created: { day: 62, time: '09:00', by: 'anna' }, version: 1 };

/** The planned payments by the example's own key (sourceRef); the others were entered when the plan was set up. */
const ITEM_HISTORY: Record<string, History> = {
  stairwell: { created: { day: 24, time: '14:05', by: 'maija' }, changed: { day: 0, time: '09:20', by: 'maija' }, version: 2 },
  facade1: { created: { day: 12, time: '11:30', by: 'me' }, version: 1 },
  facade2: { created: { day: 12, time: '11:32', by: 'me' }, version: 1 },
  materials: { created: { day: 61, time: '13:15', by: 'juha' }, changed: { day: 0, time: '08:45', by: 'juha' }, version: 3 },
  holiday: { created: { day: 40, time: '15:00', by: 'anna' }, version: 1 },
  vandown: { created: { day: 5, time: '16:10', by: 'me' }, changed: { day: 0, time: '10:05', by: 'me' }, version: 2 },
  vanloan: { created: { day: 5, time: '16:12', by: 'me' }, version: 1 },
};
const ITEM_DEFAULT: History = { created: { day: 61, time: '10:30', by: 'anna' }, version: 1 };

/** Scenarios by their position in the example (after the base plan): late payers, quiet sales, the new van. */
const SCENARIO_HISTORY: History[] = [
  { created: { day: 30, time: '12:20', by: 'anna' }, version: 1 },
  { created: { day: 30, time: '12:35', by: 'anna' }, changed: { day: 2, time: '15:50', by: 'maija' }, version: 2 },
  { created: { day: 5, time: '16:00', by: 'me' }, changed: { day: 0, time: '10:05', by: 'me' }, version: 3 },
];

/** Juha records the actual payments from the bank statement: the month before last a month ago, last month today. */
const ACTUALS_EARLIER: History = { created: { day: 30, time: '13:00', by: 'juha' }, version: 1 };
const ACTUALS_LAST_MONTH: History = { created: { day: 0, time: '08:30', by: 'juha' }, version: 1 };

interface Marked {
  demo: number;
  demo_original: string | null;
  data: string;
  version: number;
}

/** Whether there is demo data, and how many demo records. */
export function demoStatus(db: Db): DemoStatus {
  const { n } = db.prepare('SELECT (SELECT COUNT(*) FROM records WHERE demo = 1) + (SELECT COUNT(*) FROM users WHERE demo = 1) AS n').get() as { n: number };
  return { present: n > 0, items: n };
}

/** Plan settings as a new plan has them: no company name, no money, no buffer, no actual payments. */
function isDefaultSettings(s: SharedSettings): boolean {
  return s.companyName === '' && s.openingBalance === 0 && s.minimumBalance === 0 && s.actualsThrough === '' && s.horizonMonths === 12;
}

/**
 * Gives the default categories and the base plan their names in `lang` when they still have the default names of
 * another language. They stay the organisation's own records; the change is the app's own, so it is nobody's activity
 * in the dashboard's feed, and its new version tells the clients to load them again.
 */
export function translateDefaults(db: Db, lang: Language, now: Date): void {
  const ts = now.toISOString();
  const others = LANGUAGES.filter((l) => l !== lang);
  const rows = (kind: string) => db.prepare('SELECT id, data, version FROM records WHERE kind = ?').all(kind) as { id: string; data: string; version: number }[];
  const write = db.prepare('UPDATE records SET data = ?, version = ?, updated_at = ?, updated_by = NULL WHERE kind = ? AND id = ?');
  const rename = (kind: string, row: { id: string; version: number }, data: object) => {
    const version = row.version + 1;
    write.run(JSON.stringify({ ...data, version, updatedAt: ts }), version, ts, kind, row.id);
  };

  const wanted = new Map(defaultCategories(lang).map((c) => [c.id, c]));
  const otherNames = others.map((l) => new Map(defaultCategories(l).map((c) => [c.id, c.name])));
  for (const row of rows('categories')) {
    const target = wanted.get(row.id);
    const category = JSON.parse(row.data) as Category;
    if (!target || category.name === target.name || category.direction !== target.direction) continue;
    if (otherNames.some((names) => names.get(row.id) === category.name)) rename('categories', row, { ...category, name: target.name });
  }

  const base = rows('scenarios').find((r) => r.id === BASE_SCENARIO_ID);
  if (!base) return;
  const scenario = JSON.parse(base.data) as Scenario;
  const { name, description } = baseScenario(lang);
  if (scenario.name === name && scenario.description === description) return;
  const isDefault = others.some((l) => {
    const other = baseScenario(l);
    return scenario.name === other.name && scenario.description === other.description;
  });
  if (isDefault) rename('scenarios', base, { ...scenario, name, description });
}

/**
 * Removes every demo record and nothing else, as the app's own pages would: a real scenario that leaves out a demo
 * payment no longer does, and a demo category or scenario that real payments use is kept as the organisation's own.
 * Settings that the demo filled in get their earlier data back, unless someone has changed them since (then they are
 * the organisation's own). `userId` is the administrator who removes the data.
 */
export function removeDemo(db: Db, userId: number, now: Date): void {
  const ts = now.toISOString();
  transaction(db, () => {
    /** Writes a record's new data with the next version, as the organisation's own. */
    const update = (kind: string, id: string, data: object, version: number) =>
      db
        .prepare('UPDATE records SET data = ?, version = ?, updated_at = ?, updated_by = ?, demo = 0, demo_original = NULL WHERE kind = ? AND id = ?')
        .run(JSON.stringify({ ...data, version: version + 1, updatedAt: ts }), version + 1, ts, userId, kind, id);

    const settings = db.prepare('SELECT demo, demo_original, data, version FROM records WHERE kind = ? AND id = ?').get('settings', SETTINGS_ID) as Marked | undefined;
    if (settings?.demo) update('settings', SETTINGS_ID, JSON.parse(settings.demo_original ?? settings.data) as object, settings.version);

    // Demo categories and scenarios that real payments use stay, as the organisation's own.
    db.prepare(
      `UPDATE records SET demo = 0 WHERE demo = 1 AND kind = 'categories' AND id IN (
         SELECT json_extract(data, '$.categoryId') FROM records WHERE demo = 0 AND kind IN ('items', 'actuals'))`,
    ).run();
    db.prepare(
      `UPDATE records SET demo = 0 WHERE demo = 1 AND kind = 'scenarios' AND id IN (
         SELECT json_extract(data, '$.scenarioId') FROM records WHERE demo = 0 AND kind = 'items')`,
    ).run();

    // The scenarios that stay no longer leave out demo payments.
    const demoItems = new Set((db.prepare("SELECT id FROM records WHERE kind = 'items' AND demo = 1").all() as { id: string }[]).map((r) => r.id));
    if (demoItems.size > 0) {
      const scenarios = db.prepare("SELECT id, data, version FROM records WHERE kind = 'scenarios' AND demo = 0").all() as { id: string; data: string; version: number }[];
      for (const r of scenarios) {
        const scenario = JSON.parse(r.data) as Scenario;
        const kept = scenario.excludedItemIds.filter((id) => !demoItems.has(id));
        if (kept.length !== scenario.excludedItemIds.length) update('scenarios', r.id, { ...scenario, excludedItemIds: kept }, r.version);
      }
    }

    db.prepare("DELETE FROM records WHERE demo = 1 AND kind IN ('categories', 'scenarios', 'items', 'actuals')").run();
    // Real records never name a demo person (they cannot sign in); if one did, the reference is cleared (SET NULL).
    db.prepare('DELETE FROM users WHERE demo = 1').run();
  });
}

/**
 * Replaces any demo data with a fresh set in `lang`, with dates relative to today in `tz`. Runs in one transaction.
 * `userId` is the administrator who asked for it: some changes are theirs.
 */
export function addDemo(db: Db, opts: { userId: number; lang: Language; tz: string; now: Date; ensureDefaults: (lang: Language) => void }): DemoStatus {
  const { userId, lang, tz, now } = opts;
  const nowMs = now.getTime();
  const today = dateInZone(nowMs, tz);
  const dayStart = startOfDayInZone(today, tz);

  /** The instant of a stamp. Times later today than now move into the part of today that has passed, in order. */
  const at = (s: Stamp): string => {
    const ms = instantInZone(addDays(today, -s.day), s.time, tz);
    if (ms <= nowMs) return new Date(ms).toISOString();
    if (s.day > 0) return new Date(nowMs).toISOString();
    const [h = 0, m = 0] = s.time.split(':').map(Number);
    return new Date(dayStart + Math.floor(((nowMs - dayStart) * (h * 60 + m)) / (24 * 60))).toISOString();
  };

  return transaction(db, () => {
    removeDemo(db, userId, now);
    opts.ensureDefaults(lang);
    translateDefaults(db, lang, now);
    const ts = now.toISOString();
    const sample = sampleData(lang, today);
    sample.settings.companyName = COMPANY[lang];
    for (const item of sample.items) if (item.sourceRef === 'stairwell') Object.assign(item, STAIRWELL[lang]);
    const scenarios = sample.scenarios.filter((s) => s.id !== BASE_SCENARIO_ID);
    const existingCategories = new Set((db.prepare("SELECT id FROM records WHERE kind = 'categories'").all() as { id: string }[]).map((r) => r.id));
    const newCategories = sample.categories.filter((c) => !existingCategories.has(c.id));

    const count = (kind: string) => (db.prepare('SELECT COUNT(*) AS n FROM records WHERE kind = ?').get(kind) as { n: number }).n;
    if (
      count('items') + sample.items.length > LIMITS.items ||
      count('actuals') + sample.actuals.length > LIMITS.actuals ||
      count('scenarios') + scenarios.length > LIMITS.scenarios ||
      count('categories') + newCategories.length > LIMITS.categories
    ) {
      throw new HttpError(400, 'There is no room for the demo data: too many payments, scenarios or categories', 'limit');
    }

    // People: the administrator and three example people who cannot sign in.
    const ids: Record<Who, number> = { me: userId, maija: 0, juha: 0, anna: 0 };
    const taken = db.prepare('SELECT 1 FROM users WHERE email = ?');
    const addUser = db.prepare('INSERT INTO users (oidc_subject, email, name, role, disabled, demo, created_at, updated_at) VALUES (NULL, ?, ?, ?, 1, 1, ?, ?)');
    for (const p of PEOPLE) {
      let email = p.email;
      for (let i = 2; taken.get(email); i += 1) email = p.email.replace('@', `${i}@`);
      ids[p.key] = Number(addUser.run(email, p.name, p.role, ts, ts).lastInsertRowid);
    }

    const insert = db.prepare(
      'INSERT INTO records (kind, id, data, version, created_at, created_by, updated_at, updated_by, demo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)',
    );
    /** Stores a demo record with its history: the record's own version and times are the stored ones. */
    const put = (kind: string, record: { id: string }, history: History) => {
      const created = at(history.created);
      const changed = history.changed ? at(history.changed) : created;
      const data = { ...record, version: history.version, createdAt: created, updatedAt: changed };
      insert.run(kind, record.id, JSON.stringify(data), history.version, created, ids[history.created.by], changed, ids[(history.changed ?? history.created).by]);
    };

    // The plan settings, only while nobody has set them: the example's opening balance, buffer and actuals.
    const settingsRow = db.prepare('SELECT data, version FROM records WHERE kind = ? AND id = ?').get('settings', SETTINGS_ID) as { data: string; version: number };
    if (isDefaultSettings(JSON.parse(settingsRow.data) as SharedSettings)) {
      const version = settingsRow.version + 1;
      const changed = at(SETTINGS_HISTORY.changed!);
      db.prepare('UPDATE records SET data = ?, version = ?, updated_at = ?, updated_by = ?, demo = 1, demo_original = data WHERE kind = ? AND id = ?').run(
        JSON.stringify({ ...sharedSettings(sample.settings), version, updatedAt: changed }),
        version,
        changed,
        ids[SETTINGS_HISTORY.changed!.by],
        'settings',
        SETTINGS_ID,
      );
    }

    for (const c of newCategories) put('categories', c, CATEGORY_HISTORY);
    scenarios.forEach((s, i) => put('scenarios', s, SCENARIO_HISTORY[i] ?? ITEM_DEFAULT));
    for (const item of sample.items) put('items', item, ITEM_HISTORY[item.sourceRef] ?? ITEM_DEFAULT);
    const lastMonth = addDays(today.slice(0, 8) + '01', -1).slice(0, 7);
    for (const a of sample.actuals) put('actuals', a, a.date.startsWith(lastMonth) ? ACTUALS_LAST_MONTH : ACTUALS_EARLIER);
    return demoStatus(db);
  });
}
