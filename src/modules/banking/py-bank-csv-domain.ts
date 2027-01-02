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
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function parseLocalizedNumber(raw: string | undefined): number {
  if (!raw) return 0;
  let cleaned = raw
    .trim()
    .replace(/\s+/g, '')
    .replace(/gs\.?/gi, '')
    .replace(/pyg/gi, '')
    .replace(/usd/gi, '')
    .replace(/\$/g, '');
  if (!cleaned || cleaned === '-') return 0;

  let isNegative = false;
  if (cleaned.startsWith('(') && cleaned.endsWith(')')) {
    isNegative = true;
    cleaned = cleaned.slice(1, -1);
  }
  if (cleaned.endsWith('-')) {
    isNegative = true;
    cleaned = cleaned.slice(0, -1);
  }
  if (cleaned.startsWith('-')) {
    isNegative = true;
    cleaned = cleaned.slice(1);
  } else if (cleaned.startsWith('+')) {
    cleaned = cleaned.slice(1);
  }

  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');

  if (hasComma && hasDot) {
    // Formato es-PY: 1.450.000,50 vs en-US: 1,450,000.50
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (hasComma) {
    // Miles en-US con coma (ej. 1,450,000 o 1,450) vs decimal es-PY (0,500 o 1450000,50)
    if (/^[1-9]\d{0,2}(,\d{3})+$/.test(cleaned)) {
      cleaned = cleaned.replace(/,/g, '');
    } else {
      cleaned = cleaned.replace(',', '.');
    }
  } else if (hasDot) {
    // Miles es-PY (ej. 1.450.000) vs decimal (ej. 0.500)
    if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(cleaned)) {
      cleaned = cleaned.replace(/\./g, '');
    }
  }

  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) return 0;
  return isNegative ? -parsed : parsed;
}

function isValidIsoCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

function normalizeCsvDate(raw: string | undefined): string | null {
  if (!raw) return null;
  const val = raw.trim().replace(/['"]/g, '');
  if (!val) return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(val);
  if (iso) {
    const y = Number(iso[1]);
    const m = Number(iso[2]);
    const d = Number(iso[3]);
    return isValidIsoCalendarDate(y, m, d) ? `${iso[1]}-${iso[2]}-${iso[3]}` : null;
  }

  const dmy = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/.exec(val);
  if (dmy) {
    const ddNum = Number(dmy[1]);
    const mmNum = Number(dmy[2]);
    const yyyy = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    const yyNum = Number(yyyy);
    if (!isValidIsoCalendarDate(yyNum, mmNum, ddNum)) return null;
    const dd = String(ddNum).padStart(2, '0');
    const mm = String(mmNum).padStart(2, '0');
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

const DATE_ALIASES = [
  'date',
  'fecha',
  'fechamovimiento',
  'fechavalor',
  'fechaoperacion',
  'fechacontable',
  'fechatransaccion',
];
const REF_ALIASES = [
  'reference',
  'referencia',
  'comprobante',
  'nrocomprobante',
  'nrodocumento',
  'nrooperacion',
  'documento',
  'ref',
  'sipap',
];
const MEMO_ALIASES = ['memo', 'concepto', 'descripcion', 'detalle', 'glosa', 'observacion'];
const DEBIT_ALIASES = ['debit', 'debito', 'debe', 'egreso', 'salida', 'cargo', 'retiro', 'extraccion'];
const CREDIT_ALIASES = ['credit', 'credito', 'haber', 'ingreso', 'entrada', 'abono', 'deposito', 'acreditacion'];
const AMOUNT_ALIASES = ['amount', 'importe', 'monto', 'valor'];
const OPCODE_ALIASES = ['opcode', 'codigo', 'tipo', 'operacion'];

function detectDelimiterAndHeader(lines: readonly string[]): {
  headerIndex: number;
  delimiter: string;
  headers: string[];
} | null {
  const maxScan = Math.min(lines.length - 1, 15);
  const candidates = [';', ',', '\t', '|'];

  for (let rowIdx = 0; rowIdx < maxScan; rowIdx++) {
    const row = lines[rowIdx];
    const rankedDelims = [...candidates].sort((a, b) => {
      const ca = row.split(a).length;
      const cb = row.split(b).length;
      return cb - ca;
    });

    for (const delim of rankedDelims) {
      const cols = splitCsvRow(row, delim);
      if (cols.length < 3) continue;
      const normalized = cols.map(normalizeHeader);
      const hasDate = normalized.some((h) => DATE_ALIASES.includes(h));
      const hasMoney = normalized.some(
        (h) =>
          DEBIT_ALIASES.includes(h) ||
          CREDIT_ALIASES.includes(h) ||
          AMOUNT_ALIASES.includes(h)
      );
      if (hasDate && hasMoney) {
        return { headerIndex: rowIdx, delimiter: delim, headers: normalized };
      }
    }
  }
  return null;
}

export function parseParaguayBankStatementCsv(
  csvText: string,
  _fallbackDate?: string
): ParsedBankCsvLine[] {
  const lines = csvText
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) return [];

  const detected = detectDelimiterAndHeader(lines);
  if (!detected) return [];

  const { headerIndex, delimiter, headers } = detected;
  const findIdx = (aliases: string[]): number =>
    headers.findIndex((h) => aliases.includes(h));

  const idxDate = findIdx(DATE_ALIASES);
  const idxRef = findIdx(REF_ALIASES);
  const idxMemo = findIdx(MEMO_ALIASES);
  const idxDebit = findIdx(DEBIT_ALIASES);
  const idxCredit = findIdx(CREDIT_ALIASES);
  const idxAmount = findIdx(AMOUNT_ALIASES);
  const idxOpCode = findIdx(OPCODE_ALIASES);

  if (idxDate < 0) return [];

  const out: ParsedBankCsvLine[] = [];
  for (let i = headerIndex + 1; i < lines.length; i++) {
    const cols = splitCsvRow(lines[i], delimiter);
    const rawDateCell = (cols[idxDate] ?? '').trim();
    if (!rawDateCell) continue;
    const date = normalizeCsvDate(rawDateCell);
    if (!date) continue;

    const memo = idxMemo >= 0 ? (cols[idxMemo] ?? '').replace(/,/g, ' ').trim() : 'Movimiento bancario';
    if (
      /^(total(\s+general)?|subtotal|resumen|saldo\s+(anterior|inicial|final|actual|disponible|contable))\b/i.test(
        memo
      )
    ) {
      continue;
    }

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
