// The data model, the forecast and the backup validation, shared with the web client: the server checks every change
// exactly as the client's backup restore checks a backup file, and the suite endpoints use the client's forecast. The
// demo data is the client's example company.
export { APP_NAMES, appName, isKnownApp } from '../../src/domain/app-names.ts';
export { addDays, isIsoDate, isPlanDate, localIsoDate } from '../../src/domain/dates.ts';
export { baseScenario, defaultCategories, defaultSettings, personalSettings, sharedSettings } from '../../src/domain/defaults.ts';
export { APP_ID_PATTERN, ID_PATTERN, SUITE_ID_PATTERN } from '../../src/domain/ids.ts';
export { formatMoney } from '../../src/domain/money.ts';
export { sampleData } from '../../src/domain/samples.ts';
export { BASE_SCENARIO_ID, LIMITS, LANGUAGES, PERSONAL_SETTINGS } from '../../src/domain/types.ts';
export type { Actual, AppData, Category, CurrencyCode, Language, PersonalSettings, PlannedItem, Scenario, Settings, SharedSettings, SourceLink } from '../../src/domain/types.ts';
export { buildForecast, horizonOf, type Flow, type Forecast } from '../../src/forecast/forecast.ts';
export { inForecast } from '../../src/forecast/linked.ts';
export type { LinkedAnswer, LinkedCover, LinkedItem, LinkedSource, LinkedState } from '../../src/forecast/linked.ts';
export type { ReceivedAnswer, ReceivedPayment } from '../../src/forecast/received.ts';
export {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  BackupError,
  MAX_BACKUP_BYTES,
  RECORD_READERS,
  backupFileName,
  createBackup,
  isPlainBase,
  parseBackup,
  readBackup,
  readSettings,
} from '../../src/io/backup.ts';
