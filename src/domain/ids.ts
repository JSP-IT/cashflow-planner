/** A random identifier for stored records. */
export function newId(): string {
  return crypto.randomUUID();
}

/** Identifiers in stored data and backups: letters, digits, "-" and "_", at most 64 characters. */
export const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** The id of a JSP-IT Business Suite app, such as contract-reminder. */
export const APP_ID_PATTERN = /^[a-z0-9-]{1,40}$/;

/** The id of a record or item in another app's suite endpoints, such as contract:17. */
export const SUITE_ID_PATTERN = /^[A-Za-z0-9_.:-]{1,80}$/;

export function nowIso(): string {
  return new Date().toISOString();
}
