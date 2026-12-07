// ============================================================================
// SITTO ERP CORE — SERVICE LAYER ODATA v4 AST PARSER, RFC 7807 E IDEMPOTENCIA
// Cumple Ley 12 (OData Seguro sin SQL Injection) + HTTP Problem Details +
// Store transaccional Idempotency-Key (24h TTL).
// ============================================================================

import type { ErpPersistenceDriver, VersionedTenantEntity } from '../../persistence/driver';
import { sha256Hex } from '../crypto';
import type { TenantId } from '../types';
import { globalCoreLockManager } from './lock-manager';

// ============================================================================
// 1. RFC 7807 PROBLEM DETAILS
// ============================================================================

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance: string;
  code?: string;
  companyId?: string;
  errors?: Array<{ field?: string; message: string }>;
}

export function createProblemDetails(input: {
  status: number;
  title: string;
  detail: string;
  instance: string;
  type?: string;
  code?: string;
  companyId?: string;
  errors?: Array<{ field?: string; message: string }>;
}): ProblemDetails {
  return {
    type: input.type ?? `https://api.sitto.erp/errors/http-${input.status}`,
    title: input.title,
    status: input.status,
    detail: input.detail,
    instance: input.instance,
    ...(input.code ? { code: input.code } : {}),
    ...(input.companyId ? { companyId: input.companyId } : {}),
    ...(input.errors ? { errors: input.errors } : {}),
  };
}

export class ErpHttpProblemError extends Error {
  readonly problem: ProblemDetails;

  constructor(problem: ProblemDetails) {
    super(problem.detail);
    this.name = 'ErpHttpProblemError';
    this.problem = problem;
  }
}

// ============================================================================
// 2. ODATA v4 SAFE AST PARSER ($select, $filter, $orderby, $top, $skip, $expand)
// ============================================================================

export type ODataComparisonOp = 'eq' | 'ne' | 'gt' | 'ge' | 'lt' | 'le';
export type ODataStringFn = 'contains' | 'startswith' | 'endswith';

export type ODataFilterAst =
  | { kind: 'binary'; op: 'and' | 'or'; left: ODataFilterAst; right: ODataFilterAst }
  | { kind: 'not'; expr: ODataFilterAst }
  | { kind: 'compare'; op: ODataComparisonOp; field: string; value: string | number | boolean | null }
  | { kind: 'string_fn'; fn: ODataStringFn; field: string; value: string };

export interface ParsedODataQuery {
  select: string[] | null;
  filter: ODataFilterAst | null;
  orderBy: Array<{ field: string; direction: 'asc' | 'desc' }>;
  top: number;
  skip: number;
  count: boolean;
  expand: string[];
}

export interface ODataParseOptions {
  allowedFields: readonly string[];
  allowedExpand?: readonly string[];
  maxTop?: number;
  defaultTop?: number;
  maxExpandDepth?: number;
  instance?: string;
}

const IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

type Token =
  | { kind: 'IDENT'; value: string }
  | { kind: 'STRING'; value: string }
  | { kind: 'NUMBER'; value: number }
  | { kind: 'LPAREN' }
  | { kind: 'RPAREN' }
  | { kind: 'COMMA' };

function tokenizeFilter(input: string, instance: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === '(') {
      tokens.push({ kind: 'LPAREN' });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'RPAREN' });
      i += 1;
      continue;
    }
    if (ch === ',') {
      tokens.push({ kind: 'COMMA' });
      i += 1;
      continue;
    }
    if (ch === "'") {
      let j = i + 1;
      let buf = '';
      let closed = false;
      while (j < input.length) {
        if (input[j] === "'") {
          if (input[j + 1] === "'") {
            buf += "'";
            j += 2;
            continue;
          }
          closed = true;
          j += 1;
          break;
        }
        buf += input[j];
        j += 1;
      }
      if (!closed) {
        throw new ErpHttpProblemError(
          createProblemDetails({
            status: 400,
            title: 'OData $filter inválido',
            detail: 'Cadena literal sin comilla de cierre en $filter.',
            instance,
            code: 'ODATA_UNTERMINATED_STRING',
          })
        );
      }
      tokens.push({ kind: 'STRING', value: buf });
      i = j;
      continue;
    }
    if (/[0-9-]/.test(ch)) {
      const slice = input.slice(i);
      const match = slice.match(/^-?\d+(?:\.\d+)?/);
      if (match) {
        tokens.push({ kind: 'NUMBER', value: Number(match[0]) });
        i += match[0].length;
        continue;
      }
    }
    if (/[A-Za-z_]/.test(ch)) {
      const slice = input.slice(i);
      const match = slice.match(/^[A-Za-z_][A-Za-z0-9_]*/);
      if (match) {
        tokens.push({ kind: 'IDENT', value: match[0] });
        i += match[0].length;
        continue;
      }
    }

    throw new ErpHttpProblemError(
      createProblemDetails({
        status: 400,
        title: 'Token OData no permitido',
        detail: `Carácter o símbolo no autorizado cerca de '${input.slice(i, i + 16)}' en $filter.`,
        instance,
        code: 'ODATA_INVALID_TOKEN',
      })
    );
  }

  return tokens;
}

