// Schema migrations, in order. Never change a released migration: add a new one.
// Timestamps are ISO 8601 UTC strings ("YYYY-MM-DDTHH:MM:SS.sssZ"), so they sort as text.

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: '001_initial',
    sql: `
-- People come only through single sign-on: there are no passwords. The provider's subject (unique, nullable as in the
-- suite's integration contract) links a person to a user; name, email and role are updated at every sign-in.
-- Example people of the suite's demo data (demo = 1) can never sign in.
CREATE TABLE users (
  id           INTEGER PRIMARY KEY,
  oidc_subject TEXT    UNIQUE,
  email        TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  name         TEXT    NOT NULL,
  role         TEXT    NOT NULL CHECK (role IN ('viewer', 'editor', 'admin')),
  disabled     INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0, 1)),
  demo         INTEGER NOT NULL DEFAULT 0 CHECK (demo IN (0, 1)),
  created_at   TEXT    NOT NULL,
  updated_at   TEXT    NOT NULL
);

-- Only the SHA-256 hash of a session token is stored, with the provider's ID token for signing out there.
CREATE TABLE sessions (
  token_hash   TEXT PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at   TEXT    NOT NULL,
  last_seen_at TEXT    NOT NULL,
  expires_at   TEXT    NOT NULL,
  id_token     TEXT    NOT NULL DEFAULT ''
);
CREATE INDEX sessions_user ON sessions (user_id);

-- The organisation's cash flow plan, as the JSON records of the backup format: the shared plan settings (one record,
-- id "default", without the personal language, scenario in use and periods), categories, scenarios, planned
-- payments (items) and actual payments. Every change increases the version, which the client sends back with its
-- next change to detect concurrent edits; the record's own "version" field is the same number.
--
-- Example data added for JSP-IT Business Suite (POST /api/suite/demo) is marked (demo = 1), so that it can be removed
-- again without touching real data. Settings that the demo filled in while they were still the defaults keep their
-- earlier data in demo_original, which is put back when the demo data is removed.
CREATE TABLE records (
  kind          TEXT    NOT NULL CHECK (kind IN ('settings', 'categories', 'scenarios', 'items', 'actuals')),
  id            TEXT    NOT NULL,
  data          TEXT    NOT NULL,
  version       INTEGER NOT NULL CHECK (version >= 1),
  created_at    TEXT    NOT NULL,
  created_by    INTEGER REFERENCES users (id) ON DELETE SET NULL,
  updated_at    TEXT    NOT NULL,
  updated_by    INTEGER REFERENCES users (id) ON DELETE SET NULL,
  demo          INTEGER NOT NULL DEFAULT 0 CHECK (demo IN (0, 1)),
  demo_original TEXT,
  PRIMARY KEY (kind, id)
);
CREATE INDEX records_kind_updated ON records (kind, updated_at);
CREATE INDEX records_kind_created ON records (kind, created_at);

-- The last import of a JSP-IT Business Suite export (POST /api/suite/import): the export's id, which GET
-- /api/suite/import gives back as importedFrom. One row at most.
CREATE TABLE suite_import (
  id          INTEGER PRIMARY KEY CHECK (id = 1),
  export_id   TEXT    NOT NULL,
  imported_at TEXT    NOT NULL,
  imported_by INTEGER REFERENCES users (id) ON DELETE SET NULL
);
`,
  },
  {
    version: 2,
    name: '002_session_provider_tokens',
    sql: `
-- The person's own access and refresh tokens from the single sign-on provider, encrypted with a key derived from the
-- session token (which is not stored), for the server's calls to the JSP-IT Business Suite dashboard (the suite bar).
-- Empty for sessions from before this column and when SUITE_URL is not set. Deleted with the session at sign-out.
ALTER TABLE sessions ADD COLUMN provider_tokens TEXT NOT NULL DEFAULT '';
`,
  },
  {
    version: 3,
    name: '003_linked_payments',
    sql: `
-- The plan's choices for the records of other JSP-IT Business Suite apps (left out, win probability) are records of
-- the kind "links". SQLite cannot change a CHECK constraint, so the table is made again with the rows in their order.
CREATE TABLE records_new (
  kind          TEXT    NOT NULL CHECK (kind IN ('settings', 'categories', 'scenarios', 'items', 'actuals', 'links')),
  id            TEXT    NOT NULL,
  data          TEXT    NOT NULL,
  version       INTEGER NOT NULL CHECK (version >= 1),
  created_at    TEXT    NOT NULL,
  created_by    INTEGER REFERENCES users (id) ON DELETE SET NULL,
  updated_at    TEXT    NOT NULL,
  updated_by    INTEGER REFERENCES users (id) ON DELETE SET NULL,
  demo          INTEGER NOT NULL DEFAULT 0 CHECK (demo IN (0, 1)),
  demo_original TEXT,
  PRIMARY KEY (kind, id)
);
INSERT INTO records_new (kind, id, data, version, created_at, created_by, updated_at, updated_by, demo, demo_original)
  SELECT kind, id, data, version, created_at, created_by, updated_at, updated_by, demo, demo_original FROM records ORDER BY rowid;
DROP TABLE records;
ALTER TABLE records_new RENAME TO records;
CREATE INDEX records_kind_updated ON records (kind, updated_at);
CREATE INDEX records_kind_created ON records (kind, created_at);

-- The expected payments that the other apps (SUITE_CASHFLOW_URLS) last gave each person, by the app's internal
-- address, checked: shown with a note and their time when the app cannot be reached. The apps are asked with the
-- person's own token, so what one person may see is never shown to another. Deleted with the person.
CREATE TABLE linked_payments (
  user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  base_url   TEXT    NOT NULL,
  app        TEXT    NOT NULL,
  name       TEXT    NOT NULL,
  currency   TEXT    NOT NULL,
  items      TEXT    NOT NULL,
  fetched_at TEXT    NOT NULL,
  PRIMARY KEY (user_id, base_url)
);
`,
  },
  {
    version: 4,
    name: '004_session_sid',
    sql: `
-- The provider's session (the ID token's sid) that each session comes from, so that signing out of JSP-IT Business Suite
-- ends the right ones (POST /auth/oidc/backchannel-logout). Empty for sessions from before this column until the app
-- starts, which fills it from the kept ID token.
ALTER TABLE sessions ADD COLUMN sid TEXT NOT NULL DEFAULT '';
CREATE INDEX sessions_sid ON sessions (sid);
`,
  },
  {
    version: 5,
    name: '005_linked_covers',
    sql: `
-- What an app last told it has taken over from the records of the other apps ("covers": an invoice of a quotation or a
-- contract), checked, as JSON. NULL for an app that does not give covers, and until the app is asked again.
ALTER TABLE linked_payments ADD COLUMN covers TEXT;
`,
  },
];
