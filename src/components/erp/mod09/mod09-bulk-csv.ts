'use client';

/**
 * Parsea texto tabular pegado desde Excel/Google Sheets (TAB) o archivos CSV (; o ,).
 * Respeta comillas dobles y omite filas completamente vacías.
 */
export function parseDelimitedRows(rawText: string): string[][] {
  const cleaned = rawText.replace(/^\uFEFF/, '').trim();
  if (!cleaned) return [];

  const firstNonEmptyLine = cleaned.split(/\r?\n/).find((l) => l.trim().length > 0) ?? '';
  let delimiter = ',';
  if (firstNonEmptyLine.includes('\t')) {
    delimiter = '\t';
  } else if (
    (firstNonEmptyLine.match(/;/g)?.length ?? 0) >=
    (firstNonEmptyLine.match(/,/g)?.length ?? 0) &&
    firstNonEmptyLine.includes(';')
  ) {
    delimiter = ';';
  }

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r') {
      if (cleaned[i + 1] === '\n') i += 1;
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);
  return rows;
}

/**
 * Descarga una plantilla CSV UTF-8 con BOM separada por punto y coma para compatibilidad Excel Paraguay.
 */
export function downloadCsvTemplate(
  filename: string,
  headers: string[],
  exampleRows: string[][]
): void {
  const escape = (v: string) => {
    const safe = v.replace(/\r?\n/g, ' ').replace(/"/g, '""');
    return safe.includes(';') || safe.includes('"') ? `"${safe}"` : safe;
  };
  const csv = [
    headers.map(escape).join(';'),
    ...exampleRows.map((r) => r.map(escape).join(';')),
  ].join('\r\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