class ODataFilterParser {
  private pos = 0;

  constructor(
    private readonly tokens: Token[],
    private readonly allowedFields: Set<string>,
    private readonly instance: string
  ) {}

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private consume(): Token {
    const t = this.tokens[this.pos];
    if (!t) {
      throw this.fail('Fin inesperado de la expresión $filter.');
    }
    this.pos += 1;
    return t;
  }

  private fail(detail: string): ErpHttpProblemError {
    return new ErpHttpProblemError(
      createProblemDetails({
        status: 400,
        title: 'Expresión OData $filter inválida',
        detail,
        instance: this.instance,
        code: 'ODATA_SYNTAX_ERROR',
      })
    );
  }

  private assertAllowedField(field: string): string {
    if (!this.allowedFields.has(field)) {
      throw new ErpHttpProblemError(
        createProblemDetails({
          status: 400,
          title: 'Campo OData no permitido',
          detail: `El campo '${field}' no está en la lista blanca permitida para consulta.`,
          instance: this.instance,
          code: 'ODATA_DISALLOWED_FIELD',
        })
      );
    }
    return field;
  }

  parse(): ODataFilterAst {
    const ast = this.parseOr();
    if (this.pos < this.tokens.length) {
      throw this.fail('Tokens inesperados al final de la expresión $filter.');
    }
    return ast;
  }

  private parseOr(): ODataFilterAst {
    let left = this.parseAnd();
    while (this.peek()?.kind === 'IDENT' && (this.peek() as { value: string }).value === 'or') {
      this.consume();
      const right = this.parseAnd();
      left = { kind: 'binary', op: 'or', left, right };
    }
    return left;
  }

  private parseAnd(): ODataFilterAst {
    let left = this.parseNot();
    while (this.peek()?.kind === 'IDENT' && (this.peek() as { value: string }).value === 'and') {
      this.consume();
      const right = this.parseNot();
      left = { kind: 'binary', op: 'and', left, right };
    }
    return left;
  }

  private parseNot(): ODataFilterAst {
    const tok = this.peek();
    if (tok?.kind === 'IDENT' && tok.value === 'not') {
      this.consume();
      return { kind: 'not', expr: this.parsePrimary() };
    }
    return this.parsePrimary();
  }

