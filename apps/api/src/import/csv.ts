/**
 * A CSV reader that handles what a real Ads Manager export contains: a BOM, CRLF
 * line endings, quoted cells with commas or newlines inside, escaped quotes, and
 * a trailing empty line. No dependency, because the format is small and a
 * parser we own can be tested against the exact files we get.
 */
export interface CsvTable {
  headers: string[];
  rows: string[][];
  /** 1-based line number of each row in the original file, for error messages. */
  lineNumbers: number[];
}

export function parseCsv(input: string): CsvTable {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows: string[][] = [];
  const lineNumbers: number[] = [];
  let field = '';
  let row: string[] = [];
  let inQuotes = false;
  let line = 1;
  let rowStartLine = 1;

  const pushField = (): void => {
    row.push(field);
    field = '';
  };
  const pushRow = (): void => {
    pushField();
    const isBlank = row.length === 1 && row[0]?.trim() === '';
    if (!isBlank) {
      rows.push(row);
      lineNumbers.push(rowStartLine);
    }
    row = [];
    rowStartLine = line + 1;
  };

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index] as string;
    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        if (char === '\n') line += 1;
        field += char;
      }
      continue;
    }
    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      pushField();
    } else if (char === '\r') {
      // swallow, the \n that follows ends the row
    } else if (char === '\n') {
      pushRow();
      line += 1;
    } else {
      field += char;
    }
  }
  if (field.length > 0 || row.length > 0) pushRow();

  const headers = (rows.shift() ?? []).map((header) => header.trim());
  lineNumbers.shift();
  return { headers, rows, lineNumbers };
}
