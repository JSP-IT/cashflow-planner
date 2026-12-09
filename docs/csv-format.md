# CSV formats

Cashflow Planner reads and writes three kinds of CSV file: **planned payments**, **actual payments** and the
**forecast**. The formats for Expense Calculator are in [integrations.md](integrations.md).

## Reading CSV files

- The first line names the columns. The order does not matter, and English and Finnish names are recognised, with
  or without accents and in any case (`Päivä`, `paiva` and `PÄIVÄ` are the same).
- The delimiter (comma, semicolon or tab) is detected from the first line. Quoted fields, doubled quotes and line
  breaks inside quotes (RFC 4180) are handled, with or without a byte order mark and with Windows or Unix line ends.
- Files that are not valid UTF-8 are read as Windows-1252, as older Excel versions save them.
- **Amounts:** `1250`, `1250.50`, `1250,50`, `1 250,50` or `1,250.50`; at most two decimals. An ambiguous value such
  as `1,234` is refused instead of guessed. A leading `-` or `−` makes a signed amount negative.
- **Dates:** `2026-12-31` or the Finnish `31.12.2026`, from 2000 to 2099.
- Every row is checked. Rows with problems are listed with their line number, column and the reason, and skipped;
  nothing is imported until you confirm. You choose whether the imported rows are added to the existing ones or
  replace them.
- Categories are matched by name and direction; new names become new categories.
- A leading apostrophe that protects a formula-like cell (see below) is removed.
- Limits: 2 MB per file and 5,000 rows.

## Writing CSV files

- UTF-8 with a byte order mark and Windows line ends, so spreadsheet programs open Finnish letters correctly.
- **Finnish:** semicolons and decimal commas (`1250,50`). **English:** commas and decimal points (`1250.50`). The
  interface language decides.
- Dates are ISO dates (`2026-12-31`) in both languages.
- Cells that start with `=`, `+`, `-`, `@`, a tab or a carriage return get a leading apostrophe, so that a spreadsheet
  does not run them as a formula. Plain negative numbers (`-1250.50`) are left as they are.
- An exported file imports back unchanged.

## Planned payments

**Plan → Export CSV** / **Import CSV**.

| Column (English) | Finnish | Also accepted | Required | Values |
|---|---|---|---|---|
| Name | Nimi | Description, Selite, Kuvaus | Yes | Text, at most 120 characters |
| Direction | Suunta | Type, Tyyppi | No | `income`, `payment` (also `in`, `out`, `+`, `-`, `tulo`, `meno`, `expense`, `kulu`…). Without a Direction column, a negative amount is a payment and a positive amount is income. |
| Amount | Summa | Sum, Määrä | Yes | Positive with a direction, or signed without one |
| Date | Päivä | First date, Start date, Due date, Päivämäärä, Eräpäivä, Alkaa | Yes | The first (or only) payment date |
| Repeat | Toisto | Frequency, Toistuvuus | No | `once` (default), `weekly`, `monthly`, `quarterly` (monthly every 3), `yearly`; Finnish `kerran`, `viikoittain`, `kuukausittain`, `neljännesvuosittain`, `vuosittain` |
| Every | Välein | Interval | No | 1–99 (default 1): every 2 weeks, every 6 months… |
| Until | Päättyy | End date, Päättymispäivä | No | The last possible payment date |
| Occurrences | Kertoja | Count, Times, Lukumäärä | No | The number of payments, 1–9999 |
| Weekend | Viikonloppu | | No | `none`, `previous weekday`, `next weekday`; Finnish `ei siirtoa`, `edellinen arkipäivä`, `seuraava arkipäivä` |
| Category | Kategoria | | No | A category name |
| Scenario | Skenaario | | No | Empty for all scenarios, or the name of an existing scenario |
| Notes | Muistiinpanot | Lisätiedot | No | Text, at most 1,000 characters |

Example (English):

```csv
Name,Direction,Amount,Date,Repeat,Every,Until,Occurrences,Weekend,Category,Scenario,Notes
Workshop rent,payment,2150.00,2026-10-01,monthly,1,,,none,Rent and premises,,
Salaries,payment,14600.00,2026-10-15,monthly,1,,,previous weekday,Salaries,,
Facade project,income,18000.00,2027-04-15,once,1,,,none,Sales,,First instalment
```

The same in Finnish:

```csv
Nimi;Suunta;Summa;Päivä;Toisto;Välein;Päättyy;Kertoja;Viikonloppu;Kategoria;Skenaario;Muistiinpanot
Verstaan vuokra;meno;2150,00;2026-10-01;kuukausittain;1;;;ei siirtoa;Vuokra ja toimitilat;;
Palkat;meno;14600,00;2026-10-15;kuukausittain;1;;;edellinen arkipäivä;Palkat;;
Julkisivuprojekti;tulo;18000,00;2027-04-15;kerran;1;;;ei siirtoa;Myynti;;1. erä
```

Complete examples: [samples/planned-payments-en.csv](../samples/planned-payments-en.csv) and
[samples/planned-payments-fi.csv](../samples/planned-payments-fi.csv).

## Actual payments

**Actuals → Export CSV** / **Import CSV**. The import also reads most bank statements saved as CSV: it needs a date
and an amount, and uses a description, payee or payer as the name.

| Column (English) | Finnish | Also accepted | Required |
|---|---|---|---|
| Date | Päivä | Booking date, Value date, Payment date, Päivämäärä, Kirjauspäivä, Arvopäivä, Maksupäivä | Yes |
| Name | Nimi | Description, Payee, Payer, Counterparty, Selite, Saaja, Maksaja, Saaja/Maksaja, Kuvaus | No (a row without one is called "Income" or "Payment") |
| Direction | Suunta | Type, Tyyppi | No; without it, negative amounts are payments |
| Amount | Summa | Määrä, Määrä EUR, Amount EUR | Yes |
| Category | Kategoria | | No |
| Notes | Muistiinpanot | Message, Reference, Viesti, Lisätiedot | No |

Bank statements differ: check the preview before you import, and remove the rows you do not want (for example
transfers between your own accounts) in a spreadsheet first.

## Forecast

**Forecast → Export CSV** writes one row per month or week, as shown:

| English | Finnish | Contents |
|---|---|---|
| Period | Jakso | `2026-10` for a month, `2026-W41` for an ISO week |
| Start, End | Alku, Loppu | The first and last day of the period within the forecast |
| Opening balance | Alkusaldo | |
| Income | Tulot | |
| Payments | Menot | |
| Net | Netto | Income − payments |
| Closing balance | Loppusaldo | |
| Lowest balance, Lowest on | Alin saldo, Alin päivä | The lowest end-of-day balance and the first day it occurred |
| Status | Tila | `ok`, `below minimum`, `negative` (`ok`, `alle minimin`, `negatiivinen`) |

The forecast file is for spreadsheets and reports; it is not imported back.