  private parsePrimary(): ODataFilterAst {
    const tok = this.peek();
    if (!tok) {
      throw this.fail('Se esperaba una condición en $filter.');
    }
    if (tok.kind === 'LPAREN') {
      this.consume();
      const inner = this.parseOr();
      const close = this.consume();
      if (close.kind !== 'RPAREN') {
        throw this.fail('Se esperaba paréntesis de cierre ")".');
      }
      return inner;
    }

    if (tok.kind !== 'IDENT') {
      throw this.fail('Se esperaba identificador de campo o función OData.');
    }

    const ident = this.consume() as { kind: 'IDENT'; value: string };
    const next = this.peek();

    // String function: contains(field, 'value')
    if (
      next?.kind === 'LPAREN' &&
      (ident.value === 'contains' || ident.value === 'startswith' || ident.value === 'endswith')
    ) {
      this.consume();
      const fieldTok = this.consume();
      if (fieldTok.kind !== 'IDENT') {
        throw this.fail(`El primer argumento de ${ident.value}() debe ser un campo.`);
      }
      const field = this.assertAllowedField(fieldTok.value);
      const comma = this.consume();
      if (comma.kind !== 'COMMA') {
        throw this.fail(`Falta "," en función ${ident.value}().`);
      }
      const valTok = this.consume();
      if (valTok.kind !== 'STRING') {
        throw this.fail(`El segundo argumento de ${ident.value}() debe ser una cadena entre comillas simples.`);
      }
      const rp = this.consume();
      if (rp.kind !== 'RPAREN') {
        throw this.fail(`Falta ")" de cierre en ${ident.value}().`);
      }
      return { kind: 'string_fn', fn: ident.value, field, value: valTok.value };
    }

    // Binary comparison: field op literal
    const field = this.assertAllowedField(ident.value);
    const opTok = this.consume();
    if (
      opTok.kind !== 'IDENT' ||
      !['eq', 'ne', 'gt', 'ge', 'lt', 'le'].includes(opTok.value)
    ) {
      throw this.fail(
        `Operador OData inválido '${opTok.kind === 'IDENT' ? opTok.value : opTok.kind}'. Permitidos: eq, ne, gt, ge, lt, le.`
      );
    }
    const litTok = this.consume();
    let value: string | number | boolean | null;
    if (litTok.kind === 'STRING' || litTok.kind === 'NUMBER') {
      value = litTok.value;
    } else if (litTok.kind === 'IDENT' && litTok.value === 'true') {
      value = true;
    } else if (litTok.kind === 'IDENT' && litTok.value === 'false') {
      value = false;
    } else if (litTok.kind === 'IDENT' && litTok.value === 'null') {
      value = null;
    } else {
      throw this.fail('Valor literal no válido en comparación OData.');
    }

    return {
      kind: 'compare',
      op: opTok.value as ODataComparisonOp,
      field,
      value,
    };
  }
}

export function parseODataQuery(
  rawParams: Record<string, string | undefined> | URLSearchParams,
  options: ODataParseOptions
): ParsedODataQuery {
  const instance = options.instance ?? '/api/v1/odata';
  const maxTop = options.maxTop ?? 500;
  const defaultTop = Math.min(options.defaultTop ?? 50, maxTop);
  const maxExpandDepth = options.maxExpandDepth ?? 2;
  const allowedSet = new Set(options.allowedFields);

  const getParam = (key: string): string | undefined => {
    if (rawParams instanceof URLSearchParams) {
      return rawParams.get(key) ?? undefined;
    }
    return rawParams[key];
  };

  // $select
  let select: string[] | null = null;
  const rawSelect = getParam('$select');
  if (rawSelect !== undefined && rawSelect.trim() !== '') {
    select = rawSelect.split(',').map((s) => s.trim());
    for (const f of select) {
      if (!IDENTIFIER_RE.test(f) || !allowedSet.has(f)) {
        throw new ErpHttpProblemError(
          createProblemDetails({
            status: 400,
            title: 'OData $select inválido',
            detail: `Campo '${f}' no permitido en $select.`,
            instance,
            code: 'ODATA_INVALID_SELECT',
          })
        );
      }
    }
  }

  // $orderby
  const orderBy: Array<{ field: string; direction: 'asc' | 'desc' }> = [];
  const rawOrderBy = getParam('$orderby');
  if (rawOrderBy !== undefined && rawOrderBy.trim() !== '') {
    for (const part of rawOrderBy.split(',')) {
      const segs = part.trim().split(/\s+/);
      const field = segs[0];
      const dir = (segs[1] ?? 'asc').toLowerCase();
      if (!field || !allowedSet.has(field) || (dir !== 'asc' && dir !== 'desc') || segs.length > 2) {
        throw new ErpHttpProblemError(
          createProblemDetails({
            status: 400,
            title: 'OData $orderby inválido',
            detail: `Cláusula $orderby no permitida: '${part.trim()}'.`,
            instance,
            code: 'ODATA_INVALID_ORDERBY',
          })
        );
      }
      orderBy.push({ field, direction: dir });
    }
  }

  // $top
  let top = defaultTop;
  const rawTop = getParam('$top');
  if (rawTop !== undefined) {
    if (!/^\d+$/.test(rawTop.trim())) {
      throw new ErpHttpProblemError(
        createProblemDetails({
          status: 400,
          title: 'OData $top inválido',
          detail: `$top debe ser entero positivo <= ${maxTop}.`,
          instance,
          code: 'ODATA_INVALID_TOP',
        })
      );
    }
    top = Number(rawTop.trim());
    if (top < 1 || top > maxTop) {
      throw new ErpHttpProblemError(
        createProblemDetails({
          status: 400,
          title: 'OData $top fuera de límite',
          detail: `$top (${top}) excede el máximo permitido (${maxTop}).`,
          instance,
          code: 'ODATA_TOP_OUT_OF_RANGE',
        })
      );
    }
  }

  // $skip
  let skip = 0;
  const rawSkip = getParam('$skip');
  if (rawSkip !== undefined) {
    if (!/^\d+$/.test(rawSkip.trim())) {
      throw new ErpHttpProblemError(
        createProblemDetails({
          status: 400,
          title: 'OData $skip inválido',
          detail: '$skip debe ser entero >= 0.',
          instance,
          code: 'ODATA_INVALID_SKIP',
        })
      );
    }
    skip = Number(rawSkip.trim());
  }

  // $count
  const rawCount = getParam('$count');
  const count = rawCount === 'true';

  // $expand
  const expand: string[] = [];
  const rawExpand = getParam('$expand');
  if (rawExpand !== undefined && rawExpand.trim() !== '') {
    const allowedExpandSet = options.allowedExpand ? new Set(options.allowedExpand) : null;
    for (const rel of rawExpand.split(',').map((s) => s.trim())) {
      const depth = rel.split('/').length;
      if (!rel || depth > maxExpandDepth || (allowedExpandSet && !allowedExpandSet.has(rel))) {
        throw new ErpHttpProblemError(
          createProblemDetails({
            status: 400,
            title: 'OData $expand inválido',
            detail: `Relación $expand '${rel}' no permitida o excede profundidad máxima (${maxExpandDepth}).`,
            instance,
            code: 'ODATA_INVALID_EXPAND',
          })
        );
      }
      expand.push(rel);
    }
  }

  // $filter
  let filter: ODataFilterAst | null = null;
  const rawFilter = getParam('$filter');
  if (rawFilter !== undefined && rawFilter.trim() !== '') {
    const tokens = tokenizeFilter(rawFilter, instance);
    filter = new ODataFilterParser(tokens, allowedSet, instance).parse();
  }

  return { select, filter, orderBy, top, skip, count, expand };
}

