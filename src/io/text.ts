// Text helpers without browser APIs, shared with the server.

/** The byte order mark that spreadsheet programs need to read a CSV file as UTF-8. */
export const BOM = String.fromCharCode(0xfeff);

export function stripBom(text: string): string {
  return text.startsWith(BOM) ? text.slice(1) : text;
}
