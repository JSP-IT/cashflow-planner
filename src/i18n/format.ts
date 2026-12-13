// Dates and periods as text. Month names are spelled out here rather than taken from the browser, so every browser
// and the tests show the same text.

import { ymd } from '../domain/dates';
import type { Granularity, Language } from '../domain/types';

const MONTHS: Record<Language, string[]> = {
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  fi: ['tammikuu', 'helmikuu', 'maaliskuu', 'huhtikuu', 'toukokuu', 'kesäkuu', 'heinäkuu', 'elokuu', 'syyskuu', 'lokakuu', 'marraskuu', 'joulukuu'],
};

const SHORT_MONTHS: Record<Language, string[]> = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  fi: ['tammi', 'helmi', 'maalis', 'huhti', 'touko', 'kesä', 'heinä', 'elo', 'syys', 'loka', 'marras', 'joulu'],
};

const WEEKDAYS: Record<Language, string[]> = {
  en: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
  fi: ['maanantai', 'tiistai', 'keskiviikko', 'torstai', 'perjantai', 'lauantai', 'sunnuntai'],
};

/** "9.12.2026" or "9 Dec 2026". */
export function formatDate(iso: string, language: Language): string {
  if (!iso) return '';
  const { year, month, day } = ymd(iso);
  return language === 'fi' ? `${day}.${month}.${year}` : `${day} ${SHORT_MONTHS.en[month - 1]} ${year}`;
}

/** A moment in the browser's time zone: "9.12.2026 klo 14.05" or "9 Dec 2026 at 14:05". */
export function formatDateTime(isoTime: string, language: Language): string {
  const d = new Date(isoTime);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = formatDate(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, language);
  return language === 'fi' ? `${date} klo ${d.getHours()}.${pad(d.getMinutes())}` : `${date} at ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "9.12." or "9 Dec". */
export function formatShortDate(iso: string, language: Language): string {
  const { month, day } = ymd(iso);
  return language === 'fi' ? `${day}.${month}.` : `${day} ${SHORT_MONTHS.en[month - 1]}`;
}

export function monthName(month: number, language: Language): string {
  return MONTHS[language][month - 1]!;
}

export function weekdayName(isoWeekday: number, language: Language): string {
  return WEEKDAYS[language][isoWeekday - 1]!;
}

interface PeriodLike {
  year: number;
  number: number;
}

/** "December 2026" / "joulukuu 2026", or "Week 50, 2026" / "Viikko 50/2026". */
export function periodLabel(p: PeriodLike, granularity: Granularity, language: Language): string {
  if (granularity === 'month') {
    const name = MONTHS[language][p.number - 1]!;
    return `${language === 'fi' ? name[0]!.toUpperCase() + name.slice(1) : name} ${p.year}`;
  }
  return language === 'fi' ? `Viikko ${p.number}/${p.year}` : `Week ${p.number}, ${p.year}`;
}

/** "Dec 26" / "joulu 26", or "W50" / "vk 50": for chart axes. */
export function shortPeriodLabel(p: PeriodLike, granularity: Granularity, language: Language): string {
  if (granularity === 'month') return `${SHORT_MONTHS[language][p.number - 1]} ${String(p.year).slice(2)}`;
  return language === 'fi' ? `vk ${p.number}` : `W${p.number}`;
}