export function evaluateODataAst(
  ast: ODataFilterAst,
  row: Record<string, unknown>
): boolean {
  switch (ast.kind) {
    case 'binary':
      return ast.op === 'and'
        ? evaluateODataAst(ast.left, row) && evaluateODataAst(ast.right, row)
        : evaluateODataAst(ast.left, row) || evaluateODataAst(ast.right, row);
    case 'not':
      return !evaluateODataAst(ast.expr, row);
    case 'string_fn': {
      const raw = row[ast.field];
      if (typeof raw !== 'string') return false;
      const haystack = raw.toLowerCase();
      const needle = ast.value.toLowerCase();
      if (ast.fn === 'contains') return haystack.includes(needle);
      if (ast.fn === 'startswith') return haystack.startsWith(needle);
      return haystack.endsWith(needle);
    }
    case 'compare': {
      const left = row[ast.field];
      const right = ast.value;
      if (ast.op === 'eq') return left === right;
      if (ast.op === 'ne') return left !== right;
      if (left === null || left === undefined || right === null) return false;
      if (typeof left === 'number' && typeof right === 'number') {
        if (ast.op === 'gt') return left > right;
        if (ast.op === 'ge') return left >= right;
        if (ast.op === 'lt') return left < right;
        return left <= right;
      }
      const lStr = String(left);
      const rStr = String(right);
      if (ast.op === 'gt') return lStr > rStr;
      if (ast.op === 'ge') return lStr >= rStr;
      if (ast.op === 'lt') return lStr < rStr;
      return lStr <= rStr;
    }
  }
}

export function compileODataAstToParameterizedSql(
  ast: ODataFilterAst,
  fieldToColumn: Readonly<Record<string, string>>
): { sql: string; params: unknown[] } {
  const params: unknown[] = [];

  const visit = (node: ODataFilterAst): string => {
    switch (node.kind) {
      case 'binary':
        return `(${visit(node.left)} ${node.op === 'and' ? 'AND' : 'OR'} ${visit(node.right)})`;
      case 'not':
        return `(NOT ${visit(node.expr)})`;
      case 'string_fn': {
        const col = fieldToColumn[node.field];
        if (!col || !IDENTIFIER_RE.test(col)) {
          throw new Error(`Mapeo SQL ausente para campo '${node.field}'.`);
        }
        const escaped = node.value.replace(/[%_\\]/g, '\\$&');
        const pattern =
          node.fn === 'contains'
            ? `%${escaped}%`
            : node.fn === 'startswith'
              ? `${escaped}%`
              : `%${escaped}`;
        params.push(pattern);
        return `${col} ILIKE $${params.length}`;
      }
      case 'compare': {
        const col = fieldToColumn[node.field];
        if (!col || !IDENTIFIER_RE.test(col)) {
          throw new Error(`Mapeo SQL ausente para campo '${node.field}'.`);
        }
        if (node.value === null) {
          return node.op === 'eq' ? `${col} IS NULL` : `${col} IS NOT NULL`;
        }
        const opMap: Record<ODataComparisonOp, string> = {
          eq: '=',
          ne: '<>',
          gt: '>',
          ge: '>=',
          lt: '<',
          le: '<=',
        };
        params.push(node.value);
        return `${col} ${opMap[node.op]} $${params.length}`;
      }
    }
  };

  return { sql: visit(ast), params };
}

