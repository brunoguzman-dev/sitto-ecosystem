import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';

export interface ParsedBankCsvLine {
  date: string;
  reference: string;
  memo: string;
  debit: number;
  credit: number;
  opCode: string;
}

export interface BankLedgerCandidate {
  id: string | number;
  date: string;
  reference: string;
  netAmount: number;
  label: string;
}

export interface BankCsvMatchResult {
  line: ParsedBankCsvLine;
  matchedLedgerId: string | number | null;
  matchReason: 'EXACT_REF_AND_AMOUNT' | 'AMOUNT_AND_DATE_WINDOW' | 'UNMATCHED';
}

export interface BankCsvMatchReport {
  matchedCount: number;
  unmatchedCount: number;
  results: BankCsvMatchResult[];
}

function normalizeHeader(h: string): string {
  return h
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function parseLocalizedNumber(raw: string | undefined): number {
  if (!raw) return 0;
  let cleaned = raw.trim().replace(/\s/g, '').replace(/gs\.?/gi, '');
  if (!cleaned) return 0;

  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');

  if (hasComma && hasDot) {
    // Formato es-PY: 1.450.000,50
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      // Formato en-US: 1,450,000.50
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (hasComma) {
    cleaned = cleaned.replace(',', '.');
  } else if (hasDot) {
    // Si tiene punto seguido de exactamente 3 dígitos al final (ej. 1.450.000), es separador de miles PY
    if (/^-?\d{1,3}(\.\d{3})+$/.test(cleaned)) {
      cleaned = cleaned.replace(/\./g, '');
    }
  }

  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeCsvDate(raw: string | undefined): string | null {
  if (!raw) return null;
  const val = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(val)) return val;

  const dmy = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/.exec(val);
  if (dmy) {
    const dd = dmy[1].padStart(2, '0');
    const mm = dmy[2].padStart(2, '0');
    const yyyy = dmy[3];
    return `${yyyy}-${mm}-${dd}`;
  }

  return null;
}

function splitCsvRow(row: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;

  for (let i = 0; i < row.length; i++) {
    const ch = row[i];
    if (ch === '"') {
      if (inQuotes && row[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  out.push(cur.trim());
  return out;
}

export function parseParaguayBankStatementCsv(csvText: string): ParsedBankCsvLine[] {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) return [];

  const headerLine = lines[0];
  const delimiter =
    (headerLine.match(/;/g)?.length ?? 0) > (headerLine.match(/,/g)?.length ?? 0)
      ? ';'
      : ',';
  const headers = splitCsvRow(headerLine, delimiter).map(normalizeHeader);

  const findIdx = (aliases: string[]): number =>
    headers.findIndex((h) => aliases.includes(h));

  const idxDate = findIdx(['date', 'fecha', 'fechamovimiento', 'fechavalor']);
  const idxRef = findIdx(['reference', 'referencia', 'comprobante', 'nrocomprobante', 'ref', 'sipap']);
  const idxMemo = findIdx(['memo', 'concepto', 'descripcion', 'detalle', 'glosa']);
  const idxDebit = findIdx(['debit', 'debito', 'egreso', 'salida', 'cargo']);
  const idxCredit = findIdx(['credit', 'credito', 'ingreso', 'entrada', 'abono']);
  const idxAmount = findIdx(['amount', 'importe', 'monto', 'valor']);
  const idxOpCode = findIdx(['opcode', 'codigo', 'tipo', 'operacion']);

  if (idxDate < 0) return [];

  const out: ParsedBankCsvLine[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvRow(lines[i], delimiter);
    const date = normalizeCsvDate(cols[idxDate]);
    if (!date) continue;

    let debit = 0;
    let credit = 0;

    if (idxDebit >= 0 || idxCredit >= 0) {
      debit = Math.abs(parseLocalizedNumber(idxDebit >= 0 ? cols[idxDebit] : '0'));
      credit = Math.abs(parseLocalizedNumber(idxCredit >= 0 ? cols[idxCredit] : '0'));
    } else if (idxAmount >= 0) {
      const signed = parseLocalizedNumber(cols[idxAmount]);
      if (signed < 0) debit = Math.abs(signed);
      else credit = signed;
    }

    if (debit === 0 && credit === 0) continue;

    const memo = idxMemo >= 0 ? (cols[idxMemo] ?? '').replace(/,/g, ' ').trim() : 'Movimiento bancario';
    const reference =
      idxRef >= 0 && cols[idxRef] ? cols[idxRef].replace(/,/g, ' ').trim() : `ROW-${i}`;
    const opCode =
      idxOpCode >= 0 && cols[idxOpCode]
        ? cols[idxOpCode].trim().toUpperCase()
        : memo.toUpperCase().includes('COMISION') || memo.toUpperCase().includes('MANTENIMIENTO')
          ? 'BANK_FEE'
          : credit > 0
            ? 'SIPAP_IN'
            : 'SIPAP_OUT';

    out.push({
      date,
      reference,
      memo,
      debit: Number(ErpDecimal.from(String(debit), 4).round(2).toFixed(2)),
      credit: Number(ErpDecimal.from(String(credit), 4).round(2).toFixed(2)),
      opCode,
    });
  }

  return out;
}

export function serializeParsedBankLinesToCanonicalCsv(
  lines: readonly ParsedBankCsvLine[]
): string {
  const header = 'date,reference,memo,debit,credit,opCode';
  const rows = lines.map(
    (l) =>
      `${l.date},${l.reference.replace(/,/g, ' ')},${l.memo.replace(/,/g, ' ')},${l.debit},${l.credit},${l.opCode}`
  );
  return [header, ...rows].join('\n');
}

function diffDays(a: string, b: string): number {
  const da = new Date(a).getTime();
  const db = new Date(b).getTime();
  if (Number.isNaN(da) || Number.isNaN(db)) return 9999;
  return Math.abs(da - db) / (1000 * 60 * 60 * 24);
}

export function matchBankCsvLinesWithLedger(
  csvLines: readonly ParsedBankCsvLine[],
  ledgerItems: readonly BankLedgerCandidate[],
  toleranceDays = 3
): BankCsvMatchReport {
  const usedIds = new Set<string | number>();
  let matchedCount = 0;

  const results: BankCsvMatchResult[] = csvLines.map((line) => {
    const netDec = ErpDecimal.from(String(line.credit), 4)
      .sub(ErpDecimal.from(String(line.debit), 4))
      .round(2);
    const normRef = line.reference.trim().toLowerCase();
    const withinCent = (itemNetAmount: number) => {
      const itemDec = ErpDecimal.from(String(itemNetAmount), 4).round(2);
      const diff = itemDec.sub(netDec);
      const absDiff = diff.lt(0) ? diff.mul('-1', 2) : diff;
      return absDiff.lt('0.01');
    };

    const exact = ledgerItems.find(
      (item) =>
        !usedIds.has(item.id) &&
        withinCent(item.netAmount) &&
        normRef.length > 0 &&
        item.reference.trim().toLowerCase() === normRef
    );
    if (exact) {
      usedIds.add(exact.id);
      matchedCount += 1;
      return {
        line,
        matchedLedgerId: exact.id,
        matchReason: 'EXACT_REF_AND_AMOUNT',
      };
    }

    const byWindow = ledgerItems.find(
      (item) =>
        !usedIds.has(item.id) &&
        withinCent(item.netAmount) &&
        diffDays(item.date, line.date) <= toleranceDays
    );
    if (byWindow) {
      usedIds.add(byWindow.id);
      matchedCount += 1;
      return {
        line,
        matchedLedgerId: byWindow.id,
        matchReason: 'AMOUNT_AND_DATE_WINDOW',
      };
    }

    return {
      line,
      matchedLedgerId: null,
      matchReason: 'UNMATCHED',
    };
  });

  return {
    matchedCount,
    unmatchedCount: csvLines.length - matchedCount,
    results,
  };
}
