// Spreadsheets evaluate a cell starting with one of these as a formula
// (CWE-1236). A leading apostrophe makes Excel, Sheets and LibreOffice treat
// the cell as text.
const formulaTrigger = /^[=+\-@\t\r]/;

function encodeField(value: string) {
  const safe = formulaTrigger.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/**
 * Serializes rows to RFC 4180 CSV. Every field is treated as text, so this is
 * only for exports meant to be opened in a spreadsheet, not round-tripped.
 */
export function toCsv(rows: string[][]) {
  return rows.map((row) => row.map(encodeField).join(",")).join("\r\n");
}

/** The separator the first line uses most: Excel writes semicolons in many locales. */
function detectDelimiter(text: string) {
  const firstLine = text.replace(/"[^"]*"/g, "").split(/[\r\n]/, 1)[0];
  const count = (delimiter: string) => firstLine.split(delimiter).length;
  return [",", ";", "\t"].reduce((best, delimiter) =>
    count(delimiter) > count(best) ? delimiter : best,
  );
}

/**
 * Parses CSV as spreadsheets save it: quoted fields, any line ending, an
 * optional BOM, and commas, semicolons or tabs. Fields are trimmed and blank
 * rows dropped.
 */
export function parseCsv(input: string) {
  // Leading blank lines go, but not a leading tab: it can be an empty field.
  const text = input.replace(/^\uFEFF/, "").replace(/^\s*[\r\n]/, "");
  const delimiter = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  const endField = () => {
    row.push(field.trim());
    field = "";
  };
  const endRow = () => {
    endField();
    if (row.some((value) => value !== "")) {
      rows.push(row);
    }
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') {
        field += char;
      } else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = false;
      }
    } else if (char === '"' && field.trim() === "") {
      field = "";
      quoted = true;
    } else if (char === delimiter) {
      endField();
    } else if (char === "\n" || char === "\r") {
      endRow();
    } else {
      field += char;
    }
  }
  endRow();
  return rows;
}