// ============================================================================
// 3. IDEMPOTENCY-KEY STORE (TTL 24h)
// ============================================================================

export interface IdempotencyRecord extends VersionedTenantEntity {
  idempotencyKey: string;
  requestMethod: string;
  requestPath: string;
  requestHash: string;
  responseStatus: number;
  responseBodyJson: string;
  expiresAtUtc: string;
}

export class IdempotencyService {
  constructor(private readonly driver: ErpPersistenceDriver) {}

  async execute<TBody>(params: {
    tenantId: TenantId;
    idempotencyKey: string;
    method: string;
    path: string;
    payload: unknown;
    ttlHours?: number;
    work: () => Promise<{ status: number; body: TBody }>;
  }): Promise<{ replayed: boolean; status: number; body: TBody }> {
    const cleanKey = params.idempotencyKey.trim();
    if (!cleanKey) {
      throw new ErpHttpProblemError(
        createProblemDetails({
          status: 400,
          title: 'Idempotency-Key requerido',
          detail: 'La cabecera Idempotency-Key no puede estar vacía en comandos mutantes.',
          instance: params.path,
          companyId: params.tenantId,
          code: 'IDEMPOTENCY_KEY_MISSING',
        })
      );
    }

    const requestHash = await sha256Hex(
      JSON.stringify({
        method: params.method.toUpperCase(),
        path: params.path,
        payload: params.payload ?? null,
      })
    );
    const recordId = `idem_${params.tenantId}_${cleanKey}`;
    const lockKey = `idem::${recordId}`;

    return globalCoreLockManager.withLocks([lockKey], () =>
      this.driver.runInTransaction(async () => {
        const col = this.driver.collection<IdempotencyRecord>('idempotency_keys');
        const existing = await col.findById(params.tenantId, recordId);
        const now = new Date();
        const nowUtc = now.toISOString();

        if (existing && existing.expiresAtUtc > nowUtc) {
          if (existing.requestHash !== requestHash) {
            throw new ErpHttpProblemError(
              createProblemDetails({
                status: 409,
                title: 'Conflicto de Idempotency-Key',
                detail: `La clave '${cleanKey}' ya fue usada con un payload distinto.`,
                instance: params.path,
                companyId: params.tenantId,
                code: 'IDEMPOTENCY_CONFLICT',
              })
            );
          }
          return {
            replayed: true,
            status: existing.responseStatus,
            body: JSON.parse(existing.responseBodyJson) as TBody,
          };
        }

        const result = await params.work();
        const expiresAtUtc = new Date(
          now.getTime() + (params.ttlHours ?? 24) * 3600 * 1000
        ).toISOString();

        if (existing) {
          await col.updateWithVersion(
            {
              ...existing,
              requestMethod: params.method.toUpperCase(),
              requestPath: params.path,
              requestHash,
              responseStatus: result.status,
              responseBodyJson: JSON.stringify(result.body),
              expiresAtUtc,
              updatedAtUtc: nowUtc,
            },
            existing.version
          );
        } else {
          await col.insert({
            id: recordId,
            tenantId: params.tenantId,
            idempotencyKey: cleanKey,
            requestMethod: params.method.toUpperCase(),
            requestPath: params.path,
            requestHash,
            responseStatus: result.status,
            responseBodyJson: JSON.stringify(result.body),
            expiresAtUtc,
            createdAtUtc: nowUtc,
            updatedAtUtc: nowUtc,
            version: 1,
            deletedAtUtc: null,
          });
        }

        return {
          replayed: false,
          status: result.status,
          body: result.body,
        };
      })
    );
  }
}
