# Backup format

**Settings → Export backup (JSON)** saves the whole plan in one UTF-8 JSON file, `cashflow-backup-YYYY-MM-DD.json`.
**Settings → Restore from backup** replaces all data in the browser with a backup, after checking it completely.
The same file moves a plan to another browser or device, or from a browser to server mode. In server mode everyone
who may sign in exports the shared plan in this format (`GET /api/backup`), and administrators restore it
(`POST /api/backup`), which replaces the shared plan for everyone.

## Structure

```json
{
  "format": "cashflow-planner-backup",
  "formatVersion": 1,
  "version": 1,
  "app": "cashflow-planner",
  "exportedAt": "2026-12-09T10:15:00.000Z",
  "settings": { … },
  "categories": [ … ],
  "scenarios": [ … ],
  "items": [ … ],
  "actuals": [ … ],
  "links": [ … ]
}
```

| Field | Contents |
|---|---|
| `format` | Always `cashflow-planner-backup`. Any other file is refused. |
| `formatVersion` | The format version, currently `1`, under the name that the [JSP-IT interoperability standard](https://github.com/JSP-IT-Solutions-Group/.github/blob/main/docs/interoperability/README.md#versioned-json-documents) uses for every export. Written since 0.1.1. |
| `version` | The same format version under its original name, always equal to `formatVersion`. Written so that version 0.1.0 can still read new backups. |

Reading uses `formatVersion` when it is there and `version` otherwise, so backups of 0.1.0, which have only `version`,
are read as before. A newer format version than the application knows is refused with a request to update the
application; the version grows only with an incompatible change.
| `app`, `exportedAt` | The application and the time of the export (ISO 8601, UTC). Informative. |

**Money** is always an integer number of cents (`2150.00` € is `215000`), **percentages** are integers in hundredths
of a percent (−15 % is `-1500`), and **dates** are ISO dates (`2026-12-31`) from 2000 to 2099.

### Records

Every category, scenario, planned payment, actual payment and choice for another app's record has:

| Field | Contents |
|---|---|
| `id` | A unique identifier: 1–64 letters, digits, `-` or `_`. The base plan's id is `base`. |
| `version` | 1 when created, increased by one with every change. |
| `createdAt`, `updatedAt` | ISO 8601 timestamps. |

### `settings`

| Field | Contents |
|---|---|
| `version`, `updatedAt` | As for records. |
| `language` | `fi` or `en`. |
| `currency` | `EUR`, `SEK`, `NOK`, `DKK`, `USD` or `GBP`. |
| `companyName` | At most 120 characters. |
| `openingBalance` | Cents, −10,000,000,000 to 10,000,000,000 (±100 million). |
| `openingDate` | The first day of the forecast. |
| `horizonMonths` | 1–36. |
| `minimumBalance` | Cents, 0 to 10,000,000,000. |
| `actualsThrough` | The date through which actual payments are recorded, or `""`. |
| `activeScenarioId` | The id of the scenario in use. |
| `granularity` | `month` or `week`. |

### `categories[]`

`name` (1–120 characters) and `direction` (`in` or `out`). At most 100.

### `scenarios[]`

| Field | Contents |
|---|---|
| `name`, `description` | 1–120 and 0–500 characters. |
| `color` | Chart colour, 0–7. |
| `incomeChange`, `expenseChange` | −10000 to 10000 (−100 % to +100 %). |
| `incomeDelayDays`, `expenseDelayDays` | 0–365. |
| `excludedItemIds` | Ids of planned payments (shared by all scenarios) that the scenario leaves out. |

The scenario with the id `base` must exist and have no changes. At most 20 scenarios.

### `items[]` (planned payments)

| Field | Contents |
|---|---|
| `name` | 1–120 characters. |
| `direction` | `in` (income) or `out` (payment). |
| `amount` | Cents, 0 to 10,000,000,000. |
| `date` | The first (or only) payment date. |
| `recurrence.frequency` | `once`, `weekly`, `monthly` or `yearly`. |
| `recurrence.interval` | 1–99: every *n* weeks, months or years. |
| `recurrence.until` | The last possible scheduled date, not before `date`, or `""`. |
| `recurrence.count` | The number of payments, 1–9999, or 0 for no limit. |
| `recurrence.weekend` | `none`, `previous` (Friday before) or `next` (Monday after). |
| `categoryId` | A category id or `null`. |
| `scenarioId` | `null` (part of every scenario) or the id of the only scenario the item belongs to. |
| `notes` | At most 1,000 characters. |
| `source` | `manual`, `csv`, `expense-calculator`, `quotation-calculator` or `sample`. |
| `sourceRef` | The source's own reference (for example a quotation number), at most 120 characters, or `""`. |

At most 2,000.

### `actuals[]` (actual payments)

`date`, `name`, `direction`, `amount`, `categoryId`, `notes`, `source` and `sourceRef`, with the same rules as
planned payments. At most 20,000.

An entry that is a payment recorded in another Business Suite app (since 0.8.0, see
[calculations.md](calculations.md#payments-recorded-in-invoicing)) has `payment` too, and its `source` is `suite` when it was
added from there. Versions before 0.8.0 ignore `payment`, but refuse a backup with the source `suite`.

| Field of `payment` | Contents |
|---|---|
| `app` | The other app's id, as in `links[]` (`invoicing`). |
| `id` | The payment in that app, 1–80 letters, digits, `_`, `.`, `:` or `-`. At most one entry per `app` and `id`. |
| `source` | The record that was paid, in the same form (`invoice:31`). |
| `date` | The day of the payment there. The entry's own `date` can differ. |

### `links[]` (choices for the records of other apps)

Since 0.5.0. In server mode the forecast can show the expected payments of other Business Suite apps (see
[integrations.md](integrations.md#expected-payments-from-other-suite-apps-server-mode)). The payments themselves are
not part of the plan; only what the people of the plan chose for a record is:

| Field | Contents |
|---|---|
| `app` | The other app's id, 1–40 lowercase letters, digits or `-` (`quotation-calculator`). |
| `source` | The record in that app, 1–80 letters, digits, `_`, `.`, `:` or `-` (`quote:41`, `contract:17`). |
| `excluded` | `true` when the record is left out of the forecast. When `source` is a payment (`payment:…`): it was chosen not to be added to the actual payments. |
| `probability` | The win probability set for a sent quotation, a whole number 0–100, or `null` for none. |
| `countInFull` | `true` when the record is counted in full although invoices, or a contract made from it, have its money (see [calculations.md](calculations.md#one-sale-once)). Missing when it is not chosen; `false` is read as missing. Since 0.7.0; older versions ignore it. |

At most one choice per `app` and `source`, and at most 5,000. A backup without `links` (written before 0.5.0) is read
as having none. Local mode keeps the choices that a restored backup brings, but has no lines from other apps to use
them on.

## Restoring

- The file must be valid JSON and at most 20 MB.
- **Every field is checked**: types, lengths, ranges, dates, enumerations, unique ids, and references (categories,
  scenarios, excluded items, the scenario in use, the base plan). Text may not contain control characters other than
  line breaks and tabs in notes and descriptions.
- When anything is wrong, the whole file is refused with the path of the first problem (for example
  `items[12].recurrence.interval`) and **nothing changes**.
- Unknown fields are ignored and dropped.
- After you confirm, the data is written in one IndexedDB transaction: all of it, or none of it.

In server mode the server checks the file with the same code and writes it in one database transaction. The
records keep their ids and get a new version, higher than the one stored, so that pages still open on the old plan
see the change. The **personal settings** in the file (`language`, `activeScenarioId` and `granularity`) are not
shared: they become the settings of the administrator's browser, and a backup exported in server mode has the
settings of the browser that exported it. The suite export of server mode (`cashflow-planner-suite-export`, see the
README) holds the same `data` without the personal settings.

A complete example: [samples/sample-backup.json](../samples/sample-backup.json) (the example company).
