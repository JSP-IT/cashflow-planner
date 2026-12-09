# Backup format

**Settings → Export backup (JSON)** saves the whole plan in one UTF-8 JSON file, `cashflow-backup-YYYY-MM-DD.json`.
**Settings → Restore from backup** replaces all data in the browser with a backup, after checking it completely.
The same file moves a plan to another browser or device, and a later version with a server mode reads the same
files.

## Structure

```json
{
  "format": "cashflow-planner-backup",
  "version": 1,
  "app": "cashflow-planner",
  "exportedAt": "2026-12-09T10:15:00.000Z",
  "settings": { … },
  "categories": [ … ],
  "scenarios": [ … ],
  "items": [ … ],
  "actuals": [ … ]
}
```

| Field | Contents |
|---|---|
| `format` | Always `cashflow-planner-backup`. Any other file is refused. |
| `version` | The format version, currently `1`. A newer version is refused with a request to update the application. |
| `app`, `exportedAt` | The application and the time of the export (ISO 8601, UTC). Informative. |

**Money** is always an integer number of cents (`2150.00` € is `215000`), **percentages** are integers in hundredths
of a percent (−15 % is `-1500`), and **dates** are ISO dates (`2026-12-31`) from 2000 to 2099.

### Records

Every category, scenario, planned payment and actual payment has:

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

## Restoring

- The file must be valid JSON and at most 20 MB.
- **Every field is checked**: types, lengths, ranges, dates, enumerations, unique ids, and references (categories,
  scenarios, excluded items, the scenario in use, the base plan). Text may not contain control characters other than
  line breaks and tabs in notes and descriptions.
- When anything is wrong, the whole file is refused with the path of the first problem (for example
  `items[12].recurrence.interval`) and **nothing changes**.
- Unknown fields are ignored and dropped.
- After you confirm, the data is written in one IndexedDB transaction: all of it, or none of it.

A complete example: [samples/sample-backup.json](../samples/sample-backup.json) (the example company).
