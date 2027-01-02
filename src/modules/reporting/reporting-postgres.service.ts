import crypto from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { readBootstrapSqlOrThrow } from '@/modules/shared/runtime-schema-guard';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import { isDemoSeedingAllowed } from '@/lib/demo-mode';
import { evaluateTimbradoHealth, getForm120DueDate } from '@/lib/paraguay-catalog-2026';
import { getMod01Pool } from '@/modules/administration/mod01-postgres.service';
import {
  getMod02Pool,
  isoDate,
  withMod02CompanyTx,
  type Mod02Context,
} from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import {
  buildCsvBuffer,
  buildOpenXmlXlsxBuffer,
  buildSimplePdfBuffer,
  buildZplLabel,
  ReportingApiError,
  resolveDateMacro,
  resolveObjectDateMacros,
  validateAndPrepareSandboxedSql,
  validateLayoutTemplateNoSsrf,
  type AiInteractionDto,
  type AnomalyItemDto,
  type DashboardDto,
  type DashboardRenderWidgetResult,
  type DashboardWidgetDto,
  type KpiDto,
  type KpiEvalDto,
  type LayoutDefaultDto,
  type LayoutTemplateDto,
  type PrintSequenceDto,
  type PyExecutiveAnalyticsSuite,
  type QueryCategoryDto,
  type QueryExecResultDto,
  type QueryExecutionLogDto,
  type QueryParamDef,
  type ReportingAccessRights,
  type SavedQueryDto,
  type ScheduleDto,
  type ScheduleRunDto,
  type SearchResultDto,
  type SemanticModelDto,
} from './reporting-shared';
import {
  buildDeterministicNl2SqlPlan,
  SEMANTIC_MODELS_CATALOG,
  STANDARD_REPORTS_CATALOG,
  SYSTEM_SAVED_QUERIES,
} from './reporting-semantic-catalog';

const VISUAL_BUILDER_ALLOWED_SOURCES = new Set([
  'analytics.sem_sales_analysis',
  'analytics.sem_gl_balances',
  'analytics.sem_inventory_status',
  'analytics.sem_bp_receivables',
  'bp_master',
  'demo_items',
  'demo_o2c_flows',
  'fin_journal_entries',
]);

const DEFAULT_RIGHTS: ReportingAccessRights = {
  queryGroupMask: 0xfffff,
  isSuperuser: true,
  hasConfidentialAccess: true,
  hasHrSalaryAccess: true,
  allowedObjTypes: null,
  ownerEmployeeId: null,
  branchId: null,
};

const ALLOWED_KPI_AGGREGATIONS = new Set(['SUM', 'AVG', 'COUNT', 'MIN', 'MAX']);
const SAFE_SQL_IDENT_RE = /^[a-z_][a-z0-9_]*$/i;
const SAFE_ANALYTICS_VIEW_RE = /^analytics\.[a-z_][a-z0-9_]*$/i;

function extractAllowedFieldNames(items: unknown): Set<string> {
  const result = new Set<string>();
  if (!Array.isArray(items)) return result;
  for (const item of items) {
    if (item && typeof item === 'object' && 'field' in item) {
      const f = String((item as { field?: unknown }).field ?? '').trim();
      if (SAFE_SQL_IDENT_RE.test(f)) {
        result.add(f);
      }
    }
  }
  return result;
}

function validateKpiSpecAgainstModel(params: {
  measuresRaw: unknown;
  dimensionsRaw: unknown;
  valueMeasureField: string;
  valueAggregation: string;
  dateDimensionField: string | null;
}): {
  measure: string;
  agg: 'SUM' | 'AVG' | 'COUNT' | 'MIN' | 'MAX';
  dateField: string | null;
} {
  const aggUpper = params.valueAggregation.trim().toUpperCase();
  if (!ALLOWED_KPI_AGGREGATIONS.has(aggUpper)) {
    throw new ReportingApiError(
      400,
      'RPT_INVALID_AGGREGATION',
      `Agregación '${params.valueAggregation}' no permitida en KPIs.`
    );
  }

  const measure = params.valueMeasureField.trim();
  const allowedMeasures = extractAllowedFieldNames(params.measuresRaw);
  if (!SAFE_SQL_IDENT_RE.test(measure) || !allowedMeasures.has(measure)) {
    throw new ReportingApiError(
      400,
      'RPT_INVALID_KPI_MEASURE',
      `La medida '${params.valueMeasureField}' no pertenece al modelo semántico.`
    );
  }

  let dateField: string | null = null;
  if (params.dateDimensionField && params.dateDimensionField.trim()) {
    const candidate = params.dateDimensionField.trim();
    const allowedDims = extractAllowedFieldNames(params.dimensionsRaw);
    if (!SAFE_SQL_IDENT_RE.test(candidate) || !allowedDims.has(candidate)) {
      throw new ReportingApiError(
        400,
        'RPT_INVALID_KPI_DIMENSION',
        `La dimensión de fecha '${params.dateDimensionField}' no pertenece al modelo semántico.`
      );
    }
    dateField = candidate;
  }

  return {
    measure,
    agg: aggUpper as 'SUM' | 'AVG' | 'COUNT' | 'MIN' | 'MAX',
    dateField,
  };
}

let schemaInitPromise: Promise<void> | null = null;

export class Mod16ReportingPgService {
  private readonly pool: Pool;
  private readonly financeService: Mod02FinancePgService;

  constructor(pool?: Pool, financeService?: Mod02FinancePgService) {
    this.pool = pool ?? getMod02Pool();
    this.financeService = financeService ?? new Mod02FinancePgService(this.pool);
  }

  async ensureMod16SchemaInitialized(): Promise<void> {
    if (!schemaInitPromise) {
      schemaInitPromise = (async () => {
        const schemaCheckSql = `
          SELECT 1
          FROM information_schema.tables
          WHERE table_schema = 'public'
            AND table_name = 'rpt_dashboards'
            AND to_regclass('public.rpt_semantic_models') IS NOT NULL
          LIMIT 1`;
        const chk = await this.pool.query(schemaCheckSql);
        if (chk.rowCount && chk.rowCount > 0) return;

        const client = await this.pool.connect();
        try {
          await client.query('BEGIN');
          await client.query('SELECT pg_advisory_xact_lock(160016)');
          const rechk = await client.query(schemaCheckSql);
          if (rechk.rowCount && rechk.rowCount > 0) {
            await client.query('COMMIT');
            return;
          }

          const ddl = readBootstrapSqlOrThrow(
            'prisma/erp_mod16_reporting_bi_ai.sql',
            'tablas Reporting/BI (Mod 16)'
          );
          await client.query(ddl);
          await client.query('COMMIT');
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {});
          throw err;
        } finally {
          client.release();
        }
      })().catch((err) => {
        schemaInitPromise = null;
        throw err;
      });
    }
    return schemaInitPromise;
  }

  private async withReadOnlySandbox<T>(
    ctx: Mod02Context,
    timeoutMs: number,
    work: (client: PoolClient) => Promise<T>
  ): Promise<T> {
    const safeTimeout = Math.max(1000, Math.min(120000, Math.round(timeoutMs)));
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET TRANSACTION READ ONLY');
      await client.query('SET LOCAL ROLE erp_readonly_role');
      await client.query(`SET LOCAL statement_timeout = '${safeTimeout}ms'`);
      await client.query("SELECT set_config('app.current_company_id', $1, true)", [
        String(ctx.companyId),
      ]);
      await client.query("SELECT set_config('app.current_user_id', $1, true)", [
        String(ctx.userId),
      ]);
      if (ctx.branchId !== undefined && ctx.branchId !== null) {
        await client.query("SELECT set_config('app.current_branch_id', $1, true)", [
          String(ctx.branchId),
        ]);
      }
      const res = await work(client);
      await client.query('COMMIT');
      return res;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  private async recordQueryExecutionLog(
    ctx: Mod02Context,
    entry: {
      queryId: number | null;
      sourceChannel:
        | 'QUERY_MANAGER'
        | 'ALERT'
        | 'FORMATTED_SEARCH'
        | 'KPI'
        | 'DASHBOARD'
        | 'SCHEDULE'
        | 'AI_COPILOT';
      sqlHashSha256: string;
      parameters: Record<string, unknown>;
      status: 'SUCCESS' | 'TIMEOUT' | 'BLOCKED_AST' | 'ERROR';
      rowsReturned: number;
      durationMs: number;
      errorCode?: string | null;
    }
  ): Promise<number> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const ins = await client.query(
        `INSERT INTO rpt_query_execution_logs (
          company_id, user_id, query_id, source_channel, sql_hash_sha256,
          parameters_json, status, rows_returned, duration_ms, error_code
        ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10)
        RETURNING exec_id`,
        [
          ctx.companyId,
          ctx.userId,
          entry.queryId,
          entry.sourceChannel,
          entry.sqlHashSha256,
          JSON.stringify(entry.parameters ?? {}),
          entry.status,
          entry.rowsReturned,
          Math.max(0, Math.round(entry.durationMs)),
          entry.errorCode ?? null,
        ]
      );
      return Number(ins.rows[0].exec_id);
    });
  }

  // --------------------------------------------------------------------------
  // Bootstrap idempotente por sociedad
  // --------------------------------------------------------------------------

  async ensureCompanyReportingBootstrapped(ctx: Mod02Context): Promise<void> {
    await this.ensureMod16SchemaInitialized();

    const existing = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const c = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM rpt_semantic_models WHERE company_id = $1`,
        [ctx.companyId]
      );
      return Number(c.rows[0]?.cnt ?? 0);
    });

    if (existing >= SEMANTIC_MODELS_CATALOG.length) {
      return;
    }

    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      // 1. Categorías
      const catNames = [
        { name: 'Ventas y Rentabilidad', mask: 1 },
        { name: 'Finanzas y Contabilidad', mask: 1 },
        { name: 'Inventario y Costos', mask: 1 },
        { name: 'Gerencia y Auditoría', mask: 3 },
      ];
      const catIdByName = new Map<string, number>();
      for (const cat of catNames) {
        const up = await client.query(
          `INSERT INTO rpt_query_categories (company_id, name, permission_group_mask, is_system_category)
           VALUES ($1, $2, $3, TRUE)
           ON CONFLICT (company_id, name) DO UPDATE SET permission_group_mask = EXCLUDED.permission_group_mask
           RETURNING category_id`,
          [ctx.companyId, cat.name, cat.mask]
        );
        catIdByName.set(cat.name, Number(up.rows[0].category_id));
      }

      // 2. Modelos semánticos
      const modelIdByCode = new Map<string, number>();
      for (const sm of SEMANTIC_MODELS_CATALOG) {
        const up = await client.query(
          `INSERT INTO rpt_semantic_models (
             company_id, model_code, name, module_code, db_view_name,
             required_permission, dimensions_json, measures_json,
             refresh_strategy, last_refreshed_at, is_ai_enabled
           ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,'REALTIME_VIEW',NOW(),TRUE)
           ON CONFLICT (company_id, model_code) DO UPDATE SET
             name = EXCLUDED.name,
             dimensions_json = EXCLUDED.dimensions_json,
             measures_json = EXCLUDED.measures_json,
             last_refreshed_at = NOW()
           RETURNING model_id`,
          [
            ctx.companyId,
            sm.modelCode,
            sm.name,
            sm.moduleCode,
            sm.dbViewName,
            sm.requiredPermission,
            JSON.stringify(sm.dimensions),
            JSON.stringify(sm.measures),
          ]
        );
        modelIdByCode.set(sm.modelCode, Number(up.rows[0].model_id));
      }

      // 3. Consultas guardadas estándar
      for (const q of SYSTEM_SAVED_QUERIES) {
        const catId = catIdByName.get(q.categoryName) ?? Array.from(catIdByName.values())[0];
        await client.query(
          `INSERT INTO rpt_saved_queries (
             company_id, category_id, query_code, name, description, query_type,
             sql_text, parameters_schema_json, is_ast_verified, is_active, created_by, updated_by
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,TRUE,TRUE,$9,$9)
           ON CONFLICT (company_id, query_code) DO NOTHING`,
          [
            ctx.companyId,
            catId,
            q.queryCode,
            q.name,
            q.description,
            q.queryType,
            q.sqlText,
            JSON.stringify(q.parametersSchema),
            ctx.userId,
          ]
        );
      }

      // 4. Layouts iniciales y secuencias
      const defaultHtmlInv = `<article class="rpt-doc">
  <header><h1>FACTURA ELECTRÓNICA DE CLIENTE</h1><p>{{companyName}} · RUC {{taxId}}</p></header>
  <section><p>Documento: {{docNumber}} · Cliente: {{bpName}}</p><p>Fecha: {{docDate}} · Total: {{totalDisplay}}</p></section>
</article>`;

      const layInv = await client.query(
        `INSERT INTO rpt_layout_templates (
           company_id, layout_code, name, target_obj_type, engine_type, paper_size, template_source, is_system_layout, created_by, updated_by
         ) VALUES ($1,'LAY_INV_A4','Factura Comercial Estándar A4',13,'HTML_PDF','A4',$2,TRUE,$3,$3)
         ON CONFLICT (company_id, layout_code) DO UPDATE SET name = EXCLUDED.name
         RETURNING layout_id`,
        [ctx.companyId, defaultHtmlInv, ctx.userId]
      );
      const layDel = await client.query(
        `INSERT INTO rpt_layout_templates (
           company_id, layout_code, name, target_obj_type, engine_type, paper_size, template_source, is_system_layout, created_by, updated_by
         ) VALUES ($1,'LAY_DEL_A4','Nota de Remisión / Entrega A4',15,'HTML_PDF','A4','<article><h1>NOTA DE REMISIÓN</h1><p>{{docNumber}} · {{bpName}}</p></article>',TRUE,$2,$2)
         ON CONFLICT (company_id, layout_code) DO UPDATE SET name = EXCLUDED.name
         RETURNING layout_id`,
        [ctx.companyId, ctx.userId]
      );
      await client.query(
        `INSERT INTO rpt_layout_templates (
           company_id, layout_code, name, target_obj_type, engine_type, paper_size, template_source, is_system_layout, created_by, updated_by
         ) VALUES ($1,'LAY_ITEM_ZPL','Etiqueta Térmica Código de Barras Artículo',4,'ZPL_LABEL','LABEL_100X50','^XA^FO40,40^A0N,28,28^FD{{docNumber}}^FS^XZ',TRUE,$2,$2)
         ON CONFLICT (company_id, layout_code) DO NOTHING`,
        [ctx.companyId, ctx.userId]
      );

      await client.query(
        `INSERT INTO rpt_print_sequences (company_id, name, target_obj_type, steps_json)
         VALUES ($1,'Factura + Nota de Remisión',13,$2::jsonb)
         ON CONFLICT (company_id, target_obj_type, name) DO NOTHING`,
        [
          ctx.companyId,
          JSON.stringify([
            { order: 1, layoutId: Number(layInv.rows[0].layout_id), copies: 1 },
            { order: 2, layoutId: Number(layDel.rows[0].layout_id), copies: 1 },
          ]),
        ]
      );

      // 5. KPIs Pervasive Analytics
      const semSalesId = modelIdByCode.get('SEM_SALES_ANALYSIS') ?? null;
      const semInvId = modelIdByCode.get('SEM_INVENTORY_STATUS') ?? null;
      const semBpId = modelIdByCode.get('SEM_BP_RECEIVABLES') ?? null;

      const kpiSeeds = [
        {
          code: 'KPI_SALES_TOTAL',
          name: 'Facturación Bruta Acumulada (Gs.)',
          modelId: semSalesId,
          measure: 'net_amount_lc',
          agg: 'SUM',
          dateField: 'posting_date',
          range: 'ALL_TIME',
          goal: '40000000',
          dir: 'HIGHER_IS_BETTER',
          warn: '25000000',
          crit: '10000000',
          unit: 'CURRENCY',
        },
        {
          code: 'KPI_GROSS_MARGIN_PCT',
          name: 'Margen Bruto Comercial (%)',
          modelId: semSalesId,
          measure: 'gross_margin_pct',
          agg: 'AVG',
          dateField: 'posting_date',
          range: 'ALL_TIME',
          goal: '35',
          dir: 'HIGHER_IS_BETTER',
          warn: '25',
          crit: '15',
          unit: 'PERCENT',
        },
        {
          code: 'KPI_INV_VALUE',
          name: 'Valorización Total Inventario (Gs.)',
          modelId: semInvId,
          measure: 'inventory_value_lc',
          agg: 'SUM',
          dateField: null,
          range: 'ALL_TIME',
          goal: '400000000',
          dir: 'HIGHER_IS_BETTER',
          warn: '250000000',
          crit: '100000000',
          unit: 'CURRENCY',
        },
        {
          code: 'KPI_AR_OPEN',
          name: 'Cuentas por Cobrar Abiertas (Gs.)',
          modelId: semBpId,
          measure: 'open_receivables_lc',
          agg: 'SUM',
          dateField: null,
          range: 'ALL_TIME',
          goal: '15000000',
          dir: 'LOWER_IS_BETTER',
          warn: '30000000',
          crit: '60000000',
          unit: 'CURRENCY',
        },
      ];

      const kpiIdByCode = new Map<string, number>();
      for (const k of kpiSeeds) {
        const up = await client.query(
          `INSERT INTO rpt_kpis (
             company_id, code, name, semantic_model_id, value_measure_field,
             value_aggregation, date_dimension_field, time_range_preset,
             comparison_preset, goal_value, goal_direction,
             threshold_warning_val, threshold_critical_val, unit_format, is_system_kpi, created_by
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'NONE',$9,$10,$11,$12,$13,TRUE,$14)
           ON CONFLICT (company_id, code) DO UPDATE SET name = EXCLUDED.name
           RETURNING kpi_id`,
          [
            ctx.companyId,
            k.code,
            k.name,
            k.modelId,
            k.measure,
            k.agg,
            k.dateField,
            k.range,
            k.goal,
            k.dir,
            k.warn,
            k.crit,
            k.unit,
            ctx.userId,
          ]
        );
        kpiIdByCode.set(k.code, Number(up.rows[0].kpi_id));
      }

      // 6. Dashboard Ejecutivo Inicial
      const dashUp = await client.query(
        `INSERT INTO rpt_dashboards (
           company_id, code, name, description, owner_user_id, visibility, is_default_cockpit, created_by, updated_by
         ) VALUES ($1,'COCKPIT_GERENCIA','Cockpit Ejecutivo de Gerencia','Indicadores financieros, comerciales y de inventario en tiempo real.',$2,'COMPANY_PUBLIC',TRUE,$2,$2)
         ON CONFLICT (company_id, code) DO UPDATE SET name = EXCLUDED.name
         RETURNING dashboard_id`,
        [ctx.companyId, ctx.userId]
      );
      const dashId = Number(dashUp.rows[0].dashboard_id);
      const existingWidgets = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM rpt_dashboard_widgets WHERE dashboard_id = $1`,
        [dashId]
      );
      if (Number(existingWidgets.rows[0]?.cnt ?? 0) === 0) {
        const widgetSeeds = [
          {
            title: 'Facturación Acumulada',
            type: 'KPI_CARD',
            kpiId: kpiIdByCode.get('KPI_SALES_TOTAL') ?? null,
            modelId: null,
            cfg: {},
            pos: { x: 0, y: 0, w: 3, h: 2 },
          },
          {
            title: 'Margen Bruto %',
            type: 'KPI_CARD',
            kpiId: kpiIdByCode.get('KPI_GROSS_MARGIN_PCT') ?? null,
            modelId: null,
            cfg: {},
            pos: { x: 3, y: 0, w: 3, h: 2 },
          },
          {
            title: 'Ventas Netas por Cliente',
            type: 'BAR_CHART',
            kpiId: null,
            modelId: semSalesId,
            cfg: { rowDimension: 'bp_name', measureField: 'net_amount_lc', agg: 'SUM' },
            pos: { x: 0, y: 2, w: 6, h: 4 },
          },
          {
            title: 'Valorización por Artículo',
            type: 'BAR_CHART',
            kpiId: null,
            modelId: semInvId,
            cfg: { rowDimension: 'item_code', measureField: 'inventory_value_lc', agg: 'SUM' },
            pos: { x: 6, y: 2, w: 6, h: 4 },
          },
          {
            title: 'Cuentas por Cobrar Abiertas',
            type: 'KPI_CARD',
            kpiId: kpiIdByCode.get('KPI_AR_OPEN') ?? null,
            modelId: null,
            cfg: {},
            pos: { x: 6, y: 0, w: 3, h: 2 },
          },
        ];
        for (const w of widgetSeeds) {
          await client.query(
            `INSERT INTO rpt_dashboard_widgets (
               dashboard_id, company_id, title, widget_type, kpi_id, semantic_model_id, chart_config_json, grid_position_json
             ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb)`,
            [
              dashId,
              ctx.companyId,
              w.title,
              w.type,
              w.kpiId,
              w.modelId,
              JSON.stringify(w.cfg),
              JSON.stringify(w.pos),
            ]
          );
        }
      }

      // 7. Informe Programado de ejemplo
      const existingSched = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM rpt_schedules WHERE company_id = $1`,
        [ctx.companyId]
      );
      if (Number(existingSched.rows[0]?.cnt ?? 0) === 0) {
        await client.query(
          `INSERT INTO rpt_schedules (
             company_id, name, report_source_type, report_code, output_format,
             parameters_json, cron_expression, run_as_user_id, recipient_emails, created_by
           ) VALUES (
             $1, 'Resumen Mensual Gerencia (Balance + Ventas)', 'STANDARD_REPORT',
             'SLS_ANALYSIS', 'PDF',
             '{"fromDate":"$PREVIOUS_MONTH_START","toDate":"$PREVIOUS_MONTH_END"}'::jsonb,
             '0 7 1 * *', $2, ARRAY['gerencia@empresa.com.py'], $2
           )`,
          [ctx.companyId, ctx.userId]
        );
      }
    });

    await this.reindexCompanyEntities(ctx);
  }

  // --------------------------------------------------------------------------
  // 1. CATÁLOGO ESTÁNDAR E INFORMES FINANCIEROS ROLL-UP (§3.2)
  // --------------------------------------------------------------------------

  async listStandardCatalog(ctx: Mod02Context) {
    await this.ensureCompanyReportingBootstrapped(ctx);
    return STANDARD_REPORTS_CATALOG;
  }

  async runStandardReport(
    ctx: Mod02Context,
    input: {
      reportCode: string;
      fromDate?: string;
      toDate?: string;
      dim1Code?: string | null;
      dimCode?: number;
      excludeClosingEntries?: boolean;
      rights?: ReportingAccessRights;
    }
  ): Promise<{
    reportCode: string;
    title: string;
    fromDate: string;
    toDate: string;
    columns: string[];
    rows: Array<Record<string, unknown>>;
    summary: Record<string, string | boolean>;
  }> {
    await this.ensureCompanyReportingBootstrapped(ctx);
    const fromDate = resolveDateMacro(input.fromDate ?? '2026-01-01');
    const toDate = resolveDateMacro(input.toDate ?? '2026-12-31');
    const code = input.reportCode.trim().toUpperCase();
    const rights = input.rights ?? DEFAULT_RIGHTS;

    if (code === 'FIN_BALANCE_SHEET') {
      return withMod02CompanyTx(this.pool, ctx, async (client) => {
        const res = await client.query(
          `SELECT coa.account_code, coa.name, coa.drawer_code, coa.account_type,
                  coa.level_num, coa.is_postable, coa.is_confidential,
                  COALESCE(SUM(jel.debit_lc), 0)::NUMERIC(19,4) AS debit_lc,
                  COALESCE(SUM(jel.credit_lc), 0)::NUMERIC(19,4) AS credit_lc,
                  COALESCE(SUM(jel.debit_sc), 0)::NUMERIC(19,4) AS debit_sc,
                  COALESCE(SUM(jel.credit_sc), 0)::NUMERIC(19,4) AS credit_sc
           FROM fin_chart_of_accounts coa
           LEFT JOIN fin_journal_entry_lines jel
             ON jel.account_id = coa.account_id AND jel.company_id = coa.company_id
           LEFT JOIN fin_journal_entries je
             ON je.trans_id = jel.trans_id AND je.company_id = jel.company_id
            AND je.posting_date <= $2::DATE
            ${input.excludeClosingEntries ? 'AND je.trans_type <> -3' : ''}
           WHERE coa.company_id = $1 AND coa.is_postable = TRUE
           GROUP BY coa.account_code, coa.name, coa.drawer_code, coa.account_type,
                    coa.level_num, coa.is_postable, coa.is_confidential
           ORDER BY coa.account_code ASC`,
          [ctx.companyId, toDate]
        );

        let totalAssetsLc = ErpDecimal.zero(4);
        let totalLiabilitiesLc = ErpDecimal.zero(4);
        let totalEquityAccountsLc = ErpDecimal.zero(4);
        let currentIncomeLc = ErpDecimal.zero(4);

        const bsRows: Array<Record<string, unknown>> = [];

        for (const row of res.rows) {
          const drawer = String(row.drawer_code);
          const debit = ErpDecimal.from(String(row.debit_lc), 4);
          const credit = ErpDecimal.from(String(row.credit_lc), 4);
          const masked = Boolean(row.is_confidential) && !rights.hasConfidentialAccess;

          if (drawer === 'ASSETS') {
            const bal = debit.sub(credit);
            totalAssetsLc = totalAssetsLc.add(bal);
            if (!bal.isZero()) {
              bsRows.push({
                drawerCode: drawer,
                accountCode: row.account_code,
                name: row.name,
                balanceLc: masked ? '***' : bal.toFixed(0),
              });
            }
          } else if (drawer === 'LIABILITIES') {
            const bal = credit.sub(debit);
            totalLiabilitiesLc = totalLiabilitiesLc.add(bal);
            if (!bal.isZero()) {
              bsRows.push({
                drawerCode: drawer,
                accountCode: row.account_code,
                name: row.name,
                balanceLc: masked ? '***' : bal.toFixed(0),
              });
            }
          } else if (drawer === 'EQUITY') {
            const bal = credit.sub(debit);
            totalEquityAccountsLc = totalEquityAccountsLc.add(bal);
            if (!bal.isZero()) {
              bsRows.push({
                drawerCode: drawer,
                accountCode: row.account_code,
                name: row.name,
                balanceLc: masked ? '***' : bal.toFixed(0),
              });
            }
          } else {
            // Resultados aún no cerrados (Ingresos - Costos/Gastos = Credit - Debit)
            currentIncomeLc = currentIncomeLc.add(credit.sub(debit));
          }
        }

        if (!currentIncomeLc.isZero()) {
          bsRows.push({
            drawerCode: 'EQUITY',
            accountCode: '3.9.99.001',
            name: 'Resultado del Ejercicio en Curso',
            balanceLc: currentIncomeLc.toFixed(0),
          });
        }

        const totalEquityWithResult = totalEquityAccountsLc.add(currentIncomeLc);
        const totalLiabAndEquity = totalLiabilitiesLc.add(totalEquityWithResult);
        const diff = totalAssetsLc.sub(totalLiabAndEquity).abs();
        const outOfBalance = !diff.isZero();

        return {
          reportCode: 'FIN_BALANCE_SHEET',
          title: 'Balance General',
          fromDate,
          toDate,
          columns: ['drawerCode', 'accountCode', 'name', 'balanceLc'],
          rows: bsRows,
          summary: {
            totalActivoLc: totalAssetsLc.toFixed(4),
            totalPasivoLc: totalLiabilitiesLc.toFixed(4),
            totalPatrimonioLc: totalEquityWithResult.toFixed(4),
            resultadoEjercicioCursoLc: currentIncomeLc.toFixed(4),
            totalPasivoMasPatrimonioLc: totalLiabAndEquity.toFixed(4),
            balanceSheetOutOfBalance: outOfBalance,
          },
        };
      });
    }

    if (
      code === 'FIN_PROFIT_AND_LOSS' ||
      code === 'FIN_TRIAL_BALANCE' ||
      code === 'FIN_GENERAL_LEDGER'
    ) {
      const mapType = {
        FIN_PROFIT_AND_LOSS: 'PROFIT_AND_LOSS',
        FIN_TRIAL_BALANCE: 'TRIAL_BALANCE',
        FIN_GENERAL_LEDGER: 'GENERAL_LEDGER',
      } as const;
      const finRes = await this.financeService.generateFinancialReport(ctx, {
        reportType: mapType[code],
        fromDate,
        toDate,
        actorUserId: ctx.userId,
      });
      const cols = finRes.rows[0] ? Object.keys(finRes.rows[0]) : [];
      return {
        reportCode: code,
        title: finRes.reportType,
        fromDate,
        toDate,
        columns: cols,
        rows: finRes.rows,
        summary: finRes.summary,
      };
    }

    if (code === 'FIN_COST_CENTER_5D') {
      const rows = await this.financeService.getCostCenterReport(ctx, {
        dimCode: input.dimCode ?? 1,
        fromDate,
        toDate,
      });
      return {
        reportCode: code,
        title: 'Contabilidad de Costos 5D',
        fromDate,
        toDate,
        columns: ['code', 'name', 'totalDebitLc', 'totalCreditLc', 'netLc'],
        rows,
        summary: { rowCount: String(rows.length) },
      };
    }

    if (code === 'SLS_ANALYSIS') {
      return this.withReadOnlySandbox(ctx, 10000, async (client) => {
        const res = await client.query(
          `SELECT bp_code, bp_name, currency_code,
                  COUNT(*)::INT AS docs_count,
                  SUM(net_amount_lc)::NUMERIC(19,0) AS net_sales_lc,
                  SUM(tax_amount_lc)::NUMERIC(19,0) AS tax_lc,
                  SUM(cogs_lc)::NUMERIC(19,0) AS cogs_lc,
                  SUM(gross_profit_lc)::NUMERIC(19,0) AS gross_profit_lc,
                  ROUND(AVG(gross_margin_pct), 2) AS margin_pct
           FROM analytics.sem_sales_analysis
           WHERE posting_date BETWEEN $1::DATE AND $2::DATE
           GROUP BY bp_code, bp_name, currency_code
           ORDER BY net_sales_lc DESC`,
          [fromDate, toDate]
        );
        return {
          reportCode: code,
          title: 'Análisis de Ventas por Cliente',
          fromDate,
          toDate,
          columns: res.fields.map((f) => f.name),
          rows: res.rows,
          summary: { clientsCount: String(res.rows.length) },
        };
      });
    }

    if (code === 'SLS_IVA_RG90') {
      return withMod02CompanyTx(this.pool, ctx, async (client) => {
        await client.query('SET TRANSACTION READ ONLY');
        const rgRes = await client.query(
          `SELECT voucher_number AS invoice_number,
                  issue_date AS invoice_date,
                  counterparty_tax_id AS bp_tax_id,
                  counterparty_name AS bp_name,
                  'PYG'::VARCHAR(3) AS currency_code,
                  gravado_10_lc::NUMERIC(19,0) AS gravado_10_lc,
                  iva_10_lc::NUMERIC(19,0) AS iva_10_lc,
                  gravado_5_lc::NUMERIC(19,0) AS gravado_5_lc,
                  iva_5_lc::NUMERIC(19,0) AS iva_5_lc,
                  exento_lc::NUMERIC(19,0) AS exento_lc,
                  total_lc::NUMERIC(19,0) AS total_lc,
                  cdc_44,
                  voucher_type_code
           FROM fin_py_rg90_ledger
           WHERE company_id = $1
             AND book_type = 'VENTAS'
             AND status <> 'ANULADO'
             AND issue_date BETWEEN $2::DATE AND $3::DATE
           ORDER BY issue_date DESC, rg90_id DESC`,
          [ctx.companyId, fromDate, toDate]
        );
        if (rgRes.rows.length > 0 || !isDemoSeedingAllowed()) {
          return {
            reportCode: code,
            title: 'Libro IVA Ventas (Formato RG 90)',
            fromDate,
            toDate,
            columns: rgRes.fields.map((f) => f.name),
            rows: rgRes.rows.map((r) => ({ ...r, invoice_date: isoDate(r.invoice_date) })),
            summary: { invoicesCount: String(rgRes.rows.length), source: 'fin_py_rg90_ledger' },
          };
        }

        const res = await client.query(
          `SELECT invoice_number, invoice_date, bp_tax_id, bp_name, currency_code,
                  gravado_10_lc::NUMERIC(19,0) AS gravado_10_lc,
                  iva_10_lc::NUMERIC(19,0) AS iva_10_lc,
                  gravado_5_lc::NUMERIC(19,0) AS gravado_5_lc,
                  iva_5_lc::NUMERIC(19,0) AS iva_5_lc,
                  exento_lc::NUMERIC(19,0) AS exento_lc,
                  total_lc::NUMERIC(19,0) AS total_lc
           FROM demo_o2c_flows
           WHERE company_id = $1 AND current_stage IN ('INVOICE', 'PAID')
             AND COALESCE(invoice_date, created_at::DATE) BETWEEN $2::DATE AND $3::DATE
           ORDER BY invoice_date DESC`,
          [ctx.companyId, fromDate, toDate]
        );
        return {
          reportCode: code,
          title: 'Libro IVA Ventas (RG 90)',
          fromDate,
          toDate,
          columns: res.fields.map((f) => f.name),
          rows: res.rows.map((r) => ({ ...r, invoice_date: isoDate(r.invoice_date) })),
          summary: { invoicesCount: String(res.rows.length), source: 'demo_o2c_flows' },
        };
      });
    }

    if (
      code === 'PY_PNL_COMPARATIVE' ||
      code === 'PY_CASHFLOW_FORECAST' ||
      code === 'PY_GROSS_MARGIN' ||
      code === 'PY_AR_AP_AGING' ||
      code === 'PY_INVENTORY_ABC' ||
      code === 'PY_PRODUCTION_VARIANCE' ||
      code === 'PY_FISCAL_SEMAPHORE'
    ) {
      const suite = await this.getExecutivePyAnalyticsSuite(ctx, {
        fromDate,
        toDate,
        asOfDate: toDate,
      });

      if (code === 'PY_PNL_COMPARATIVE') {
        const rows = suite.pnlComparative.rows;
        return {
          reportCode: code,
          title: 'P&G Comparativo (Período Actual vs. Anterior)',
          fromDate,
          toDate,
          columns: ['lineCode', 'label', 'currentLc', 'previousLc', 'varianceLc', 'variancePct'],
          rows,
          summary: {
            revenueCurrentLc: String(suite.pnlComparative.summary.revenueCurrentLc),
            grossProfitCurrentLc: String(suite.pnlComparative.summary.grossProfitCurrentLc),
            netIncomeCurrentLc: String(suite.pnlComparative.summary.netIncomeCurrentLc),
          },
        };
      }
      if (code === 'PY_CASHFLOW_FORECAST') {
        const rows = suite.cashflowForecast.buckets;
        return {
          reportCode: code,
          title: 'Flujo de Caja Proyectado 30/60/90 Días',
          fromDate,
          toDate,
          columns: [
            'bucketCode',
            'label',
            'arInflowLc',
            'apOutflowLc',
            'payrollOutflowLc',
            'netCashflowLc',
            'projectedClosingCashLc',
          ],
          rows,
          summary: {
            openingCashBalanceLc: String(suite.cashflowForecast.openingCashBalanceLc),
            projectedEndCash90dLc: String(suite.cashflowForecast.summary.projectedEndCash90dLc),
          },
        };
      }
      if (code === 'PY_GROSS_MARGIN') {
        const rows = suite.grossMargin.byProduct;
        return {
          reportCode: code,
          title: 'Margen Bruto Real por Producto',
          fromDate,
          toDate,
          columns: ['itemCode', 'description', 'qtySold', 'netSalesLc', 'cogsLc', 'grossProfitLc', 'marginPct'],
          rows,
          summary: {
            netSalesLc: String(suite.grossMargin.summary.netSalesLc),
            grossProfitLc: String(suite.grossMargin.summary.grossProfitLc),
            marginPct: String(suite.grossMargin.summary.marginPct),
          },
        };
      }
      if (code === 'PY_AR_AP_AGING') {
        const rows = [
          ...suite.aging.receivables.map((r) => ({ book: 'CXC', ...r })),
          ...suite.aging.payables.map((r) => ({ book: 'CXP', ...r })),
        ];
        return {
          reportCode: code,
          title: 'Antigüedad Consolidada CxC y CxP',
          fromDate,
          toDate,
          columns: ['book', 'bpCode', 'bpName', 'currentLc', 'd1To30Lc', 'd31To60Lc', 'd61To90Lc', 'd90PlusLc', 'totalOpenLc'],
          rows,
          summary: {
            totalReceivablesLc: String(suite.aging.summary.totalReceivablesLc),
            totalPayablesLc: String(suite.aging.summary.totalPayablesLc),
            netPositionLc: String(suite.aging.summary.netPositionLc),
          },
        };
      }
      if (code === 'PY_INVENTORY_ABC') {
        const rows = suite.inventoryAbc.rows;
        return {
          reportCode: code,
          title: 'Rotación y Clasificación ABC de Inventario',
          fromDate,
          toDate,
          columns: ['itemCode', 'itemName', 'stockQty', 'stockValueLc', 'cogsOutLc', 'turnoverRatio', 'dioDays', 'abcClass'],
          rows,
          summary: {
            totalStockValueLc: String(suite.inventoryAbc.summary.totalStockValueLc),
            totalCogsOutLc: String(suite.inventoryAbc.summary.totalCogsOutLc),
          },
        };
      }
      if (code === 'PY_PRODUCTION_VARIANCE') {
        const rows = suite.productionVariance.rows;
        return {
          reportCode: code,
          title: 'Eficiencia y Variación de Producción',
          fromDate,
          toDate,
          columns: ['docNumFormatted', 'parentItemCode', 'status', 'plannedQty', 'completedQty', 'yieldPct', 'inputCostLc', 'totalVarianceLc'],
          rows,
          summary: {
            ordersCount: String(suite.productionVariance.summary.ordersCount),
            avgYieldPct: String(suite.productionVariance.summary.avgYieldPct),
            totalVarianceLc: String(suite.productionVariance.summary.totalVarianceLc),
          },
        };
      }

      const rows = suite.fiscalSemaphore.alerts;
      return {
        reportCode: code,
        title: 'Semáforo Fiscal DNIT / SIFEN / IPS',
        fromDate,
        toDate,
        columns: ['severity', 'area', 'message'],
        rows,
        summary: {
          overallStatus: suite.fiscalSemaphore.overallStatus,
          nextForm120DueDate: suite.fiscalSemaphore.nextForm120DueDate,
          ipsDueDate: suite.fiscalSemaphore.ipsDueDate,
        },
      };
    }

    if (code === 'BP_AGING') {
      return this.withReadOnlySandbox(ctx, 10000, async (client) => {
        const res = await client.query(
          `SELECT bp_code, bp_name, currency_code, open_invoices_count,
                  total_invoiced_lc::NUMERIC(19,0) AS total_invoiced_lc,
                  total_paid_lc::NUMERIC(19,0) AS total_paid_lc,
                  open_receivables_lc::NUMERIC(19,0) AS open_receivables_lc
           FROM analytics.sem_bp_receivables
           ORDER BY open_receivables_lc DESC`
        );
        return {
          reportCode: code,
          title: 'Antigüedad de Saldos de Clientes (CxC)',
          fromDate,
          toDate,
          columns: res.fields.map((f) => f.name),
          rows: res.rows,
          summary: { partnersCount: String(res.rows.length) },
        };
      });
    }

    if (code === 'INV_VALUATION') {
      return this.withReadOnlySandbox(ctx, 10000, async (client) => {
        const res = await client.query(
          `SELECT item_code, item_name, unit_measure, qty_on_hand::NUMERIC(19,2) AS qty_on_hand,
                  qty_committed::NUMERIC(19,2) AS qty_committed,
                  qty_available::NUMERIC(19,2) AS qty_available,
                  avg_cost_pyg::NUMERIC(19,0) AS avg_cost_pyg,
                  inventory_value_lc::NUMERIC(19,0) AS inventory_value_lc
           FROM analytics.sem_inventory_status
           ORDER BY inventory_value_lc DESC`
        );
        const glInv = await client.query(
          `SELECT COALESCE(SUM(balance_lc), 0)::NUMERIC(19,0) AS gl_inv_lc
           FROM fin_chart_of_accounts
           WHERE company_id = $1 AND account_code LIKE '1.1.04.%'`,
          [ctx.companyId]
        );
        let invSubledger = ErpDecimal.zero(0);
        for (const r of res.rows) {
          invSubledger = invSubledger.add(ErpDecimal.from(String(r.inventory_value_lc), 0));
        }
        return {
          reportCode: code,
          title: 'Valoración y Auditoría de Inventario vs. Mayor',
          fromDate,
          toDate,
          columns: res.fields.map((f) => f.name),
          rows: res.rows,
          summary: {
            subledgerInventoryLc: invSubledger.toFixed(0),
            glInventoryAccountLc: String(glInv.rows[0]?.gl_inv_lc ?? '0'),
          },
        };
      });
    }

    // AUD_QUERY_EXEC_LOG
    const logs = await this.listExecutionLogs(ctx, 50);
    return {
      reportCode: 'AUD_QUERY_EXEC_LOG',
      title: 'Log de Auditoría de Consultas BI',
      fromDate,
      toDate,
      columns: ['execId', 'sourceChannel', 'status', 'rowsReturned', 'durationMs', 'errorCode', 'executedAt'],
      rows: logs.map((l) => ({ ...l })),
      summary: { totalLogs: String(logs.length) },
    };
  }

  // --------------------------------------------------------------------------
  // 2. QUERY MANAGER, GENERADOR VISUAL Y SANDBOX SQL (§3.1)
  // --------------------------------------------------------------------------

  async listCategories(ctx: Mod02Context): Promise<QueryCategoryDto[]> {
    await this.ensureCompanyReportingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT category_id, company_id, name, permission_group_mask, is_system_category
         FROM rpt_query_categories WHERE company_id = $1 ORDER BY category_id ASC`,
        [ctx.companyId]
      );
      return res.rows.map((r) => ({
        categoryId: Number(r.category_id),
        companyId: Number(r.company_id),
        name: String(r.name),
        permissionGroupMask: Number(r.permission_group_mask),
        isSystemCategory: Boolean(r.is_system_category),
      }));
    });
  }

  async createCategory(
    ctx: Mod02Context,
    input: { name: string; permissionGroupMask?: number }
  ): Promise<QueryCategoryDto> {
    await this.ensureCompanyReportingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO rpt_query_categories (company_id, name, permission_group_mask, is_system_category)
         VALUES ($1, $2, $3, FALSE)
         RETURNING category_id, company_id, name, permission_group_mask, is_system_category`,
        [ctx.companyId, input.name.trim(), input.permissionGroupMask ?? 1]
      );
      const r = res.rows[0];
      return {
        categoryId: Number(r.category_id),
        companyId: Number(r.company_id),
        name: String(r.name),
        permissionGroupMask: Number(r.permission_group_mask),
        isSystemCategory: Boolean(r.is_system_category),
      };
    });
  }

  async listSavedQueries(ctx: Mod02Context): Promise<SavedQueryDto[]> {
    await this.ensureCompanyReportingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT q.*, c.name AS category_name
         FROM rpt_saved_queries q
         JOIN rpt_query_categories c ON c.category_id = q.category_id AND c.company_id = q.company_id
         WHERE q.company_id = $1 AND q.is_active = TRUE
         ORDER BY q.query_id ASC`,
        [ctx.companyId]
      );
      return res.rows.map((r) => ({
        queryId: Number(r.query_id),
        companyId: Number(r.company_id),
        categoryId: Number(r.category_id),
        categoryName: String(r.category_name),
        queryCode: String(r.query_code),
        name: String(r.name),
        description: r.description ? String(r.description) : null,
        queryType: r.query_type,
        sqlText: String(r.sql_text),
        visualSpecJson: r.visual_spec_json ?? null,
        parametersSchema: Array.isArray(r.parameters_schema_json) ? r.parameters_schema_json : [],
        executionTarget: r.execution_target,
        timeoutMs: Number(r.timeout_ms),
        maxRows: Number(r.max_rows),
        isAstVerified: Boolean(r.is_ast_verified),
        isActive: Boolean(r.is_active),
      }));
    });
  }

  buildVisualQuerySql(spec: {
    sourceTable: string;
    columns: string[];
    filterField?: string;
    filterOperator?: '=' | '>' | '<' | 'ILIKE';
    filterValue?: string;
    orderBy?: string;
    orderDir?: 'ASC' | 'DESC';
    limit?: number;
  }): { sqlText: string; parametersSchema: QueryParamDef[] } {
    const src = spec.sourceTable.trim();
    if (!VISUAL_BUILDER_ALLOWED_SOURCES.has(src)) {
      throw new ReportingApiError(
        403,
        'RPT_SOURCE_FORBIDDEN',
        `Fuente '${src}' no habilitada en el Generador Visual de Consultas.`
      );
    }
    const safeIdent = (id: string) => {
      if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(id)) {
        throw new ReportingApiError(400, 'RPT_INVALID_IDENTIFIER', `Identificador inválido: ${id}`);
      }
      return id;
    };

    const cols =
      spec.columns.length > 0 ? spec.columns.map(safeIdent).join(', ') : '*';
    const parametersSchema: QueryParamDef[] = [];
    let whereClause = '';
    if (spec.filterField && spec.filterValue !== undefined && spec.filterValue !== '') {
      const f = safeIdent(spec.filterField);
      const op = spec.filterOperator ?? '=';
      if (!['=', '>', '<', 'ILIKE'].includes(op)) {
        throw new ReportingApiError(400, 'RPT_INVALID_OPERATOR', 'Operador visual no válido.');
      }
      parametersSchema.push({
        token: '[%0]',
        name: f,
        label: f,
        type: 'STRING',
        defaultValue: spec.filterValue,
        required: true,
      });
      whereClause = ` WHERE ${f} ${op} [%0]`;
    }

    const orderClause = spec.orderBy
      ? ` ORDER BY ${safeIdent(spec.orderBy)} ${spec.orderDir === 'DESC' ? 'DESC' : 'ASC'}`
      : '';
    const lim = Math.min(500, Math.max(1, Number(spec.limit ?? 100)));

    return {
      sqlText: `SELECT ${cols} FROM ${src}${whereClause}${orderClause} LIMIT ${lim}`,
      parametersSchema,
    };
  }

  async createSavedQuery(
    ctx: Mod02Context,
    input: {
      categoryId?: number;
      queryCode: string;
      name: string;
      description?: string;
      queryType?: 'SYSTEM' | 'USER_SQL' | 'VISUAL_BUILDER' | 'SEMANTIC_MODEL';
      sqlText?: string;
      visualSpec?: {
        sourceTable: string;
        columns: string[];
        filterField?: string;
        filterOperator?: '=' | '>' | '<' | 'ILIKE';
        filterValue?: string;
        orderBy?: string;
        orderDir?: 'ASC' | 'DESC';
        limit?: number;
      };
      parametersSchema?: QueryParamDef[];
      timeoutMs?: number;
      maxRows?: number;
      rights?: ReportingAccessRights;
    }
  ): Promise<SavedQueryDto> {
    await this.ensureCompanyReportingBootstrapped(ctx);
    const rights = input.rights ?? DEFAULT_RIGHTS;

    let sqlText = input.sqlText ?? '';
    let parametersSchema = input.parametersSchema ?? [];
    if (input.visualSpec) {
      const built = this.buildVisualQuerySql(input.visualSpec);
      sqlText = built.sqlText;
      if (parametersSchema.length === 0) {
        parametersSchema = built.parametersSchema;
      }
    }

    // Validar AST al guardar
    validateAndPrepareSandboxedSql({
      rawSql: sqlText,
      parametersSchema,
      parameterValues: Object.fromEntries(
        parametersSchema.map((p) => [p.token, p.defaultValue ?? '2026-01-01'])
      ),
      hasConfidentialAccess: rights.hasConfidentialAccess,
      hasHrSalaryAccess: rights.hasHrSalaryAccess,
    });

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      let categoryId = input.categoryId;
      if (!categoryId) {
        const cat = await client.query(
          `SELECT category_id FROM rpt_query_categories WHERE company_id = $1 ORDER BY category_id ASC LIMIT 1`,
          [ctx.companyId]
        );
        categoryId = Number(cat.rows[0].category_id);
      }

      const up = await client.query(
        `INSERT INTO rpt_saved_queries (
           company_id, category_id, query_code, name, description, query_type,
           sql_text, visual_spec_json, parameters_schema_json, timeout_ms, max_rows,
           is_ast_verified, created_by, updated_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10,$11,TRUE,$12,$12)
         ON CONFLICT (company_id, query_code) DO UPDATE SET
           name = EXCLUDED.name,
           description = EXCLUDED.description,
           sql_text = EXCLUDED.sql_text,
           visual_spec_json = EXCLUDED.visual_spec_json,
           parameters_schema_json = EXCLUDED.parameters_schema_json,
           is_ast_verified = TRUE,
           updated_at = NOW(),
           updated_by = $12,
           version = rpt_saved_queries.version + 1
         RETURNING query_id`,
        [
          ctx.companyId,
          categoryId,
          input.queryCode.trim().toUpperCase(),
          input.name.trim(),
          input.description ?? null,
          input.queryType ?? (input.visualSpec ? 'VISUAL_BUILDER' : 'USER_SQL'),
          sqlText,
          input.visualSpec ? JSON.stringify(input.visualSpec) : null,
          JSON.stringify(parametersSchema),
          input.timeoutMs ?? 15000,
          input.maxRows ?? 50000,
          ctx.userId,
        ]
      );

      const all = await client.query(
        `SELECT q.*, c.name AS category_name
         FROM rpt_saved_queries q
         JOIN rpt_query_categories c ON c.category_id = q.category_id
         WHERE q.query_id = $1`,
        [Number(up.rows[0].query_id)]
      );
      const r = all.rows[0];
      return {
        queryId: Number(r.query_id),
        companyId: Number(r.company_id),
        categoryId: Number(r.category_id),
        categoryName: String(r.category_name),
        queryCode: String(r.query_code),
        name: String(r.name),
        description: r.description ? String(r.description) : null,
        queryType: r.query_type,
        sqlText: String(r.sql_text),
        visualSpecJson: r.visual_spec_json ?? null,
        parametersSchema: Array.isArray(r.parameters_schema_json) ? r.parameters_schema_json : [],
        executionTarget: r.execution_target,
        timeoutMs: Number(r.timeout_ms),
        maxRows: Number(r.max_rows),
        isAstVerified: Boolean(r.is_ast_verified),
        isActive: Boolean(r.is_active),
      };
    });
  }

  async executeAdHocQuery(
    ctx: Mod02Context,
    input: {
      sqlText: string;
      parametersSchema?: QueryParamDef[];
      parameters?: Record<string, unknown>;
      limit?: number;
      timeoutMs?: number;
      queryId?: number | null;
      queryName?: string;
      sourceChannel?: 'QUERY_MANAGER' | 'KPI' | 'DASHBOARD' | 'SCHEDULE' | 'AI_COPILOT';
      rights?: ReportingAccessRights;
    }
  ): Promise<QueryExecResultDto> {
    await this.ensureCompanyReportingBootstrapped(ctx);
    const rights = input.rights ?? DEFAULT_RIGHTS;
    const channel = input.sourceChannel ?? 'QUERY_MANAGER';
    const rawHash = crypto.createHash('sha256').update(input.sqlText.trim()).digest('hex');
    const t0 = Date.now();

    let prepared;
    try {
      prepared = validateAndPrepareSandboxedSql({
        rawSql: input.sqlText,
        parametersSchema: input.parametersSchema ?? [],
        parameterValues: input.parameters ?? {},
        hasConfidentialAccess: rights.hasConfidentialAccess,
        hasHrSalaryAccess: rights.hasHrSalaryAccess,
      });
    } catch (err) {
      const code = err instanceof ReportingApiError ? err.code : 'RPT_SQL_MUTATION_FORBIDDEN';
      await this.recordQueryExecutionLog(ctx, {
        queryId: input.queryId ?? null,
        sourceChannel: channel,
        sqlHashSha256: rawHash,
        parameters: input.parameters ?? {},
        status: 'BLOCKED_AST',
        rowsReturned: 0,
        durationMs: Date.now() - t0,
        errorCode: code,
      });
      throw err;
    }

    const cap = Math.max(1, Math.min(50000, input.limit ?? 500));
    const wrappedSql = `SELECT * FROM (${prepared.preparedSql}) AS _rpt_q LIMIT ${cap + 1}`;

    try {
      const res = await this.withReadOnlySandbox(ctx, input.timeoutMs ?? 15000, async (client) => {
        return client.query(wrappedSql, prepared.bindValues);
      });

      const hasMore = res.rows.length > cap;
      const rows = hasMore ? res.rows.slice(0, cap) : res.rows;
      const columns = res.fields.map((f) => f.name);
      const durationMs = Date.now() - t0;

      const execId = await this.recordQueryExecutionLog(ctx, {
        queryId: input.queryId ?? null,
        sourceChannel: channel,
        sqlHashSha256: prepared.sqlHashSha256,
        parameters: prepared.resolvedParameters,
        status: 'SUCCESS',
        rowsReturned: rows.length,
        durationMs,
      });

      return {
        execId,
        queryId: input.queryId ?? undefined,
        queryName: input.queryName,
        columns,
        rows,
        rowCount: rows.length,
        hasMore,
        durationMs,
        sqlHashSha256: prepared.sqlHashSha256,
        resolvedParameters: prepared.resolvedParameters,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error ejecutando consulta';
      const isTimeout = /statement timeout/i.test(msg);
      await this.recordQueryExecutionLog(ctx, {
        queryId: input.queryId ?? null,
        sourceChannel: channel,
        sqlHashSha256: prepared.sqlHashSha256,
        parameters: prepared.resolvedParameters,
        status: isTimeout ? 'TIMEOUT' : 'ERROR',
        rowsReturned: 0,
        durationMs: Date.now() - t0,
        errorCode: isTimeout ? 'RPT_QUERY_TIMEOUT' : 'RPT_QUERY_EXEC_ERROR',
      });
      throw new ReportingApiError(
        isTimeout ? 408 : 400,
        isTimeout ? 'RPT_QUERY_TIMEOUT' : 'RPT_QUERY_EXEC_ERROR',
        msg
      );
    }
  }

  async executeSavedQuery(
    ctx: Mod02Context,
    queryId: number,
    input?: {
      parameters?: Record<string, unknown>;
      limit?: number;
      rights?: ReportingAccessRights;
    }
  ): Promise<QueryExecResultDto> {
    await this.ensureCompanyReportingBootstrapped(ctx);
    const rights = input?.rights ?? DEFAULT_RIGHTS;

    const queryRow = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT q.*, c.permission_group_mask
         FROM rpt_saved_queries q
         JOIN rpt_query_categories c ON c.category_id = q.category_id AND c.company_id = q.company_id
         WHERE q.company_id = $1 AND q.query_id = $2`,
        [ctx.companyId, queryId]
      );
      if (!r.rows.length) {
        throw new ReportingApiError(404, 'RPT_QUERY_NOT_FOUND', 'Consulta guardada no encontrada.');
      }
      return r.rows[0];
    });

    const catMask = Number(queryRow.permission_group_mask);
    if (!rights.isSuperuser && (rights.queryGroupMask & catMask) === 0) {
      throw new ReportingApiError(
        403,
        'RPT_QUERY_GROUP_DENIED',
        'El usuario no pertenece a ningún grupo autorizado para esta categoría de consulta.'
      );
    }

    return this.executeAdHocQuery(ctx, {
      sqlText: String(queryRow.sql_text),
      parametersSchema: Array.isArray(queryRow.parameters_schema_json)
        ? queryRow.parameters_schema_json
        : [],
      parameters: input?.parameters ?? {},
      limit: input?.limit ?? Number(queryRow.max_rows ?? 500),
      timeoutMs: Number(queryRow.timeout_ms ?? 15000),
      queryId,
      queryName: String(queryRow.name),
      sourceChannel: 'QUERY_MANAGER',
      rights,
    });
  }

  async exportQueryStream(
    ctx: Mod02Context,
    input: {
      queryId?: number;
      sqlText?: string;
      parameters?: Record<string, unknown>;
      format: 'CSV' | 'XLSX' | 'PDF';
      sheetName?: string;
      rights?: ReportingAccessRights;
    }
  ): Promise<{
    buffer: Buffer;
    contentType: string;
    filename: string;
    rowCount: number;
  }> {
    await this.ensureCompanyReportingBootstrapped(ctx);
    const rights = input.rights ?? DEFAULT_RIGHTS;

    let sqlText = input.sqlText ?? '';
    let schema: QueryParamDef[] = [];
    let title = input.sheetName ?? 'Reporte_Sitto';
    let timeoutMs = 20000;

    if (input.queryId) {
      const row = await withMod02CompanyTx(this.pool, ctx, async (client) => {
        const res = await client.query(
          `SELECT * FROM rpt_saved_queries WHERE company_id = $1 AND query_id = $2`,
          [ctx.companyId, input.queryId]
        );
        if (!res.rows.length) {
          throw new ReportingApiError(404, 'RPT_QUERY_NOT_FOUND', 'Consulta no encontrada.');
        }
        return res.rows[0];
      });
      sqlText = String(row.sql_text);
      schema = Array.isArray(row.parameters_schema_json) ? row.parameters_schema_json : [];
      title = input.sheetName ?? String(row.query_code);
      timeoutMs = Number(row.timeout_ms ?? 20000);
    }

    const prepared = validateAndPrepareSandboxedSql({
      rawSql: sqlText,
      parametersSchema: schema,
      parameterValues: input.parameters ?? {},
      hasConfidentialAccess: rights.hasConfidentialAccess,
      hasHrSalaryAccess: rights.hasHrSalaryAccess,
    });

    const t0 = Date.now();
    // Streaming con Cursor Server-Side PostgreSQL en lotes de 1.000 filas
    const { columns, allRows } = await this.withReadOnlySandbox(
      ctx,
      timeoutMs,
      async (client) => {
        const curName = 'rpt_stream_cur';
        await client.query(
          `DECLARE ${curName} NO SCROLL CURSOR FOR ${prepared.preparedSql}`,
          prepared.bindValues
        );
        let cols: string[] = [];
        const collected: Array<Record<string, unknown>> = [];
        while (true) {
          const batch = await client.query(`FETCH 1000 FROM ${curName}`);
          if (cols.length === 0 && batch.fields.length > 0) {
            cols = batch.fields.map((f) => f.name);
          }
          if (batch.rows.length === 0) break;
          for (const row of batch.rows) {
            collected.push(row);
          }
          if (batch.rows.length < 1000) break;
        }
        await client.query(`CLOSE ${curName}`);
        return { columns: cols, allRows: collected };
      }
    );

    await this.recordQueryExecutionLog(ctx, {
      queryId: input.queryId ?? null,
      sourceChannel: 'QUERY_MANAGER',
      sqlHashSha256: prepared.sqlHashSha256,
      parameters: prepared.resolvedParameters,
      status: 'SUCCESS',
      rowsReturned: allRows.length,
      durationMs: Date.now() - t0,
    });

    if (input.format === 'XLSX') {
      const buffer = buildOpenXmlXlsxBuffer(title, columns, allRows);
      return {
        buffer,
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        filename: `${title}.xlsx`,
        rowCount: allRows.length,
      };
    }

    if (input.format === 'PDF') {
      const lines = allRows.slice(0, 45).map((r) =>
        columns.map((c) => `${c}: ${r[c] ?? ''}`).join(' | ')
      );
      const buffer = buildSimplePdfBuffer(
        `Sitto ERP — ${title}`,
        `Filas exportadas: ${allRows.length}`,
        lines
      );
      return {
        buffer,
        contentType: 'application/pdf',
        filename: `${title}.pdf`,
        rowCount: allRows.length,
      };
    }

    const buffer = buildCsvBuffer(columns, allRows);
    return {
      buffer,
      contentType: 'text/csv; charset=utf-8',
      filename: `${title}.csv`,
      rowCount: allRows.length,
    };
  }

  async listExecutionLogs(ctx: Mod02Context, limit = 30): Promise<QueryExecutionLogDto[]> {
    await this.ensureCompanyReportingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT exec_id, user_id, query_id, source_channel, sql_hash_sha256, status,
                rows_returned, duration_ms, error_code, executed_at
         FROM rpt_query_execution_logs
         WHERE company_id = $1
         ORDER BY exec_id DESC LIMIT $2`,
        [ctx.companyId, limit]
      );
      return res.rows.map((r) => ({
        execId: Number(r.exec_id),
        userId: Number(r.user_id),
        queryId: r.query_id !== null ? Number(r.query_id) : null,
        sourceChannel: String(r.source_channel),
        sqlHashSha256: String(r.sql_hash_sha256),
        status: String(r.status),
        rowsReturned: Number(r.rows_returned),
        durationMs: Number(r.duration_ms),
        errorCode: r.error_code ? String(r.error_code) : null,
        executedAt: new Date(r.executed_at).toISOString(),
      }));
    });
  }

  // --------------------------------------------------------------------------
  // 3. GESTOR DE LAYOUTS, PRECEDENCIA Y SECUENCIAS DE IMPRESIÓN (§3.4)
  // --------------------------------------------------------------------------

  async listLayouts(ctx: Mod02Context): Promise<LayoutTemplateDto[]> {
    await this.ensureCompanyReportingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM rpt_layout_templates WHERE company_id = $1 AND is_active = TRUE ORDER BY layout_id ASC`,
        [ctx.companyId]
      );
      return res.rows.map((r) => ({
        layoutId: Number(r.layout_id),
        companyId: Number(r.company_id),
        layoutCode: String(r.layout_code),
        name: String(r.name),
        targetObjType: Number(r.target_obj_type),
        docSubtype: String(r.doc_subtype),
        engineType: r.engine_type,
        languageCode: String(r.language_code),
        paperSize: String(r.paper_size),
        orientation: r.orientation,
        templateSource: String(r.template_source),
        isSystemLayout: Boolean(r.is_system_layout),
        isActive: Boolean(r.is_active),
      }));
    });
  }

  async createLayout(
    ctx: Mod02Context,
    input: {
      layoutCode: string;
      name: string;
      targetObjType: number;
      docSubtype?: string;
      engineType?: 'HTML_PDF' | 'TYPST_PDF' | 'ZPL_LABEL' | 'XLSX_TEMPLATE';
      paperSize?: string;
      orientation?: 'PORTRAIT' | 'LANDSCAPE';
      templateSource: string;
    }
  ): Promise<LayoutTemplateDto> {
    await this.ensureCompanyReportingBootstrapped(ctx);
    validateLayoutTemplateNoSsrf(input.templateSource);

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO rpt_layout_templates (
           company_id, layout_code, name, target_obj_type, doc_subtype, engine_type,
           paper_size, orientation, template_source, is_system_layout, created_by, updated_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,FALSE,$10,$10)
         ON CONFLICT (company_id, layout_code) DO UPDATE SET
           name = EXCLUDED.name,
           template_source = EXCLUDED.template_source,
           engine_type = EXCLUDED.engine_type,
           updated_at = NOW(),
           updated_by = $10,
           version = rpt_layout_templates.version + 1
         RETURNING *`,
        [
          ctx.companyId,
          input.layoutCode.trim().toUpperCase(),
          input.name.trim(),
          input.targetObjType,
          input.docSubtype ?? 'STANDARD',
          input.engineType ?? 'HTML_PDF',
          input.paperSize ?? 'A4',
          input.orientation ?? 'PORTRAIT',
          input.templateSource,
          ctx.userId,
        ]
      );
      const r = res.rows[0];
      return {
        layoutId: Number(r.layout_id),
        companyId: Number(r.company_id),
        layoutCode: String(r.layout_code),
        name: String(r.name),
        targetObjType: Number(r.target_obj_type),
        docSubtype: String(r.doc_subtype),
        engineType: r.engine_type,
        languageCode: String(r.language_code),
        paperSize: String(r.paper_size),
        orientation: r.orientation,
        templateSource: String(r.template_source),
        isSystemLayout: Boolean(r.is_system_layout),
        isActive: Boolean(r.is_active),
      };
    });
  }

  async listLayoutDefaults(ctx: Mod02Context): Promise<LayoutDefaultDto[]> {
    await this.ensureCompanyReportingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT d.*, t.layout_code, t.name AS layout_name
         FROM rpt_layout_defaults d
         JOIN rpt_layout_templates t ON t.layout_id = d.layout_id AND t.company_id = d.company_id
         WHERE d.company_id = $1
         ORDER BY d.target_obj_type ASC, d.default_id ASC`,
        [ctx.companyId]
      );
      return res.rows.map((r) => ({
        defaultId: Number(r.default_id),
        targetObjType: Number(r.target_obj_type),
        docSubtype: String(r.doc_subtype),
        scopeType: r.scope_type,
        scopeEntityId: Number(r.scope_entity_id),
        layoutId: Number(r.layout_id),
        layoutCode: String(r.layout_code),
        layoutName: String(r.layout_name),
      }));
    });
  }

  async upsertLayoutDefault(
    ctx: Mod02Context,
    input: {
      targetObjType: number;
      docSubtype?: string;
      scopeType: 'COMPANY' | 'BRANCH' | 'USER' | 'BUSINESS_PARTNER';
      scopeEntityId?: number;
      layoutId: number;
    }
  ): Promise<LayoutDefaultDto> {
    await this.ensureCompanyReportingBootstrapped(ctx);
    const entityId = input.scopeType === 'COMPANY' ? 0 : Number(input.scopeEntityId ?? 0);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const up = await client.query(
        `INSERT INTO rpt_layout_defaults (
           company_id, target_obj_type, doc_subtype, scope_type, scope_entity_id, layout_id
         ) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (company_id, target_obj_type, doc_subtype, scope_type, scope_entity_id)
         DO UPDATE SET layout_id = EXCLUDED.layout_id
         RETURNING *`,
        [
          ctx.companyId,
          input.targetObjType,
          input.docSubtype ?? 'STANDARD',
          input.scopeType,
          entityId,
          input.layoutId,
        ]
      );
      const r = up.rows[0];
      return {
        defaultId: Number(r.default_id),
        targetObjType: Number(r.target_obj_type),
        docSubtype: String(r.doc_subtype),
        scopeType: r.scope_type,
        scopeEntityId: Number(r.scope_entity_id),
        layoutId: Number(r.layout_id),
      };
    });
  }

  async listPrintSequences(ctx: Mod02Context): Promise<PrintSequenceDto[]> {
    await this.ensureCompanyReportingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM rpt_print_sequences WHERE company_id = $1 AND is_active = TRUE ORDER BY sequence_id ASC`,
        [ctx.companyId]
      );
      return res.rows.map((r) => ({
        sequenceId: Number(r.sequence_id),
        name: String(r.name),
        targetObjType: Number(r.target_obj_type),
        steps: Array.isArray(r.steps_json) ? r.steps_json : [],
        isActive: Boolean(r.is_active),
      }));
    });
  }

  async createPrintSequence(
    ctx: Mod02Context,
    input: {
      name: string;
      targetObjType: number;
      steps: Array<{ order: number; layoutId: number; copies: number }>;
    }
  ): Promise<PrintSequenceDto> {
    await this.ensureCompanyReportingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO rpt_print_sequences (company_id, name, target_obj_type, steps_json)
         VALUES ($1,$2,$3,$4::jsonb)
         ON CONFLICT (company_id, target_obj_type, name) DO UPDATE SET steps_json = EXCLUDED.steps_json
         RETURNING *`,
        [ctx.companyId, input.name.trim(), input.targetObjType, JSON.stringify(input.steps)]
      );
      const r = res.rows[0];
      return {
        sequenceId: Number(r.sequence_id),
        name: String(r.name),
        targetObjType: Number(r.target_obj_type),
        steps: Array.isArray(r.steps_json) ? r.steps_json : [],
        isActive: Boolean(r.is_active),
      };
    });
  }

  async renderDocument(
    ctx: Mod02Context,
    input: {
      objType: number;
      docEntry: string | number;
      bpId?: number | null;
      branchId?: number | null;
      layoutId?: number | null;
      docSubtype?: string;
      format?: 'PDF' | 'ZPL' | 'HTML';
    }
  ): Promise<{
    resolvedLayoutId: number;
    resolvedLayoutCode: string;
    resolvedScope: 'EXPLICIT' | 'BUSINESS_PARTNER' | 'USER' | 'BRANCH' | 'COMPANY' | 'SYSTEM';
    engineType: string;
    mimeType: string;
    pdfBase64?: string;
    renderedText: string;
  }> {
    await this.ensureCompanyReportingBootstrapped(ctx);
    const docSubtype = input.docSubtype ?? 'STANDARD';

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      let chosenLayout: Record<string, unknown> | null = null;
      let resolvedScope:
        | 'EXPLICIT'
        | 'BUSINESS_PARTNER'
        | 'USER'
        | 'BRANCH'
        | 'COMPANY'
        | 'SYSTEM' = 'SYSTEM';

      if (input.layoutId) {
        const exp = await client.query(
          `SELECT * FROM rpt_layout_templates WHERE company_id = $1 AND layout_id = $2`,
          [ctx.companyId, input.layoutId]
        );
        if (exp.rows.length) {
          chosenLayout = exp.rows[0];
          resolvedScope = 'EXPLICIT';
        }
      }

      if (!chosenLayout) {
        // Precedencia estricta: BUSINESS_PARTNER > USER > BRANCH > COMPANY
        const scopeChecks: Array<{
          scope: 'BUSINESS_PARTNER' | 'USER' | 'BRANCH' | 'COMPANY';
          entityId: number | null;
        }> = [
          { scope: 'BUSINESS_PARTNER', entityId: input.bpId ?? null },
          { scope: 'USER', entityId: ctx.userId },
          { scope: 'BRANCH', entityId: input.branchId ?? ctx.branchId ?? null },
          { scope: 'COMPANY', entityId: 0 },
        ];

        for (const check of scopeChecks) {
          if (check.entityId === null) continue;
          const match = await client.query(
            `SELECT t.*
             FROM rpt_layout_defaults d
             JOIN rpt_layout_templates t ON t.layout_id = d.layout_id AND t.company_id = d.company_id
             WHERE d.company_id = $1
               AND d.target_obj_type = $2
               AND d.doc_subtype = $3
               AND d.scope_type = $4
               AND d.scope_entity_id = $5
             LIMIT 1`,
            [ctx.companyId, input.objType, docSubtype, check.scope, check.entityId]
          );
          if (match.rows.length) {
            chosenLayout = match.rows[0];
            resolvedScope = check.scope;
            break;
          }
        }
      }

      if (!chosenLayout) {
        const sys = await client.query(
          `SELECT * FROM rpt_layout_templates
           WHERE company_id = $1 AND target_obj_type = $2 AND is_active = TRUE
           ORDER BY is_system_layout DESC, layout_id ASC LIMIT 1`,
          [ctx.companyId, input.objType]
        );
        if (!sys.rows.length) {
          throw new ReportingApiError(
            404,
            'RPT_LAYOUT_NOT_FOUND',
            `No hay plantilla registrada para objType ${input.objType}.`
          );
        }
        chosenLayout = sys.rows[0];
        resolvedScope = 'SYSTEM';
      }

      const resolvedLayout = chosenLayout;
      if (!resolvedLayout) {
        throw new ReportingApiError(404, 'RPT_LAYOUT_NOT_FOUND', 'No se pudo resolver plantilla de impresión.');
      }
      const templateSource = String(resolvedLayout.template_source);
      validateLayoutTemplateNoSsrf(templateSource);

      const comp = await client.query(
        `SELECT legal_name, tax_id FROM adm_companies WHERE company_id = $1`,
        [ctx.companyId]
      );
      const companyName = String(comp.rows[0]?.legal_name ?? 'Empresa Sitto ERP');
      const taxId = String(comp.rows[0]?.tax_id ?? '80091234-9');

      let docNumber = `DOC-${input.objType}-${input.docEntry}`;
      let bpName = 'Cliente Corporativo';
      let docDate = isoDate(new Date());
      let totalDisplay = 'Gs. 0';

      if (input.objType === 13 || input.objType === 15 || input.objType === 17 || input.objType === 23) {
        let foundRealInvoice = false;
        if (input.objType === 13) {
          const slsChk = await client.query(
            `SELECT to_regclass('public.sls_invoices') IS NOT NULL AS ok`
          );
          if (slsChk.rows[0]?.ok) {
            const slsRes = await client.query(
              `SELECT doc_num, bp_name, posting_date, currency_code, doc_total_doc, doc_total_lc
               FROM sls_invoices
               WHERE company_id = $1
                 AND (doc_entry::TEXT = $2 OR doc_num::TEXT = $2 OR ('FV-' || LPAD(doc_num::TEXT, 6, '0')) = $2)
               LIMIT 1`,
              [ctx.companyId, String(input.docEntry)]
            );
            if (slsRes.rows.length) {
              const s = slsRes.rows[0];
              docNumber = `FV-${String(s.doc_num).padStart(6, '0')}`;
              bpName = String(s.bp_name);
              docDate = isoDate(s.posting_date ?? new Date());
              totalDisplay = `${s.currency_code} ${s.doc_total_doc} (Gs. ${s.doc_total_lc})`;
              foundRealInvoice = true;
            }
          }
        }
        if (!foundRealInvoice) {
          const flow = await client.query(
            `SELECT flow_code, bp_name, quotation_number, order_number, delivery_number,
                    invoice_number, invoice_date, total_lc, total_fc, currency_code
             FROM demo_o2c_flows
             WHERE company_id = $1 AND (flow_id::TEXT = $2 OR flow_code = $2 OR invoice_number = $2)
             LIMIT 1`,
            [ctx.companyId, String(input.docEntry)]
          );
          if (flow.rows.length) {
            const f = flow.rows[0];
            docNumber = String(
              f.invoice_number ?? f.delivery_number ?? f.order_number ?? f.quotation_number ?? f.flow_code
            );
            bpName = String(f.bp_name);
            docDate = isoDate(f.invoice_date ?? new Date());
            totalDisplay = `${f.currency_code} ${f.total_fc} (Gs. ${f.total_lc})`;
          }
        }
      }

      const interpolated = templateSource
        .replace(/\{\{companyName\}\}/g, companyName)
        .replace(/\{\{taxId\}\}/g, taxId)
        .replace(/\{\{docNumber\}\}/g, docNumber)
        .replace(/\{\{bpName\}\}/g, bpName)
        .replace(/\{\{docDate\}\}/g, docDate)
        .replace(/\{\{totalDisplay\}\}/g, totalDisplay);

      const engineType = String(resolvedLayout.engine_type);
      if (input.format === 'ZPL' || engineType === 'ZPL_LABEL') {
        const zpl = interpolated.includes('^XA')
          ? interpolated
          : buildZplLabel({ title: companyName, code: docNumber, subline: bpName });
        return {
          resolvedLayoutId: Number(resolvedLayout.layout_id),
          resolvedLayoutCode: String(resolvedLayout.layout_code),
          resolvedScope,
          engineType,
          mimeType: 'application/x-zpl',
          renderedText: zpl,
        };
      }

      const pdfBuf = buildSimplePdfBuffer(
        `${companyName} (RUC ${taxId})`,
        `${resolvedLayout.name} · ${docNumber}`,
        [
          `Documento: ${docNumber}`,
          `Socio: ${bpName}`,
          `Fecha: ${docDate}`,
          `Importe: ${totalDisplay}`,
          `Plantilla resuelta: ${resolvedLayout.layout_code} (${resolvedScope})`,
        ]
      );

      return {
        resolvedLayoutId: Number(resolvedLayout.layout_id),
        resolvedLayoutCode: String(resolvedLayout.layout_code),
        resolvedScope,
        engineType,
        mimeType: input.format === 'HTML' ? 'text/html; charset=utf-8' : 'application/pdf',
        pdfBase64: pdfBuf.toString('base64'),
        renderedText: interpolated,
      };
    });
  }

  // --------------------------------------------------------------------------
  // 4. CAPA SEMÁNTICA, PIVOT INTERACTIVO, KPIs Y DASHBOARDS (§3.3)
  // --------------------------------------------------------------------------

  async listSemanticModels(ctx: Mod02Context): Promise<SemanticModelDto[]> {
    await this.ensureCompanyReportingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM rpt_semantic_models WHERE company_id = $1 ORDER BY model_id ASC`,
        [ctx.companyId]
      );
      return res.rows.map((r) => ({
        modelId: Number(r.model_id),
        modelCode: String(r.model_code),
        name: String(r.name),
        moduleCode: String(r.module_code),
        dbViewName: String(r.db_view_name),
        requiredPermission: String(r.required_permission),
        dimensions: Array.isArray(r.dimensions_json) ? r.dimensions_json : [],
        measures: Array.isArray(r.measures_json) ? r.measures_json : [],
        refreshStrategy: String(r.refresh_strategy),
        isAiEnabled: Boolean(r.is_ai_enabled),
      }));
    });
  }

  async executePivot(
    ctx: Mod02Context,
    input: {
      modelCode: string;
      rowDimensions: string[];
      colDimension?: string | null;
      measureField: string;
      agg?: 'SUM' | 'AVG' | 'COUNT' | 'MIN' | 'MAX';
      rights?: ReportingAccessRights;
    }
  ): Promise<{
    modelCode: string;
    columns: string[];
    rows: Array<Record<string, unknown>>;
    grandTotal: string;
  }> {
    await this.ensureCompanyReportingBootstrapped(ctx);
    const models = await this.listSemanticModels(ctx);
    const model = models.find((m) => m.modelCode === input.modelCode);
    if (!model) {
      throw new ReportingApiError(
        404,
        'RPT_SEMANTIC_MODEL_NOT_FOUND',
        `Modelo semántico '${input.modelCode}' no encontrado.`
      );
    }

    const allowedDims = new Set(model.dimensions.map((d) => d.field));
    const measureDef = model.measures.find((m) => m.field === input.measureField);
    if (!measureDef) {
      throw new ReportingApiError(
        400,
        'RPT_INVALID_MEASURE',
        `Medida '${input.measureField}' no válida para ${model.modelCode}.`
      );
    }

    const groupFields = [...input.rowDimensions];
    if (input.colDimension) groupFields.push(input.colDimension);
    for (const f of groupFields) {
      if (!allowedDims.has(f)) {
        throw new ReportingApiError(400, 'RPT_INVALID_DIMENSION', `Dimensión '${f}' no permitida.`);
      }
    }

    // Regla Edge Case #7: Prohibido sumar moneda documento sin agrupar por currency_code
    if (measureDef.requiresCurrencyGroup && !groupFields.includes('currency_code')) {
      throw new ReportingApiError(
        422,
        'RPT_CURRENCY_GROUP_REQUIRED',
        'Para agregar montos en moneda de documento debe incluir currency_code en las dimensiones.'
      );
    }

    const aggFn = input.agg ?? measureDef.defaultAgg;
    if (!['SUM', 'AVG', 'COUNT', 'MIN', 'MAX'].includes(aggFn)) {
      throw new ReportingApiError(400, 'RPT_INVALID_AGG', 'Agregación no válida.');
    }

    const rights = input.rights ?? DEFAULT_RIGHTS;
    const confidentialFilter =
      model.modelCode === 'SEM_GL_BALANCES' && !rights.hasConfidentialAccess
        ? ' WHERE is_confidential = FALSE'
        : '';

    const selectGroup = groupFields.length > 0 ? `${groupFields.join(', ')}, ` : '';
    const groupBy = groupFields.length > 0 ? ` GROUP BY ${groupFields.join(', ')}` : '';
    const orderBy = groupFields.length > 0 ? ` ORDER BY metric_val DESC` : '';
    const sql = `SELECT ${selectGroup}COALESCE(${aggFn}(${measureDef.field}), 0)::NUMERIC(19,4) AS metric_val FROM ${model.dbViewName}${confidentialFilter}${groupBy}${orderBy} LIMIT 200`;

    const res = await this.withReadOnlySandbox(ctx, 10000, async (client) => {
      return client.query(sql);
    });

    let total = ErpDecimal.zero(4);
    for (const r of res.rows) {
      total = total.add(ErpDecimal.from(String(r.metric_val), 4));
    }

    return {
      modelCode: model.modelCode,
      columns: [...groupFields, 'metric_val'],
      rows: res.rows,
      grandTotal:
        aggFn === 'AVG' && res.rows.length > 0
          ? total.div(res.rows.length, 2).toFixed(2)
          : total.toFixed(2),
    };
  }

  async listKpis(ctx: Mod02Context): Promise<KpiDto[]> {
    await this.ensureCompanyReportingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM rpt_kpis WHERE company_id = $1 AND is_active = TRUE ORDER BY kpi_id ASC`,
        [ctx.companyId]
      );
      return res.rows.map((r) => ({
        kpiId: Number(r.kpi_id),
        code: String(r.code),
        name: String(r.name),
        description: r.description ? String(r.description) : null,
        semanticModelId: r.semantic_model_id !== null ? Number(r.semantic_model_id) : null,
        savedQueryId: r.saved_query_id !== null ? Number(r.saved_query_id) : null,
        valueMeasureField: String(r.value_measure_field),
        valueAggregation: r.value_aggregation,
        dateDimensionField: r.date_dimension_field ? String(r.date_dimension_field) : null,
        timeRangePreset: String(r.time_range_preset),
        comparisonPreset: r.comparison_preset ? String(r.comparison_preset) : null,
        goalValue: r.goal_value !== null ? String(r.goal_value) : null,
        goalDirection: r.goal_direction,
        thresholdWarningVal:
          r.threshold_warning_val !== null ? String(r.threshold_warning_val) : null,
        thresholdCriticalVal:
          r.threshold_critical_val !== null ? String(r.threshold_critical_val) : null,
        unitFormat: r.unit_format,
      }));
    });
  }

  async createKpi(
    ctx: Mod02Context,
    input: {
      code: string;
      name: string;
      description?: string;
      semanticModelCode?: string;
      valueMeasureField: string;
      valueAggregation?: 'SUM' | 'AVG' | 'COUNT' | 'MIN' | 'MAX';
      dateDimensionField?: string | null;
      timeRangePreset?: string;
      comparisonPreset?: string;
      goalValue?: string;
      goalDirection?: 'HIGHER_IS_BETTER' | 'LOWER_IS_BETTER';
      thresholdWarningVal?: string;
      thresholdCriticalVal?: string;
      unitFormat?: 'CURRENCY' | 'PERCENT' | 'NUMBER' | 'DAYS' | 'HOURS';
    }
  ): Promise<KpiDto> {
    await this.ensureCompanyReportingBootstrapped(ctx);
    const models = await this.listSemanticModels(ctx);
    const model = models.find(
      (m) => m.modelCode === (input.semanticModelCode ?? 'SEM_SALES_ANALYSIS')
    );
    if (!model) {
      throw new ReportingApiError(404, 'RPT_MODEL_NOT_FOUND', 'Modelo semántico no encontrado.');
    }

    const validatedSpec = validateKpiSpecAgainstModel({
      measuresRaw: model.measures,
      dimensionsRaw: model.dimensions,
      valueMeasureField: input.valueMeasureField,
      valueAggregation: input.valueAggregation ?? 'SUM',
      dateDimensionField: input.dateDimensionField ?? null,
    });

    const kpiId = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO rpt_kpis (
           company_id, code, name, description, semantic_model_id,
           value_measure_field, value_aggregation, date_dimension_field,
           time_range_preset, comparison_preset, goal_value, goal_direction,
           threshold_warning_val, threshold_critical_val, unit_format, created_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
         ON CONFLICT (company_id, code) DO UPDATE SET
           name = EXCLUDED.name,
           goal_value = EXCLUDED.goal_value,
           threshold_warning_val = EXCLUDED.threshold_warning_val,
           threshold_critical_val = EXCLUDED.threshold_critical_val
         RETURNING kpi_id`,
        [
          ctx.companyId,
          input.code.trim().toUpperCase(),
          input.name.trim(),
          input.description ?? null,
          model.modelId,
          validatedSpec.measure,
          validatedSpec.agg,
          validatedSpec.dateField,
          input.timeRangePreset ?? 'ALL_TIME',
          input.comparisonPreset ?? 'NONE',
          input.goalValue ?? null,
          input.goalDirection ?? 'HIGHER_IS_BETTER',
          input.thresholdWarningVal ?? null,
          input.thresholdCriticalVal ?? null,
          input.unitFormat ?? 'CURRENCY',
          ctx.userId,
        ]
      );
      return Number(res.rows[0].kpi_id);
    });
    const list = await this.listKpis(ctx);
    return list.find((k) => k.kpiId === kpiId)!;
  }

  async evaluateKpi(
    ctx: Mod02Context,
    kpiId: number,
    options?: {
      referenceDateIso?: string;
      overrideComparison?: 'PREVIOUS_PERIOD' | 'NONE';
    }
  ): Promise<KpiEvalDto> {
    await this.ensureCompanyReportingBootstrapped(ctx);
    const kpiRow = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT k.*, m.db_view_name, m.measures_json, m.dimensions_json
         FROM rpt_kpis k
         LEFT JOIN rpt_semantic_models m ON m.model_id = k.semantic_model_id
         WHERE k.company_id = $1 AND k.kpi_id = $2`,
        [ctx.companyId, kpiId]
      );
      if (!r.rows.length) {
        throw new ReportingApiError(404, 'RPT_KPI_NOT_FOUND', 'KPI no encontrado.');
      }
      return r.rows[0];
    });

    const viewName = String(kpiRow.db_view_name ?? 'analytics.sem_sales_analysis').trim();
    if (!SAFE_ANALYTICS_VIEW_RE.test(viewName)) {
      throw new ReportingApiError(
        400,
        'RPT_INVALID_SEMANTIC_VIEW',
        'La vista semántica del KPI no es válida.'
      );
    }

    const validatedKpi = validateKpiSpecAgainstModel({
      measuresRaw: kpiRow.measures_json,
      dimensionsRaw: kpiRow.dimensions_json,
      valueMeasureField: String(kpiRow.value_measure_field ?? ''),
      valueAggregation: String(kpiRow.value_aggregation ?? 'SUM'),
      dateDimensionField: kpiRow.date_dimension_field
        ? String(kpiRow.date_dimension_field)
        : null,
    });
    const measure = validatedKpi.measure;
    const agg = validatedKpi.agg;
    const dateField = validatedKpi.dateField;
    const preset = String(kpiRow.time_range_preset);
    const refDate = options?.referenceDateIso ?? new Date().toISOString().slice(0, 10);

    let fromDate = '2026-01-01';
    let toDate = '2026-12-31';
    let prevFrom = '2025-01-01';
    let prevTo = '2025-12-31';

    if (preset === 'MTD' || preset === 'CURRENT_MONTH') {
      fromDate = resolveDateMacro('$CURRENT_MONTH_START', refDate);
      toDate = refDate;
      prevFrom = resolveDateMacro('$PREVIOUS_MONTH_START', refDate);
      prevTo = resolveDateMacro('$PREVIOUS_MONTH_END', refDate);
    } else if (preset === 'PREVIOUS_MONTH') {
      fromDate = resolveDateMacro('$PREVIOUS_MONTH_START', refDate);
      toDate = resolveDateMacro('$PREVIOUS_MONTH_END', refDate);
    }

    const runMetric = async (dFrom: string, dTo: string): Promise<ErpDecimal> => {
      const where =
        dateField && preset !== 'ALL_TIME'
          ? ` WHERE "${dateField}" BETWEEN $1::DATE AND $2::DATE`
          : '';
      const params = dateField && preset !== 'ALL_TIME' ? [dFrom, dTo] : [];
      const sql = `SELECT COALESCE(${agg}("${measure}"), 0)::NUMERIC(19,4) AS val FROM ${viewName}${where}`;
      const res = await this.withReadOnlySandbox(ctx, 8000, async (client) => {
        return client.query(sql, params);
      });
      return ErpDecimal.from(String(res.rows[0]?.val ?? '0'), 4);
    };

    const current = await runMetric(fromDate, toDate);
    const comparisonMode =
      options?.overrideComparison ?? String(kpiRow.comparison_preset ?? 'NONE');

    let compVal: ErpDecimal | null = null;
    let deltaPct: ErpDecimal | null = null;
    if (comparisonMode === 'PREVIOUS_PERIOD' && dateField) {
      compVal = await runMetric(prevFrom, prevTo);
      if (!compVal.isZero()) {
        deltaPct = current
          .sub(compVal)
          .div(compVal.abs(), 4)
          .mul(100)
          .round(2);
      } else if (!current.isZero()) {
        deltaPct = ErpDecimal.from('100', 2);
      } else {
        deltaPct = ErpDecimal.zero(2);
      }
    }

    // Semáforo
    let statusLight: 'GREEN' | 'YELLOW' | 'RED' | 'NEUTRAL' = 'NEUTRAL';
    const warnStr = kpiRow.threshold_warning_val ? String(kpiRow.threshold_warning_val) : null;
    const critStr = kpiRow.threshold_critical_val ? String(kpiRow.threshold_critical_val) : null;
    if (warnStr !== null && critStr !== null) {
      const warn = ErpDecimal.from(warnStr, 4);
      const crit = ErpDecimal.from(critStr, 4);
      if (kpiRow.goal_direction === 'HIGHER_IS_BETTER') {
        if (current.gte(warn)) statusLight = 'GREEN';
        else if (current.gte(crit)) statusLight = 'YELLOW';
        else statusLight = 'RED';
      } else {
        if (current.lte(warn)) statusLight = 'GREEN';
        else if (current.lte(crit)) statusLight = 'YELLOW';
        else statusLight = 'RED';
      }
    }

    return {
      kpiId: Number(kpiRow.kpi_id),
      code: String(kpiRow.code),
      name: String(kpiRow.name),
      currentValue: current.round(kpiRow.unit_format === 'PERCENT' ? 2 : 0).toString(),
      comparisonValue: compVal
        ? compVal.round(kpiRow.unit_format === 'PERCENT' ? 2 : 0).toString()
        : null,
      deltaPct: deltaPct ? deltaPct.toFixed(2) : null,
      statusLight,
      unitFormat: String(kpiRow.unit_format),
      goalValue: kpiRow.goal_value !== null ? String(kpiRow.goal_value) : null,
      evaluatedPeriod: { from: fromDate, to: toDate },
    };
  }

  async listDashboards(ctx: Mod02Context): Promise<DashboardDto[]> {
    await this.ensureCompanyReportingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const dashes = await client.query(
        `SELECT * FROM rpt_dashboards WHERE company_id = $1 ORDER BY is_default_cockpit DESC, dashboard_id ASC`,
        [ctx.companyId]
      );
      const widgets = await client.query(
        `SELECT * FROM rpt_dashboard_widgets WHERE company_id = $1 ORDER BY widget_id ASC`,
        [ctx.companyId]
      );
      return dashes.rows.map((d) => ({
        dashboardId: Number(d.dashboard_id),
        code: String(d.code),
        name: String(d.name),
        description: d.description ? String(d.description) : null,
        visibility: String(d.visibility),
        isDefaultCockpit: Boolean(d.is_default_cockpit),
        widgets: widgets.rows
          .filter((w) => Number(w.dashboard_id) === Number(d.dashboard_id))
          .map((w) => ({
            widgetId: Number(w.widget_id),
            dashboardId: Number(w.dashboard_id),
            title: String(w.title),
            widgetType: String(w.widget_type),
            kpiId: w.kpi_id !== null ? Number(w.kpi_id) : null,
            semanticModelId: w.semantic_model_id !== null ? Number(w.semantic_model_id) : null,
            savedQueryId: w.saved_query_id !== null ? Number(w.saved_query_id) : null,
            chartConfig: w.chart_config_json ?? {},
            gridPosition: w.grid_position_json ?? { x: 0, y: 0, w: 4, h: 3 },
          })),
      }));
    });
  }

  async createDashboardAndWidget(
    ctx: Mod02Context,
    input: {
      code: string;
      name: string;
      description?: string;
      widgetTitle?: string;
      widgetType?: string;
      semanticModelCode?: string;
      kpiId?: number | null;
      chartConfig?: Record<string, unknown>;
    }
  ): Promise<DashboardDto> {
    await this.ensureCompanyReportingBootstrapped(ctx);
    const models = await this.listSemanticModels(ctx);
    const model = input.semanticModelCode
      ? models.find((m) => m.modelCode === input.semanticModelCode)
      : undefined;

    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const up = await client.query(
        `INSERT INTO rpt_dashboards (
           company_id, code, name, description, owner_user_id, visibility, created_by, updated_by
         ) VALUES ($1,$2,$3,$4,$5,'COMPANY_PUBLIC',$5,$5)
         ON CONFLICT (company_id, code) DO UPDATE SET name = EXCLUDED.name
         RETURNING dashboard_id`,
        [
          ctx.companyId,
          input.code.trim().toUpperCase(),
          input.name.trim(),
          input.description ?? null,
          ctx.userId,
        ]
      );
      const dashboardId = Number(up.rows[0].dashboard_id);
      if (input.widgetTitle) {
        await client.query(
          `INSERT INTO rpt_dashboard_widgets (
             dashboard_id, company_id, title, widget_type, kpi_id, semantic_model_id, chart_config_json, grid_position_json
           ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb)`,
          [
            dashboardId,
            ctx.companyId,
            input.widgetTitle.trim(),
            input.widgetType ?? 'BAR_CHART',
            input.kpiId ?? null,
            model?.modelId ?? null,
            JSON.stringify(input.chartConfig ?? {}),
            JSON.stringify({ x: 0, y: 0, w: 6, h: 3 }),
          ]
        );
      }
    });

    const list = await this.listDashboards(ctx);
    return list.find((d) => d.code === input.code.trim().toUpperCase()) ?? list[0];
  }

  async renderDashboard(
    ctx: Mod02Context,
    dashboardId: number,
    rights?: ReportingAccessRights
  ): Promise<{
    dashboard: DashboardDto;
    widgets: DashboardRenderWidgetResult[];
  }> {
    const dashes = await this.listDashboards(ctx);
    const dash = dashes.find((d) => d.dashboardId === dashboardId);
    if (!dash) {
      throw new ReportingApiError(404, 'RPT_DASHBOARD_NOT_FOUND', 'Dashboard no encontrado.');
    }
    const models = await this.listSemanticModels(ctx);

    const evaluatedWidgets = await Promise.all(
      dash.widgets.map(async (w: DashboardWidgetDto): Promise<DashboardRenderWidgetResult> => {
        if (w.kpiId) {
          const kpiEval = await this.evaluateKpi(ctx, w.kpiId);
          return {
            widgetId: w.widgetId,
            title: w.title,
            widgetType: w.widgetType,
            kpiEval,
            chartConfig: w.chartConfig,
            gridPosition: w.gridPosition,
          };
        }
        if (w.semanticModelId) {
          const m = models.find((x) => x.modelId === w.semanticModelId);
          if (m) {
            const dim = String(w.chartConfig.rowDimension ?? m.dimensions[0]?.field ?? '');
            const meas = String(w.chartConfig.measureField ?? m.measures[0]?.field ?? '');
            const piv = await this.executePivot(ctx, {
              modelCode: m.modelCode,
              rowDimensions: dim ? [dim] : [],
              measureField: meas,
              rights,
            });
            return {
              widgetId: w.widgetId,
              title: w.title,
              widgetType: w.widgetType,
              rows: piv.rows,
              columns: piv.columns,
              chartConfig: w.chartConfig,
              gridPosition: w.gridPosition,
            };
          }
        }
        if (w.savedQueryId) {
          const res = await this.executeSavedQuery(ctx, w.savedQueryId, { limit: 25, rights });
          return {
            widgetId: w.widgetId,
            title: w.title,
            widgetType: w.widgetType,
            rows: res.rows,
            columns: res.columns,
            chartConfig: w.chartConfig,
            gridPosition: w.gridPosition,
          };
        }
        return {
          widgetId: w.widgetId,
          title: w.title,
          widgetType: w.widgetType,
          chartConfig: w.chartConfig,
          gridPosition: w.gridPosition,
        };
      })
    );

    return { dashboard: dash, widgets: evaluatedWidgets };
  }

  // --------------------------------------------------------------------------
  // 5. INFORMES PROGRAMADOS Y MACROS DE FECHA (§3.4 / §6.6)
  // --------------------------------------------------------------------------

  async listSchedules(ctx: Mod02Context): Promise<{
    schedules: ScheduleDto[];
    runs: ScheduleRunDto[];
  }> {
    await this.ensureCompanyReportingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const sRes = await client.query(
        `SELECT * FROM rpt_schedules WHERE company_id = $1 ORDER BY schedule_id DESC`,
        [ctx.companyId]
      );
      const rRes = await client.query(
        `SELECT * FROM rpt_schedule_runs WHERE company_id = $1 ORDER BY run_id DESC LIMIT 30`,
        [ctx.companyId]
      );
      return {
        schedules: sRes.rows.map((r) => ({
          scheduleId: Number(r.schedule_id),
          name: String(r.name),
          reportSourceType: r.report_source_type,
          reportCode: r.report_code ? String(r.report_code) : null,
          savedQueryId: r.saved_query_id !== null ? Number(r.saved_query_id) : null,
          layoutId: r.layout_id !== null ? Number(r.layout_id) : null,
          outputFormat: r.output_format,
          parameters: r.parameters_json ?? {},
          cronExpression: String(r.cron_expression),
          timezoneIana: String(r.timezone_iana),
          recipientEmails: Array.isArray(r.recipient_emails) ? r.recipient_emails : [],
          sendIfEmpty: Boolean(r.send_if_empty),
          isActive: Boolean(r.is_active),
          lastRunAt: r.last_run_at ? new Date(r.last_run_at).toISOString() : null,
          nextRunAt: new Date(r.next_run_at).toISOString(),
        })),
        runs: rRes.rows.map((r) => ({
          runId: Number(r.run_id),
          scheduleId: Number(r.schedule_id),
          status: String(r.status),
          rowsCount: Number(r.rows_count),
          artifactStorageKey: r.artifact_storage_key ? String(r.artifact_storage_key) : null,
          errorMessage: r.error_message ? String(r.error_message) : null,
          startedAt: new Date(r.started_at).toISOString(),
          finishedAt: r.finished_at ? new Date(r.finished_at).toISOString() : null,
        })),
      };
    });
  }

  async createSchedule(
    ctx: Mod02Context,
    input: {
      name: string;
      reportSourceType: 'STANDARD_REPORT' | 'SAVED_QUERY' | 'LAYOUT_REPORT';
      reportCode?: string;
      savedQueryId?: number | null;
      outputFormat?: 'PDF' | 'XLSX' | 'CSV';
      parameters?: Record<string, unknown>;
      cronExpression?: string;
      recipientEmails?: string[];
      sendIfEmpty?: boolean;
    }
  ): Promise<ScheduleDto> {
    await this.ensureCompanyReportingBootstrapped(ctx);
    const id = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const ins = await client.query(
        `INSERT INTO rpt_schedules (
           company_id, name, report_source_type, report_code, saved_query_id,
           output_format, parameters_json, cron_expression, run_as_user_id,
           recipient_emails, send_if_empty, created_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10::varchar[],$11,$9)
         RETURNING schedule_id`,
        [
          ctx.companyId,
          input.name.trim(),
          input.reportSourceType,
          input.reportCode ?? null,
          input.savedQueryId ?? null,
          input.outputFormat ?? 'PDF',
          JSON.stringify(input.parameters ?? {}),
          input.cronExpression ?? '0 7 * * 1',
          ctx.userId,
          input.recipientEmails ?? ['gerencia@empresa.com.py'],
          input.sendIfEmpty ?? true,
        ]
      );
      return Number(ins.rows[0].schedule_id);
    });
    const list = await this.listSchedules(ctx);
    return list.schedules.find((s) => s.scheduleId === id)!;
  }

  async toggleSchedule(
    ctx: Mod02Context,
    scheduleId: number,
    isActive: boolean
  ): Promise<void> {
    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      await client.query(
        `UPDATE rpt_schedules SET is_active = $3 WHERE company_id = $1 AND schedule_id = $2`,
        [ctx.companyId, scheduleId, isActive]
      );
    });
  }

  async runScheduleNow(
    ctx: Mod02Context,
    scheduleId: number,
    options?: { referenceDateIso?: string; rights?: ReportingAccessRights }
  ): Promise<{
    run: ScheduleRunDto;
    resolvedParameters: Record<string, unknown>;
    artifactSizeBytes: number;
    outboxEnqueued: boolean;
  }> {
    await this.ensureCompanyReportingBootstrapped(ctx);
    const schedRow = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT * FROM rpt_schedules WHERE company_id = $1 AND schedule_id = $2`,
        [ctx.companyId, scheduleId]
      );
      if (!r.rows.length) {
        throw new ReportingApiError(404, 'RPT_SCHEDULE_NOT_FOUND', 'Programación no encontrada.');
      }
      return r.rows[0];
    });

    const resolvedParameters = resolveObjectDateMacros(
      schedRow.parameters_json ?? {},
      options?.referenceDateIso
    );

    let rowsCount = 0;
    let artifactBuf: Buffer = Buffer.from('');

    if (schedRow.report_source_type === 'SAVED_QUERY' && schedRow.saved_query_id) {
      const res = await this.executeSavedQuery(ctx, Number(schedRow.saved_query_id), {
        parameters: resolvedParameters,
        rights: options?.rights,
      });
      rowsCount = res.rowCount;
      if (schedRow.output_format === 'CSV') {
        artifactBuf = buildCsvBuffer(res.columns, res.rows);
      } else if (schedRow.output_format === 'XLSX') {
        artifactBuf = buildOpenXmlXlsxBuffer(String(schedRow.name), res.columns, res.rows);
      } else {
        artifactBuf = buildSimplePdfBuffer(
          String(schedRow.name),
          `Parámetros: ${JSON.stringify(resolvedParameters)}`,
          res.rows.slice(0, 40).map((r) => JSON.stringify(r))
        );
      }
    } else {
      const rep = await this.runStandardReport(ctx, {
        reportCode: String(schedRow.report_code ?? 'SLS_ANALYSIS'),
        fromDate: resolvedParameters.fromDate ? String(resolvedParameters.fromDate) : undefined,
        toDate: resolvedParameters.toDate ? String(resolvedParameters.toDate) : undefined,
        rights: options?.rights,
      });
      rowsCount = rep.rows.length;
      if (schedRow.output_format === 'CSV') {
        artifactBuf = buildCsvBuffer(rep.columns, rep.rows);
      } else if (schedRow.output_format === 'XLSX') {
        artifactBuf = buildOpenXmlXlsxBuffer(rep.reportCode, rep.columns, rep.rows);
      } else {
        artifactBuf = buildSimplePdfBuffer(
          rep.title,
          `Periodo: ${rep.fromDate} a ${rep.toDate}`,
          rep.rows.slice(0, 40).map((r) => JSON.stringify(r))
        );
      }
    }

    const status = rowsCount === 0 && !schedRow.send_if_empty ? 'SKIPPED_EMPTY' : 'SENT';
    const artifactKey = `reports/${ctx.companyId}/sched-${scheduleId}-${Date.now()}.${String(
      schedRow.output_format
    ).toLowerCase()}`;

    const run = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const ins = await client.query(
        `INSERT INTO rpt_schedule_runs (
           schedule_id, company_id, status, rows_count, artifact_storage_key, finished_at
         ) VALUES ($1,$2,$3,$4,$5,NOW())
         RETURNING *`,
        [scheduleId, ctx.companyId, status, rowsCount, artifactKey]
      );
      await client.query(
        `UPDATE rpt_schedules SET last_run_at = NOW(), next_run_at = NOW() + INTERVAL '7 days' WHERE schedule_id = $1`,
        [scheduleId]
      );
      // Emisión desacoplada vía Outbox si está disponible
      await client.query(
        `INSERT INTO demo_outbox_events (company_id, flow_id, topic, target_role, kanban_column, payload_json, status)
         VALUES ($1, 0, 'RPT_SCHEDULE_DELIVERY', 'FINANZAS_GERENCIA', 'LISTO', $2::jsonb, 'DELIVERED')`,
        [
          ctx.companyId,
          JSON.stringify({
            scheduleId,
            artifactKey,
            resolvedParameters,
            rowsCount,
            status,
          }),
        ]
      );

      const r = ins.rows[0];
      return {
        runId: Number(r.run_id),
        scheduleId: Number(r.schedule_id),
        status: String(r.status),
        rowsCount: Number(r.rows_count),
        artifactStorageKey: String(r.artifact_storage_key),
        errorMessage: r.error_message ? String(r.error_message) : null,
        startedAt: new Date(r.started_at).toISOString(),
        finishedAt: r.finished_at ? new Date(r.finished_at).toISOString() : null,
      };
    });

    return {
      run,
      resolvedParameters,
      artifactSizeBytes: artifactBuf.length,
      outboxEnqueued: true,
    };
  }

  // --------------------------------------------------------------------------
  // 6. BÚSQUEDA EMPRESARIAL GLOBAL CON RBAC + DATA OWNERSHIP (§3.5)
  // --------------------------------------------------------------------------

  async upsertSearchDocument(
    ctx: Mod02Context,
    doc: {
      objType: number;
      entityKey: string;
      displayCode: string;
      displayTitle: string;
      subtitle?: string | null;
      branchId?: number | null;
      ownerEmployeeId?: number | null;
      isConfidential?: boolean;
      metadata?: Record<string, unknown>;
    }
  ): Promise<void> {
    await this.ensureMod16SchemaInitialized();
    const textNorm = `${doc.displayCode} ${doc.displayTitle} ${doc.subtitle ?? ''}`.toLowerCase();
    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      await client.query(
        `INSERT INTO rpt_search_index (
           company_id, obj_type, entity_key, display_code, display_title, subtitle,
           branch_id, owner_employee_id, is_confidential, search_vector, search_text_norm, metadata_json, updated_at
         ) VALUES (
           $1,$2,$3,$4::TEXT,$5::TEXT,$6::TEXT,$7,$8,$9,
           setweight(to_tsvector('spanish', COALESCE($4::TEXT,'')), 'A') ||
           setweight(to_tsvector('spanish', COALESCE($5::TEXT,'')), 'B') ||
           setweight(to_tsvector('spanish', COALESCE($6::TEXT,'')), 'C'),
           $10,$11::jsonb,NOW()
         )
         ON CONFLICT (company_id, obj_type, entity_key) DO UPDATE SET
           display_code = EXCLUDED.display_code,
           display_title = EXCLUDED.display_title,
           subtitle = EXCLUDED.subtitle,
           branch_id = EXCLUDED.branch_id,
           owner_employee_id = EXCLUDED.owner_employee_id,
           is_confidential = EXCLUDED.is_confidential,
           search_vector = EXCLUDED.search_vector,
           search_text_norm = EXCLUDED.search_text_norm,
           metadata_json = EXCLUDED.metadata_json,
           updated_at = NOW()`,
        [
          ctx.companyId,
          doc.objType,
          doc.entityKey,
          doc.displayCode,
          doc.displayTitle,
          doc.subtitle ?? null,
          doc.branchId ?? null,
          doc.ownerEmployeeId ?? null,
          Boolean(doc.isConfidential),
          textNorm,
          JSON.stringify(doc.metadata ?? {}),
        ]
      );
    });
  }

  async reindexCompanyEntities(ctx: Mod02Context): Promise<number> {
    await this.ensureMod16SchemaInitialized();
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const insertBatch = async (
        sql: string,
        params: unknown[]
      ): Promise<number> => {
        const res = await client.query(sql, params);
        return res.rowCount ?? 0;
      };

      let count = 0;

      // Socios de Negocio (obj_type = 2)
      count += await insertBatch(
        `INSERT INTO rpt_search_index (
           company_id, obj_type, entity_key, display_code, display_title, subtitle,
           is_confidential, search_vector, search_text_norm, metadata_json
         )
         SELECT company_id, 2, bp_id::TEXT, bp_code, bp_name, 'Socio de Negocio · ' || bp_type,
                FALSE,
                setweight(to_tsvector('spanish', bp_code), 'A') ||
                setweight(to_tsvector('spanish', bp_name), 'B'),
                LOWER(bp_code || ' ' || bp_name || ' ' || bp_type),
                jsonb_build_object('bpType', bp_type, 'currency', currency_code)
         FROM bp_master WHERE company_id = $1
         ON CONFLICT (company_id, obj_type, entity_key) DO UPDATE SET
           display_title = EXCLUDED.display_title,
           search_vector = EXCLUDED.search_vector,
           search_text_norm = EXCLUDED.search_text_norm,
           updated_at = NOW()`,
        [ctx.companyId]
      );

      // Artículos legados (obj_type = 4)
      count += await insertBatch(
        `INSERT INTO rpt_search_index (
           company_id, obj_type, entity_key, display_code, display_title, subtitle,
           is_confidential, search_vector, search_text_norm, metadata_json
         )
         SELECT company_id, 4, item_id::TEXT, item_code, name, tax_code || ' · Stock ' || qty_on_hand::NUMERIC(19,0),
                FALSE,
                setweight(to_tsvector('spanish', item_code), 'A') ||
                setweight(to_tsvector('spanish', name), 'B'),
                LOWER(item_code || ' ' || name || ' ' || tax_code),
                jsonb_build_object('qtyOnHand', qty_on_hand, 'taxCode', tax_code)
         FROM demo_items WHERE company_id = $1
         ON CONFLICT (company_id, obj_type, entity_key) DO UPDATE SET
           display_title = EXCLUDED.display_title,
           search_vector = EXCLUDED.search_vector,
           search_text_norm = EXCLUDED.search_text_norm,
           updated_at = NOW()`,
        [ctx.companyId]
      );

      // Artículos reales Inventario Mod 09 (obj_type = 4)
      const invRegRes = await client.query(
        `SELECT to_regclass('public.inv_items') IS NOT NULL AS has_items,
                to_regclass('public.inv_item_warehouse_stock') IS NOT NULL AS has_stock`
      );
      if (invRegRes.rows[0]?.has_items && invRegRes.rows[0]?.has_stock) {
        count += await insertBatch(
          `INSERT INTO rpt_search_index (
             company_id, obj_type, entity_key, display_code, display_title, subtitle,
             is_confidential, search_vector, search_text_norm, metadata_json
           )
           SELECT i.company_id, 4, 'INV:' || i.item_id::TEXT, i.item_code, i.item_name,
                  COALESCE(i.default_tax_code, 'IVA10') || ' · Stock ' || COALESCE(SUM(s.in_stock_qty), 0)::NUMERIC(19,0),
                  FALSE,
                  setweight(to_tsvector('spanish', i.item_code), 'A') ||
                  setweight(to_tsvector('spanish', i.item_name), 'B'),
                  LOWER(i.item_code || ' ' || i.item_name || ' ' || COALESCE(i.default_tax_code, 'IVA10')),
                  jsonb_build_object('source', 'inv_items', 'qtyOnHand', COALESCE(SUM(s.in_stock_qty), 0), 'minStock', i.min_inventory_global)
           FROM inv_items i
           LEFT JOIN inv_item_warehouse_stock s ON s.company_id = i.company_id AND s.item_id = i.item_id
           WHERE i.company_id = $1 AND i.is_active = TRUE
           GROUP BY i.company_id, i.item_id, i.item_code, i.item_name, i.default_tax_code, i.min_inventory_global
           ON CONFLICT (company_id, obj_type, entity_key) DO UPDATE SET
             display_code = EXCLUDED.display_code,
             display_title = EXCLUDED.display_title,
             subtitle = EXCLUDED.subtitle,
             search_vector = EXCLUDED.search_vector,
             search_text_norm = EXCLUDED.search_text_norm,
             metadata_json = EXCLUDED.metadata_json,
             updated_at = NOW()`,
          [ctx.companyId]
        );
      }

      // Operaciones O2C legadas (obj_type = 13)
      count += await insertBatch(
        `INSERT INTO rpt_search_index (
           company_id, obj_type, entity_key, display_code, display_title, subtitle,
           is_confidential, search_vector, search_text_norm, metadata_json
         )
         SELECT company_id, 13, flow_id::TEXT,
                COALESCE(invoice_number, order_number, quotation_number, flow_code),
                bp_name || ' · ' || current_stage,
                bp_tax_id || ' · ' || currency_code || ' ' || total_fc,
                FALSE,
                setweight(to_tsvector('spanish', COALESCE(invoice_number, flow_code)), 'A') ||
                setweight(to_tsvector('spanish', bp_name || ' ' || COALESCE(remarks,'')), 'B'),
                LOWER(COALESCE(invoice_number, flow_code) || ' ' || bp_name || ' ' || bp_tax_id),
                jsonb_build_object('flowId', flow_id, 'stage', current_stage, 'totalLc', total_lc)
         FROM demo_o2c_flows WHERE company_id = $1
         ON CONFLICT (company_id, obj_type, entity_key) DO UPDATE SET
           display_code = EXCLUDED.display_code,
           display_title = EXCLUDED.display_title,
           search_vector = EXCLUDED.search_vector,
           search_text_norm = EXCLUDED.search_text_norm,
           updated_at = NOW()`,
        [ctx.companyId]
      );

      // Facturas reales Mod 05 / PDV (obj_type = 13)
      const slsRegRes = await client.query(
        `SELECT to_regclass('public.sls_invoices') IS NOT NULL AS has_sls`
      );
      if (slsRegRes.rows[0]?.has_sls) {
        count += await insertBatch(
          `INSERT INTO rpt_search_index (
             company_id, obj_type, entity_key, display_code, display_title, subtitle,
             branch_id, is_confidential, search_vector, search_text_norm, metadata_json
           )
           SELECT company_id, 13, 'SLS:' || doc_entry::TEXT,
                  'FV-' || LPAD(doc_num::TEXT, 6, '0'),
                  bp_name || ' · ' || doc_status,
                  COALESCE(bp_tax_id, 'S/RUC') || ' · ' || currency_code || ' ' || doc_total_doc::NUMERIC(19,0),
                  branch_id,
                  FALSE,
                  setweight(to_tsvector('spanish', 'FV-' || LPAD(doc_num::TEXT, 6, '0')), 'A') ||
                  setweight(to_tsvector('spanish', bp_name || ' ' || COALESCE(remarks, '')), 'B'),
                  LOWER('fv-' || LPAD(doc_num::TEXT, 6, '0') || ' ' || doc_num::TEXT || ' ' || bp_name || ' ' || COALESCE(bp_tax_id, '')),
                  jsonb_build_object('source', 'sls_invoices', 'docEntry', doc_entry, 'status', doc_status, 'totalLc', doc_total_lc)
           FROM sls_invoices
           WHERE company_id = $1 AND cancel_status = 'NONE'
           ON CONFLICT (company_id, obj_type, entity_key) DO UPDATE SET
             display_code = EXCLUDED.display_code,
             display_title = EXCLUDED.display_title,
             subtitle = EXCLUDED.subtitle,
             search_vector = EXCLUDED.search_vector,
             search_text_norm = EXCLUDED.search_text_norm,
             metadata_json = EXCLUDED.metadata_json,
             updated_at = NOW()`,
          [ctx.companyId]
        );
      }

      // Cuentas Contables (obj_type = 1)
      count += await insertBatch(
        `INSERT INTO rpt_search_index (
           company_id, obj_type, entity_key, display_code, display_title, subtitle,
           branch_id, is_confidential, search_vector, search_text_norm, metadata_json
         )
         SELECT company_id, 1, account_id::TEXT, account_code, name, drawer_code,
                branch_id, is_confidential,
                setweight(to_tsvector('spanish', account_code), 'A') ||
                setweight(to_tsvector('spanish', name), 'B'),
                LOWER(account_code || ' ' || name || ' ' || drawer_code),
                jsonb_build_object('drawer', drawer_code, 'isConfidential', is_confidential)
         FROM fin_chart_of_accounts WHERE company_id = $1 AND is_postable = TRUE
         ON CONFLICT (company_id, obj_type, entity_key) DO UPDATE SET
           display_title = EXCLUDED.display_title,
           is_confidential = EXCLUDED.is_confidential,
           search_vector = EXCLUDED.search_vector,
           search_text_norm = EXCLUDED.search_text_norm,
           updated_at = NOW()`,
        [ctx.companyId]
      );

      return count;
    });
  }

  private resolveSearchHref(objType: number, entityKey: string): string {
    switch (objType) {
      case 1:
        return '/erp/finance/chart-of-accounts';
      case 2:
        return '/erp/business-partners/master';
      case 4:
        return '/erp/inventory/items';
      case 13:
        return `/erp/sales/invoices?flowId=${entityKey}`;
      case 15:
        return `/erp/sales/deliveries?flowId=${entityKey}`;
      case 17:
        return `/erp/sales/orders?flowId=${entityKey}`;
      case 23:
        return `/erp/sales/quotations?flowId=${entityKey}`;
      default:
        return '/erp/reports';
    }
  }

  async searchGlobal(
    ctx: Mod02Context,
    input: {
      query: string;
      types?: number[];
      top?: number;
      rights?: ReportingAccessRights;
    }
  ): Promise<SearchResultDto[]> {
    await this.ensureCompanyReportingBootstrapped(ctx);
    const q = input.query.trim();
    if (!q) return [];
    const rights = input.rights ?? DEFAULT_RIGHTS;
    const limit = Math.min(50, Math.max(1, input.top ?? 25));

    let effectiveTypes = input.types && input.types.length > 0 ? input.types : null;
    if (rights.allowedObjTypes !== null) {
      const allowedSet = new Set(rights.allowedObjTypes);
      effectiveTypes = effectiveTypes
        ? effectiveTypes.filter((t) => allowedSet.has(t))
        : rights.allowedObjTypes;
      if (effectiveTypes.length === 0) return [];
    }

    return this.withReadOnlySandbox(ctx, 5000, async (client) => {
      const res = await client.query(
        `SELECT obj_type, entity_key, display_code, display_title, subtitle,
                branch_id, owner_employee_id, is_confidential, metadata_json,
                GREATEST(
                  CASE WHEN display_code ILIKE $2 || '%' THEN 1.0 ELSE 0.0 END,
                  ts_rank(search_vector, websearch_to_tsquery('spanish', $2)),
                  word_similarity(LOWER($2), search_text_norm),
                  similarity(search_text_norm, LOWER($2))
                ) AS score
         FROM rpt_search_index
         WHERE company_id = $1
           AND ($3::INT[] IS NULL OR obj_type = ANY($3::INT[]))
           AND ($4::BOOLEAN = TRUE OR is_confidential = FALSE)
           AND ($5::BIGINT IS NULL OR branch_id IS NULL OR branch_id = $5)
           AND ($6::BIGINT IS NULL OR owner_employee_id IS NULL OR owner_employee_id = $6)
           AND (
             display_code ILIKE '%' || $2 || '%'
             OR display_title ILIKE '%' || $2 || '%'
             OR search_text_norm LIKE '%' || LOWER($2) || '%'
             OR search_vector @@ websearch_to_tsquery('spanish', $2)
             OR word_similarity(LOWER($2), search_text_norm) > 0.42
             OR similarity(search_text_norm, LOWER($2)) > 0.2
           )
         ORDER BY score DESC, display_code ASC
         LIMIT $7`,
        [
          ctx.companyId,
          q,
          effectiveTypes,
          rights.hasConfidentialAccess,
          rights.branchId,
          rights.isSuperuser ? null : rights.ownerEmployeeId,
          limit,
        ]
      );

      return res.rows.map((r) => ({
        objType: Number(r.obj_type),
        entityKey: String(r.entity_key),
        displayCode: String(r.display_code),
        displayTitle: String(r.display_title),
        subtitle: r.subtitle ? String(r.subtitle) : null,
        branchId: r.branch_id !== null ? Number(r.branch_id) : null,
        ownerEmployeeId: r.owner_employee_id !== null ? Number(r.owner_employee_id) : null,
        isConfidential: Boolean(r.is_confidential),
        score: Number(r.score),
        metadata: r.metadata_json ?? {},
        href: this.resolveSearchHref(Number(r.obj_type), String(r.entity_key)),
      }));
    });
  }

  // --------------------------------------------------------------------------
  // 7. COPILOTO IA ANALÍTICO (NL2SQL DETERMINÍSTICO) Y ANOMALÍAS (§3.6)
  // --------------------------------------------------------------------------

  private async maybeSynthesizeGeminiNl2Sql(
    prompt: string,
    allowedModels: SemanticModelDto[]
  ): Promise<{ sql: string; explanationHint: string } | null> {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey || process.env.NODE_ENV === 'test') return null;

    try {
      const schemaSummary = allowedModels
        .map(
          (m) =>
            `${m.dbViewName} (${m.modelCode}): dimensiones [${m.dimensions
              .map((d) => d.field)
              .join(', ')}], medidas [${m.measures.map((ms) => ms.field).join(', ')}]`
        )
        .join('\n');

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(
          apiKey
        )}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: `Eres un generador estricto de SQL PostgreSQL READ ONLY para Sitto ERP.
Solo puedes consultar estas vistas semánticas autorizadas:
${schemaSummary}

Reglas:
- Devuelve EXCLUSIVAMENTE JSON válido {"sql":"SELECT ... LIMIT 20","explanation":"..."}
- Prohibido INSERT, UPDATE, DELETE, DROP, ALTER, puntos y comas, o tablas fuera de las listadas.
- Pregunta del usuario: ${prompt}`,
                  },
                ],
              },
            ],
            generationConfig: {
              temperature: 0,
              responseMimeType: 'application/json',
            },
          }),
        }
      );
      if (!res.ok) return null;
      const payload = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const rawText = payload.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) return null;
      const parsed = JSON.parse(rawText) as { sql?: string; explanation?: string };
      if (!parsed.sql || !/^SELECT\b/i.test(parsed.sql.trim())) return null;
      return {
        sql: parsed.sql.trim(),
        explanationHint: parsed.explanation ?? 'Consulta analítica generada',
      };
    } catch {
      return null;
    }
  }

  async askAiCopilot(
    ctx: Mod02Context,
    input: {
      sessionId?: string;
      prompt: string;
      rights?: ReportingAccessRights;
    }
  ): Promise<AiInteractionDto> {
    await this.ensureCompanyReportingBootstrapped(ctx);
    const rights = input.rights ?? DEFAULT_RIGHTS;
    const sessionId = input.sessionId ?? crypto.randomUUID();
    const t0 = Date.now();
    const promptLower = input.prompt.toLowerCase();

    // Regla inviolable: bloquear consultas de salarios / PII / cuentas confidenciales sin permiso
    const asksSalaryOrPii =
      /(salario|sueldo|salary|payroll|remuneraci|password_hash|mfa_secret|pg_shadow|adm_users)/i.test(
        promptLower
      );
    const asksConfidential = /(confidencial|is_confidential)/i.test(promptLower);

    if (
      (asksSalaryOrPii && !rights.hasHrSalaryAccess) ||
      (asksConfidential && !rights.hasConfidentialAccess)
    ) {
      await withMod02CompanyTx(this.pool, ctx, async (client) => {
        await client.query(
          `INSERT INTO rpt_ai_interactions (
             company_id, session_id, user_id, user_prompt, detected_intent,
             semantic_models_used, generated_sql, ast_validation_passed, rows_returned,
             assistant_response_md, execution_time_ms
           ) VALUES ($1,$2::UUID,$3,$4,'BLOCKED_UNAUTHORIZED','{}',NULL,FALSE,0,$5,$6)`,
          [
            ctx.companyId,
            sessionId,
            ctx.userId,
            input.prompt,
            'Acceso denegado: no cuenta con permisos para consultar salarios, PII o cuentas confidenciales.',
            Date.now() - t0,
          ]
        );
      });
      throw new ReportingApiError(
        403,
        'RPT_CONFIDENTIAL_DATA_DENIED',
        'El Copiloto IA bloqueó la consulta por falta de privilegios sobre datos confidenciales o salariales.'
      );
    }

    const models = await this.listSemanticModels(ctx);
    const plan = buildDeterministicNl2SqlPlan(input.prompt);
    const geminiPlan = await this.maybeSynthesizeGeminiNl2Sql(input.prompt, models);

    let candidateSql = geminiPlan?.sql ?? plan.sqlText;
    let execRes: QueryExecResultDto;
    try {
      execRes = await this.executeAdHocQuery(ctx, {
        sqlText: candidateSql,
        limit: 500,
        sourceChannel: 'AI_COPILOT',
        rights,
      });
    } catch (err) {
      // Si Gemini sugirió SQL rechazado por AST, cae a plan determinístico seguro y re-valida
      if (geminiPlan) {
        candidateSql = plan.sqlText;
        execRes = await this.executeAdHocQuery(ctx, {
          sqlText: candidateSql,
          limit: 500,
          sourceChannel: 'AI_COPILOT',
          rights,
        });
      } else {
        throw err;
      }
    }

    // Construir respuesta ejecutiva citando EXCLUSIVAMENTE las cifras determinísticas de PostgreSQL
    const topRows = execRes.rows.slice(0, 5);
    let responseMd = `${plan.explanationPrefix} sobre ${execRes.rowCount} registro(s) verificado(s) en PostgreSQL:\n`;
    if (topRows.length === 0) {
      responseMd += 'No se encontraron registros para los criterios consultados en la sociedad actual.';
    } else {
      for (const r of topRows) {
        const parts = Object.entries(r)
          .slice(0, 5)
          .map(([k, v]) => `${k}: ${v ?? 0}`);
        responseMd += `- ${parts.join(' · ')}\n`;
      }
    }

    const chartSuggestion = {
      widgetType: plan.chartType,
      xAxis: plan.xAxis,
      yAxis: plan.yAxis,
    };

    const durationMs = Date.now() - t0;

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const ins = await client.query(
        `INSERT INTO rpt_ai_interactions (
           company_id, session_id, user_id, user_prompt, detected_intent,
           semantic_models_used, generated_sql, ast_validation_passed, rows_returned,
           deterministic_data_json, assistant_response_md, chart_suggestion_json, execution_time_ms
         ) VALUES ($1,$2::UUID,$3,$4,$5,$6::varchar[],$7,TRUE,$8,$9::jsonb,$10,$11::jsonb,$12)
         RETURNING *`,
        [
          ctx.companyId,
          sessionId,
          ctx.userId,
          input.prompt,
          plan.intent,
          plan.modelsUsed,
          candidateSql,
          execRes.rowCount,
          JSON.stringify(execRes.rows),
          responseMd.trim(),
          JSON.stringify(chartSuggestion),
          durationMs,
        ]
      );
      const r = ins.rows[0];
      return {
        interactionId: Number(r.interaction_id),
        sessionId: String(r.session_id),
        userPrompt: String(r.user_prompt),
        detectedIntent: String(r.detected_intent),
        semanticModelsUsed: r.semantic_models_used ?? [],
        generatedSql: r.generated_sql ? String(r.generated_sql) : null,
        astValidationPassed: Boolean(r.ast_validation_passed),
        rowsReturned: Number(r.rows_returned),
        deterministicData: execRes.rows,
        assistantResponseMd: String(r.assistant_response_md),
        chartSuggestion,
        executionTimeMs: Number(r.execution_time_ms),
        createdAt: new Date(r.created_at).toISOString(),
      };
    });
  }

  async listAiHistory(ctx: Mod02Context, limit = 20): Promise<AiInteractionDto[]> {
    await this.ensureCompanyReportingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM rpt_ai_interactions WHERE company_id = $1 ORDER BY interaction_id DESC LIMIT $2`,
        [ctx.companyId, limit]
      );
      return res.rows.map((r) => ({
        interactionId: Number(r.interaction_id),
        sessionId: String(r.session_id),
        userPrompt: String(r.user_prompt),
        detectedIntent: String(r.detected_intent),
        semanticModelsUsed: r.semantic_models_used ?? [],
        generatedSql: r.generated_sql ? String(r.generated_sql) : null,
        astValidationPassed: Boolean(r.ast_validation_passed),
        rowsReturned: Number(r.rows_returned),
        deterministicData: Array.isArray(r.deterministic_data_json)
          ? r.deterministic_data_json
          : null,
        assistantResponseMd: String(r.assistant_response_md),
        chartSuggestion: r.chart_suggestion_json ?? null,
        executionTimeMs: Number(r.execution_time_ms),
        createdAt: new Date(r.created_at).toISOString(),
      }));
    });
  }

  async runAnomalyScan(ctx: Mod02Context): Promise<{
    scannedAt: string;
    anomalies: AnomalyItemDto[];
  }> {
    await this.ensureCompanyReportingBootstrapped(ctx);

    return this.withReadOnlySandbox(ctx, 10000, async (client) => {
      const anomalies: AnomalyItemDto[] = [];

      // 1. Márgenes bajos o negativos en ventas
      const lowMargin = await client.query(
        `SELECT flow_code, bp_name, gross_margin_pct, gross_profit_lc::NUMERIC(19,0) AS gp_lc
         FROM analytics.sem_sales_analysis
         WHERE gross_margin_pct < 15 OR gross_profit_lc < 0
         ORDER BY gross_margin_pct ASC LIMIT 10`
      );
      for (const r of lowMargin.rows) {
        const gp = ErpDecimal.from(String(r.gp_lc), 0);
        const isLoss = gp.scaled < BigInt(0);
        anomalies.push({
          severity: isLoss ? 'HIGH' : 'MEDIUM',
          category: 'SALES_MARGIN',
          title: isLoss
            ? 'Margen bruto negativo detectado'
            : 'Margen comercial comprimido (< 15%)',
          detail: `Operación ${r.flow_code} (${r.bp_name}) presenta margen ${r.gross_margin_pct}%.`,
          referenceCode: String(r.flow_code),
          metricValue: `${r.gross_margin_pct}%`,
        });
      }

      // 2. Asientos en fin de semana o con monto atípico vs promedio
      const weekendJe = await client.query(
        `SELECT trans_num, posting_date, memo, total_debit_lc::NUMERIC(19,0) AS total_lc
         FROM fin_journal_entries
         WHERE company_id = $1
           AND EXTRACT(DOW FROM posting_date) IN (0, 6)
           AND trans_type <> -2
         ORDER BY posting_date DESC LIMIT 5`,
        [ctx.companyId]
      );
      for (const r of weekendJe.rows) {
        anomalies.push({
          severity: 'MEDIUM',
          category: 'FINANCE_JOURNAL',
          title: 'Asiento contabilizado en fin de semana',
          detail: `Asiento #${r.trans_num} (${isoDate(r.posting_date)}): ${r.memo}`,
          referenceCode: `JDT-${r.trans_num}`,
          metricValue: `Gs. ${r.total_lc}`,
        });
      }

      // 3. Stock comprometido alto o disponible crítico
      const stockRisk = await client.query(
        `SELECT item_code, item_name, qty_on_hand, qty_committed, qty_available
         FROM analytics.sem_inventory_status
         WHERE qty_available <= 5 OR (qty_on_hand > 0 AND qty_committed / NULLIF(qty_on_hand, 0) > 0.5)
         LIMIT 5`
      );
      for (const r of stockRisk.rows) {
        anomalies.push({
          severity: Number(r.qty_available) <= 0 ? 'HIGH' : 'LOW',
          category: 'INVENTORY_STOCK',
          title: 'Riesgo de quiebre de stock disponible',
          detail: `${r.item_code} (${r.item_name}): disponible ${r.qty_available} (comprometido ${r.qty_committed}).`,
          referenceCode: String(r.item_code),
          metricValue: `${r.qty_available} disp.`,
        });
      }

      // 4. Saldos abiertos de clientes
      const openAr = await client.query(
        `SELECT bp_code, bp_name, open_invoices_count, open_receivables_lc::NUMERIC(19,0) AS open_lc
         FROM analytics.sem_bp_receivables
         WHERE open_receivables_lc > 0
         ORDER BY open_receivables_lc DESC LIMIT 5`
      );
      for (const r of openAr.rows) {
        anomalies.push({
          severity: 'LOW',
          category: 'AR_OVERDUE',
          title: 'Saldo pendiente de cobro activo',
          detail: `${r.bp_name} mantiene ${r.open_invoices_count} factura(s) abierta(s) por Gs. ${r.open_lc}.`,
          referenceCode: String(r.bp_code),
          metricValue: `Gs. ${r.open_lc}`,
        });
      }

      return {
        scannedAt: new Date().toISOString(),
        anomalies,
      };
    });
  }

  // --------------------------------------------------------------------------
  // 8. SUITE BI GERENCIAL PARAGUAY 2026 (100% SQL REAL SIN RELLENOS)
  // --------------------------------------------------------------------------

  async getExecutivePyAnalyticsSuite(
    ctx: Mod02Context,
    input?: { fromDate?: string; toDate?: string; asOfDate?: string }
  ): Promise<PyExecutiveAnalyticsSuite> {
    await this.ensureCompanyReportingBootstrapped(ctx);
    const todayIso = new Date().toISOString().slice(0, 10);
    const toDate = resolveDateMacro(input?.toDate ?? todayIso);
    const fromDate = resolveDateMacro(input?.fromDate ?? `${toDate.slice(0, 8)}01`);
    const asOfDate = resolveDateMacro(input?.asOfDate ?? toDate);

    const fromMs = new Date(`${fromDate}T00:00:00Z`).getTime();
    const toMs = new Date(`${toDate}T00:00:00Z`).getTime();
    const spanDays = Math.max(1, Math.round((toMs - fromMs) / 86_400_000) + 1);
    const prevToDate = new Date(fromMs - 86_400_000).toISOString().slice(0, 10);
    const prevFromDate = new Date(fromMs - spanDays * 86_400_000).toISOString().slice(0, 10);

    const mod02Suite = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      await client.query('SET TRANSACTION READ ONLY');

      const regCheckRes = await client.query(
        `SELECT
           to_regclass('public.sls_invoices') IS NOT NULL AS has_sls,
           to_regclass('public.pur_invoices') IS NOT NULL AS has_pur,
           to_regclass('public.inv_items') IS NOT NULL AS has_inv,
           to_regclass('public.prod_orders') IS NOT NULL AS has_prod,
           to_regclass('public.sifen_documents') IS NOT NULL AS has_sifen,
           to_regclass('public.hr_employees') IS NOT NULL AS has_hr,
           to_regclass('public.hr_payroll_batches') IS NOT NULL AS has_payroll`
      );
      const tbl = regCheckRes.rows[0] ?? {};

      // 1. P&G Comparativo (Actual vs Período Anterior)
      const pnlRes = await client.query(
        `SELECT
           SUM(CASE WHEN c.drawer_code = 'REVENUES' AND je.posting_date BETWEEN $2::DATE AND $3::DATE
             THEN (jel.credit_lc - jel.debit_lc) ELSE 0 END)::NUMERIC(19,0) AS rev_cur,
           SUM(CASE WHEN c.drawer_code = 'REVENUES' AND je.posting_date BETWEEN $4::DATE AND $5::DATE
             THEN (jel.credit_lc - jel.debit_lc) ELSE 0 END)::NUMERIC(19,0) AS rev_prev,
           SUM(CASE WHEN c.drawer_code = 'COST_OF_SALES' AND je.posting_date BETWEEN $2::DATE AND $3::DATE
             THEN (jel.debit_lc - jel.credit_lc) ELSE 0 END)::NUMERIC(19,0) AS cogs_cur,
           SUM(CASE WHEN c.drawer_code = 'COST_OF_SALES' AND je.posting_date BETWEEN $4::DATE AND $5::DATE
             THEN (jel.debit_lc - jel.credit_lc) ELSE 0 END)::NUMERIC(19,0) AS cogs_prev,
           SUM(CASE WHEN c.drawer_code IN ('EXPENSES', 'FINANCING') AND je.posting_date BETWEEN $2::DATE AND $3::DATE
             THEN (jel.debit_lc - jel.credit_lc) ELSE 0 END)::NUMERIC(19,0) AS exp_cur,
           SUM(CASE WHEN c.drawer_code IN ('EXPENSES', 'FINANCING') AND je.posting_date BETWEEN $4::DATE AND $5::DATE
             THEN (jel.debit_lc - jel.credit_lc) ELSE 0 END)::NUMERIC(19,0) AS exp_prev,
           SUM(CASE WHEN c.drawer_code = 'OTHER_REV_EXP' AND je.posting_date BETWEEN $2::DATE AND $3::DATE
             THEN (jel.credit_lc - jel.debit_lc) ELSE 0 END)::NUMERIC(19,0) AS oinc_cur,
           SUM(CASE WHEN c.drawer_code = 'OTHER_REV_EXP' AND je.posting_date BETWEEN $4::DATE AND $5::DATE
             THEN (jel.credit_lc - jel.debit_lc) ELSE 0 END)::NUMERIC(19,0) AS oinc_prev
         FROM fin_journal_entry_lines jel
         JOIN fin_journal_entries je ON je.trans_id = jel.trans_id AND je.company_id = jel.company_id
         JOIN fin_chart_of_accounts c ON c.account_id = jel.account_id AND c.company_id = jel.company_id
         WHERE jel.company_id = $1
           AND je.trans_type NOT IN (-2, -3)
           AND je.posting_date BETWEEN $4::DATE AND $3::DATE`,
        [ctx.companyId, fromDate, toDate, prevFromDate, prevToDate]
      );
      const pRow = pnlRes.rows[0] ?? {};
      const revCur = Number(pRow.rev_cur ?? 0);
      const revPrev = Number(pRow.rev_prev ?? 0);
      const cogsCur = Number(pRow.cogs_cur ?? 0);
      const cogsPrev = Number(pRow.cogs_prev ?? 0);
      const expCur = Number(pRow.exp_cur ?? 0);
      const expPrev = Number(pRow.exp_prev ?? 0);
      const oincCur = Number(pRow.oinc_cur ?? 0);
      const oincPrev = Number(pRow.oinc_prev ?? 0);

      const grossCur = revCur - cogsCur;
      const grossPrev = revPrev - cogsPrev;
      const netCur = grossCur + oincCur - expCur;
      const netPrev = grossPrev + oincPrev - expPrev;
      const varPct = (cur: number, prev: number) =>
        prev !== 0 ? Number((((cur - prev) / Math.abs(prev)) * 100).toFixed(2)) : cur !== 0 ? 100 : 0;

      const pnlComparative = {
        previousFromDate: prevFromDate,
        previousToDate: prevToDate,
        rows: [
          {
            lineCode: 'REVENUE',
            label: 'Ingresos Operativos Netos',
            currentLc: revCur,
            previousLc: revPrev,
            varianceLc: revCur - revPrev,
            variancePct: varPct(revCur, revPrev),
          },
          {
            lineCode: 'COGS',
            label: 'Costo de Mercaderías y Servicios (CMV)',
            currentLc: cogsCur,
            previousLc: cogsPrev,
            varianceLc: cogsCur - cogsPrev,
            variancePct: varPct(cogsCur, cogsPrev),
          },
          {
            lineCode: 'GROSS_PROFIT',
            label: 'Utilidad Bruta',
            currentLc: grossCur,
            previousLc: grossPrev,
            varianceLc: grossCur - grossPrev,
            variancePct: varPct(grossCur, grossPrev),
          },
          {
            lineCode: 'OTHER_INCOME',
            label: 'Otros Ingresos / Diferencia de Cambio',
            currentLc: oincCur,
            previousLc: oincPrev,
            varianceLc: oincCur - oincPrev,
            variancePct: varPct(oincCur, oincPrev),
          },
          {
            lineCode: 'EXPENSES',
            label: 'Gastos Operativos y Nómina',
            currentLc: expCur,
            previousLc: expPrev,
            varianceLc: expCur - expPrev,
            variancePct: varPct(expCur, expPrev),
          },
          {
            lineCode: 'NET_INCOME',
            label: 'Resultado Neto del Período',
            currentLc: netCur,
            previousLc: netPrev,
            varianceLc: netCur - netPrev,
            variancePct: varPct(netCur, netPrev),
          },
        ],
        summary: {
          revenueCurrentLc: revCur,
          revenuePreviousLc: revPrev,
          cogsCurrentLc: cogsCur,
          grossProfitCurrentLc: grossCur,
          grossMarginPct: revCur > 0 ? Number(((grossCur / revCur) * 100).toFixed(2)) : 0,
          expensesCurrentLc: expCur,
          netIncomeCurrentLc: netCur,
          netIncomePreviousLc: netPrev,
          netMarginPct: revCur > 0 ? Number(((netCur / revCur) * 100).toFixed(2)) : 0,
        },
      };

      // 2. Flujo de Caja Proyectado 30/60/90 Días (solo cuentas líquidas de Caja/Bancos 1.1.01.*, excluyendo custodia/cartera/vouchers)
      const cashBalRes = await client.query(
        `SELECT COALESCE(SUM(jel.debit_lc - jel.credit_lc), 0)::NUMERIC(19,0) AS cash_lc
         FROM fin_journal_entry_lines jel
         JOIN fin_journal_entries je ON je.trans_id = jel.trans_id AND je.company_id = jel.company_id
         JOIN fin_chart_of_accounts c ON c.account_id = jel.account_id AND c.company_id = jel.company_id
         WHERE jel.company_id = $1
           AND je.posting_date <= $2::DATE
           AND c.is_postable = TRUE
           AND c.is_cash_account = TRUE
           AND c.account_code LIKE '1.1.01.%'
           AND c.account_code NOT IN ('1.1.01.006', '1.1.01.050', '1.1.01.060')`,
        [ctx.companyId, asOfDate]
      );
      const openingCashBalanceLc = Number(cashBalRes.rows[0]?.cash_lc ?? 0);

      let monthlyPayrollOutflowLc = 0;
      if (tbl.has_hr) {
        const payRes = await client.query(
          `SELECT COALESCE(SUM(
             CASE WHEN salary_unit = 'DAILY' THEN salary_amount * 26 ELSE salary_amount END
             * CASE WHEN COALESCE(ips_subject, TRUE) THEN 1.165 ELSE 1.0 END
           ), 0)::NUMERIC(19,0) AS payroll_lc
           FROM hr_employees WHERE company_id = $1 AND is_active = TRUE`,
          [ctx.companyId]
        );
        monthlyPayrollOutflowLc = Number(payRes.rows[0]?.payroll_lc ?? 0);
      }

      const arBucket = { VENCIDO: 0, D0_30: 0, D31_60: 0, D61_90: 0, D90_PLUS: 0 };
      const apBucket = { VENCIDO: 0, D0_30: 0, D31_60: 0, D61_90: 0, D90_PLUS: 0 };

      if (tbl.has_sls) {
        const arDue = await client.query(
          `SELECT
             COALESCE(SUM(open_amount_lc) FILTER (WHERE due_date < $2::DATE), 0)::NUMERIC(19,0) AS vencido,
             COALESCE(SUM(open_amount_lc) FILTER (WHERE due_date >= $2::DATE AND due_date <= ($2::DATE + 30)), 0)::NUMERIC(19,0) AS d0_30,
             COALESCE(SUM(open_amount_lc) FILTER (WHERE due_date > ($2::DATE + 30) AND due_date <= ($2::DATE + 60)), 0)::NUMERIC(19,0) AS d31_60,
             COALESCE(SUM(open_amount_lc) FILTER (WHERE due_date > ($2::DATE + 60) AND due_date <= ($2::DATE + 90)), 0)::NUMERIC(19,0) AS d61_90,
             COALESCE(SUM(open_amount_lc) FILTER (WHERE due_date > ($2::DATE + 90)), 0)::NUMERIC(19,0) AS d90_plus
           FROM sls_invoices
           WHERE company_id = $1 AND doc_status = 'OPEN' AND open_amount_lc > 0`,
          [ctx.companyId, asOfDate]
        );
        const r = arDue.rows[0] ?? {};
        arBucket.VENCIDO = Number(r.vencido ?? 0);
        arBucket.D0_30 = Number(r.d0_30 ?? 0);
        arBucket.D31_60 = Number(r.d31_60 ?? 0);
        arBucket.D61_90 = Number(r.d61_90 ?? 0);
        arBucket.D90_PLUS = Number(r.d90_plus ?? 0);
      }

      if (tbl.has_pur) {
        const apDue = await client.query(
          `SELECT
             COALESCE(SUM(GREATEST(net_payable_lc - paid_to_date_lc, 0)) FILTER (WHERE due_date < $2::DATE), 0)::NUMERIC(19,0) AS vencido,
             COALESCE(SUM(GREATEST(net_payable_lc - paid_to_date_lc, 0)) FILTER (WHERE due_date >= $2::DATE AND due_date <= ($2::DATE + 30)), 0)::NUMERIC(19,0) AS d0_30,
             COALESCE(SUM(GREATEST(net_payable_lc - paid_to_date_lc, 0)) FILTER (WHERE due_date > ($2::DATE + 30) AND due_date <= ($2::DATE + 60)), 0)::NUMERIC(19,0) AS d31_60,
             COALESCE(SUM(GREATEST(net_payable_lc - paid_to_date_lc, 0)) FILTER (WHERE due_date > ($2::DATE + 60) AND due_date <= ($2::DATE + 90)), 0)::NUMERIC(19,0) AS d61_90,
             COALESCE(SUM(GREATEST(net_payable_lc - paid_to_date_lc, 0)) FILTER (WHERE due_date > ($2::DATE + 90)), 0)::NUMERIC(19,0) AS d90_plus
           FROM pur_invoices
           WHERE company_id = $1 AND doc_status = 'OPEN' AND GREATEST(net_payable_lc - paid_to_date_lc, 0) > 0`,
          [ctx.companyId, asOfDate]
        );
        const r = apDue.rows[0] ?? {};
        apBucket.VENCIDO = Number(r.vencido ?? 0);
        apBucket.D0_30 = Number(r.d0_30 ?? 0);
        apBucket.D31_60 = Number(r.d31_60 ?? 0);
        apBucket.D61_90 = Number(r.d61_90 ?? 0);
        apBucket.D90_PLUS = Number(r.d90_plus ?? 0);
      }

      const bucketDefs = [
        { code: 'VENCIDO', label: 'Exigible Vencido', ar: arBucket.VENCIDO, ap: apBucket.VENCIDO, pay: 0 },
        { code: 'D0_30', label: '0 a 30 días', ar: arBucket.D0_30, ap: apBucket.D0_30, pay: monthlyPayrollOutflowLc },
        { code: 'D31_60', label: '31 a 60 días', ar: arBucket.D31_60, ap: apBucket.D31_60, pay: monthlyPayrollOutflowLc },
        { code: 'D61_90', label: '61 a 90 días', ar: arBucket.D61_90, ap: apBucket.D61_90, pay: monthlyPayrollOutflowLc },
        { code: 'D90_PLUS', label: 'Más de 90 días', ar: arBucket.D90_PLUS, ap: apBucket.D90_PLUS, pay: 0 },
      ];
      let runningCash = openingCashBalanceLc;
      let totalInflowsLc = 0;
      let totalOutflowsLc = 0;
      const cfBuckets = bucketDefs.map((b) => {
        const net = b.ar - b.ap - b.pay;
        runningCash += net;
        totalInflowsLc += b.ar;
        totalOutflowsLc += b.ap + b.pay;
        return {
          bucketCode: b.code,
          label: b.label,
          arInflowLc: b.ar,
          apOutflowLc: b.ap,
          payrollOutflowLc: b.pay,
          netCashflowLc: net,
          projectedClosingCashLc: runningCash,
        };
      });

      const cashflowForecast = {
        openingCashBalanceLc,
        monthlyPayrollOutflowLc,
        buckets: cfBuckets,
        summary: {
          totalInflowsLc,
          totalOutflowsLc,
          projectedEndCash90dLc: cfBuckets[3]?.projectedClosingCashLc ?? runningCash,
        },
      };

      // 3. Margen Bruto Real por Producto, Cliente y Sucursal
      let byProduct: PyExecutiveAnalyticsSuite['grossMargin']['byProduct'] = [];
      let byCustomer: PyExecutiveAnalyticsSuite['grossMargin']['byCustomer'] = [];
      let byBranch: PyExecutiveAnalyticsSuite['grossMargin']['byBranch'] = [];
      let gmNetSales = 0;
      let gmCogs = 0;
      if (tbl.has_sls) {
        const prodRes = await client.query(
          `SELECT COALESCE(l.item_code, 'SERVICIO') AS item_code,
                  MAX(l.description) AS description,
                  SUM(l.quantity)::NUMERIC(19,2) AS qty_sold,
                  SUM(l.line_total_lc)::NUMERIC(19,0) AS net_sales_lc,
                  SUM(CASE WHEN COALESCE(l.base_cost_unit_lc, 0) > 0
                    THEN ROUND(l.base_cost_unit_lc * l.quantity, 0)
                    ELSE GREATEST(l.line_total_lc - COALESCE(l.gross_profit_lc, l.line_total_lc), 0)
                  END)::NUMERIC(19,0) AS cogs_lc
           FROM sls_invoice_lines l
           JOIN sls_invoices i ON i.doc_entry = l.doc_entry AND i.company_id = l.company_id
           WHERE i.company_id = $1 AND i.doc_status <> 'CANCELLED'
             AND i.posting_date BETWEEN $2::DATE AND $3::DATE
             AND COALESCE(l.tree_type, 'NONE') <> 'SALES_BOM_CHILD'
           GROUP BY COALESCE(l.item_code, 'SERVICIO')
           ORDER BY net_sales_lc DESC LIMIT 25`,
          [ctx.companyId, fromDate, toDate]
        );
        byProduct = prodRes.rows.map((r) => {
          const sales = Number(r.net_sales_lc ?? 0);
          const cogs = Number(r.cogs_lc ?? 0);
          const gp = sales - cogs;
          gmNetSales += sales;
          gmCogs += cogs;
          return {
            itemCode: String(r.item_code),
            description: String(r.description ?? r.item_code),
            qtySold: Number(r.qty_sold ?? 0),
            netSalesLc: sales,
            cogsLc: cogs,
            grossProfitLc: gp,
            marginPct: sales > 0 ? Number(((gp / sales) * 100).toFixed(2)) : 0,
          };
        });

        const custRes = await client.query(
          `SELECT i.bp_code, MAX(i.bp_name) AS bp_name,
                  COUNT(DISTINCT i.doc_entry)::INT AS docs_count,
                  SUM(l.line_total_lc)::NUMERIC(19,0) AS net_sales_lc,
                  SUM(CASE WHEN COALESCE(l.base_cost_unit_lc, 0) > 0
                    THEN ROUND(l.base_cost_unit_lc * l.quantity, 0)
                    ELSE GREATEST(l.line_total_lc - COALESCE(l.gross_profit_lc, l.line_total_lc), 0)
                  END)::NUMERIC(19,0) AS cogs_lc
           FROM sls_invoices i
           JOIN sls_invoice_lines l ON l.doc_entry = i.doc_entry AND l.company_id = i.company_id
           WHERE i.company_id = $1 AND i.doc_status <> 'CANCELLED'
             AND i.posting_date BETWEEN $2::DATE AND $3::DATE
             AND COALESCE(l.tree_type, 'NONE') <> 'SALES_BOM_CHILD'
           GROUP BY i.bp_code
           ORDER BY net_sales_lc DESC LIMIT 25`,
          [ctx.companyId, fromDate, toDate]
        );
        byCustomer = custRes.rows.map((r) => {
          const sales = Number(r.net_sales_lc ?? 0);
          const cogs = Number(r.cogs_lc ?? 0);
          const gp = sales - cogs;
          return {
            bpCode: String(r.bp_code),
            bpName: String(r.bp_name),
            docsCount: Number(r.docs_count ?? 0),
            netSalesLc: sales,
            cogsLc: cogs,
            grossProfitLc: gp,
            marginPct: sales > 0 ? Number(((gp / sales) * 100).toFixed(2)) : 0,
          };
        });

        const brRes = await client.query(
          `SELECT i.branch_id,
                  COALESCE(MAX(b.name), 'Casa Matriz') AS branch_name,
                  COUNT(DISTINCT i.doc_entry)::INT AS docs_count,
                  SUM(l.line_total_lc)::NUMERIC(19,0) AS net_sales_lc,
                  SUM(CASE WHEN COALESCE(l.base_cost_unit_lc, 0) > 0
                    THEN ROUND(l.base_cost_unit_lc * l.quantity, 0)
                    ELSE GREATEST(l.line_total_lc - COALESCE(l.gross_profit_lc, l.line_total_lc), 0)
                  END)::NUMERIC(19,0) AS cogs_lc
           FROM sls_invoices i
           JOIN sls_invoice_lines l ON l.doc_entry = i.doc_entry AND l.company_id = i.company_id
           LEFT JOIN adm_branches b ON b.company_id = i.company_id AND b.branch_id = i.branch_id
           WHERE i.company_id = $1 AND i.doc_status <> 'CANCELLED'
             AND i.posting_date BETWEEN $2::DATE AND $3::DATE
             AND COALESCE(l.tree_type, 'NONE') <> 'SALES_BOM_CHILD'
           GROUP BY i.branch_id
           ORDER BY net_sales_lc DESC`,
          [ctx.companyId, fromDate, toDate]
        );
        byBranch = brRes.rows.map((r) => {
          const sales = Number(r.net_sales_lc ?? 0);
          const cogs = Number(r.cogs_lc ?? 0);
          const gp = sales - cogs;
          return {
            branchId: r.branch_id !== null ? Number(r.branch_id) : null,
            branchName: String(r.branch_name),
            docsCount: Number(r.docs_count ?? 0),
            netSalesLc: sales,
            cogsLc: cogs,
            grossProfitLc: gp,
            marginPct: sales > 0 ? Number(((gp / sales) * 100).toFixed(2)) : 0,
          };
        });
      }
      const gmGrossProfit = gmNetSales - gmCogs;
      const grossMargin = {
        byProduct,
        byCustomer,
        byBranch,
        summary: {
          netSalesLc: gmNetSales,
          cogsLc: gmCogs,
          grossProfitLc: gmGrossProfit,
          marginPct: gmNetSales > 0 ? Number(((gmGrossProfit / gmNetSales) * 100).toFixed(2)) : 0,
        },
      };

      // 4. Antigüedad CxC y CxP (Vigente, 1-30, 31-60, 61-90, +90 días)
      let receivables: PyExecutiveAnalyticsSuite['aging']['receivables'] = [];
      let payables: PyExecutiveAnalyticsSuite['aging']['payables'] = [];
      let totalAr = 0;
      let overdueAr = 0;
      let totalAp = 0;
      let overdueAp = 0;

      if (tbl.has_sls) {
        const arAg = await client.query(
          `SELECT bp_code, MAX(bp_name) AS bp_name,
                  COALESCE(SUM(open_amount_lc) FILTER (WHERE due_date >= $2::DATE), 0)::NUMERIC(19,0) AS curr_lc,
                  COALESCE(SUM(open_amount_lc) FILTER (WHERE due_date < $2::DATE AND ($2::DATE - due_date) BETWEEN 1 AND 30), 0)::NUMERIC(19,0) AS d1_30,
                  COALESCE(SUM(open_amount_lc) FILTER (WHERE ($2::DATE - due_date) BETWEEN 31 AND 60), 0)::NUMERIC(19,0) AS d31_60,
                  COALESCE(SUM(open_amount_lc) FILTER (WHERE ($2::DATE - due_date) BETWEEN 61 AND 90), 0)::NUMERIC(19,0) AS d61_90,
                  COALESCE(SUM(open_amount_lc) FILTER (WHERE ($2::DATE - due_date) > 90), 0)::NUMERIC(19,0) AS d90_plus
           FROM sls_invoices
           WHERE company_id = $1 AND doc_status = 'OPEN' AND open_amount_lc > 0
           GROUP BY bp_code
           ORDER BY (COALESCE(SUM(open_amount_lc), 0)) DESC LIMIT 25`,
          [ctx.companyId, asOfDate]
        );
        receivables = arAg.rows.map((r) => {
          const curr = Number(r.curr_lc ?? 0);
          const d1 = Number(r.d1_30 ?? 0);
          const d31 = Number(r.d31_60 ?? 0);
          const d61 = Number(r.d61_90 ?? 0);
          const d90 = Number(r.d90_plus ?? 0);
          const tot = curr + d1 + d31 + d61 + d90;
          totalAr += tot;
          overdueAr += d1 + d31 + d61 + d90;
          return {
            bpCode: String(r.bp_code),
            bpName: String(r.bp_name),
            currentLc: curr,
            d1To30Lc: d1,
            d31To60Lc: d31,
            d61To90Lc: d61,
            d90PlusLc: d90,
            totalOpenLc: tot,
          };
        });
      }

      if (tbl.has_pur) {
        const apAg = await client.query(
          `SELECT bp_code, MAX(bp_name) AS bp_name,
                  COALESCE(SUM(GREATEST(net_payable_lc - paid_to_date_lc, 0)) FILTER (WHERE due_date >= $2::DATE), 0)::NUMERIC(19,0) AS curr_lc,
                  COALESCE(SUM(GREATEST(net_payable_lc - paid_to_date_lc, 0)) FILTER (WHERE due_date < $2::DATE AND ($2::DATE - due_date) BETWEEN 1 AND 30), 0)::NUMERIC(19,0) AS d1_30,
                  COALESCE(SUM(GREATEST(net_payable_lc - paid_to_date_lc, 0)) FILTER (WHERE ($2::DATE - due_date) BETWEEN 31 AND 60), 0)::NUMERIC(19,0) AS d31_60,
                  COALESCE(SUM(GREATEST(net_payable_lc - paid_to_date_lc, 0)) FILTER (WHERE ($2::DATE - due_date) BETWEEN 61 AND 90), 0)::NUMERIC(19,0) AS d61_90,
                  COALESCE(SUM(GREATEST(net_payable_lc - paid_to_date_lc, 0)) FILTER (WHERE ($2::DATE - due_date) > 90), 0)::NUMERIC(19,0) AS d90_plus
           FROM pur_invoices
           WHERE company_id = $1 AND doc_status = 'OPEN' AND GREATEST(net_payable_lc - paid_to_date_lc, 0) > 0
           GROUP BY bp_code
           ORDER BY (COALESCE(SUM(GREATEST(net_payable_lc - paid_to_date_lc, 0)), 0)) DESC LIMIT 25`,
          [ctx.companyId, asOfDate]
        );
        payables = apAg.rows.map((r) => {
          const curr = Number(r.curr_lc ?? 0);
          const d1 = Number(r.d1_30 ?? 0);
          const d31 = Number(r.d31_60 ?? 0);
          const d61 = Number(r.d61_90 ?? 0);
          const d90 = Number(r.d90_plus ?? 0);
          const tot = curr + d1 + d31 + d61 + d90;
          totalAp += tot;
          overdueAp += d1 + d31 + d61 + d90;
          return {
            bpCode: String(r.bp_code),
            bpName: String(r.bp_name),
            currentLc: curr,
            d1To30Lc: d1,
            d31To60Lc: d31,
            d61To90Lc: d61,
            d90PlusLc: d90,
            totalOpenLc: tot,
          };
        });
      }

      const aging = {
        receivables,
        payables,
        summary: {
          totalReceivablesLc: totalAr,
          overdueReceivablesLc: overdueAr,
          totalPayablesLc: totalAp,
          overduePayablesLc: overdueAp,
          netPositionLc: totalAr - totalAp,
        },
      };

      // 5. Rotación y Clasificación ABC de Inventario (Pareto)
      let abcRows: PyExecutiveAnalyticsSuite['inventoryAbc']['rows'] = [];
      let totalStockValueLc = 0;
      let totalCogsOutLc = 0;
      if (tbl.has_inv) {
        const abcRes = await client.query(
          `SELECT i.item_id, i.item_code, i.item_name,
                  COALESCE(st.stock_qty, 0)::NUMERIC(19,2) AS stock_qty,
                  COALESCE(st.stock_value_lc, 0)::NUMERIC(19,0) AS stock_value_lc,
                  COALESCE(outlog.out_qty, 0)::NUMERIC(19,2) AS out_qty,
                  COALESCE(outlog.cogs_out_lc, 0)::NUMERIC(19,0) AS cogs_out_lc
           FROM inv_items i
           LEFT JOIN (
             SELECT item_id, SUM(in_stock_qty) AS stock_qty, SUM(stock_value_lc) AS stock_value_lc
             FROM inv_item_warehouse_stock WHERE company_id = $1 GROUP BY item_id
           ) st ON st.item_id = i.item_id
           LEFT JOIN (
             SELECT item_id, SUM(out_qty) AS out_qty, SUM(ABS(trans_value_lc)) AS cogs_out_lc
             FROM inv_audit_log
             WHERE company_id = $1 AND out_qty > 0 AND posting_date BETWEEN $2::DATE AND $3::DATE
             GROUP BY item_id
           ) outlog ON outlog.item_id = i.item_id
           WHERE i.company_id = $1 AND i.is_inventory_item = TRUE`,
          [ctx.companyId, fromDate, toDate]
        );
        const mapped = abcRes.rows.map((r) => {
          const stockQty = Number(r.stock_qty ?? 0);
          const stockValueLc = Number(r.stock_value_lc ?? 0);
          const outQty = Number(r.out_qty ?? 0);
          const cogsOutLc = Number(r.cogs_out_lc ?? 0);
          totalStockValueLc += stockValueLc;
          totalCogsOutLc += cogsOutLc;
          const annualizedCogs = cogsOutLc * (365 / spanDays);
          const turnoverRatio =
            stockValueLc > 0 ? Number((annualizedCogs / stockValueLc).toFixed(2)) : 0;
          const dioDays =
            annualizedCogs > 0 ? Math.round((stockValueLc / annualizedCogs) * 365) : 0;
          return {
            itemId: Number(r.item_id),
            itemCode: String(r.item_code),
            itemName: String(r.item_name),
            stockQty,
            stockValueLc,
            outQty,
            cogsOutLc,
            turnoverRatio,
            dioDays,
            basisValue: totalCogsOutLc > 0 || cogsOutLc > 0 ? cogsOutLc : stockValueLc,
          };
        });
        const useCogsBasis = totalCogsOutLc > 0;
        const sorted = [...mapped].sort((a, b) =>
          (useCogsBasis ? b.cogsOutLc : b.stockValueLc) -
          (useCogsBasis ? a.cogsOutLc : a.stockValueLc)
        );
        const totalBasis = sorted.reduce(
          (acc, x) => acc + (useCogsBasis ? x.cogsOutLc : x.stockValueLc),
          0
        );
        let runningPct = 0;
        abcRows = sorted.map((item, idx) => {
          const val = useCogsBasis ? item.cogsOutLc : item.stockValueLc;
          const sharePct = totalBasis > 0 ? Number(((val / totalBasis) * 100).toFixed(2)) : 0;
          runningPct = Number(Math.min(100, runningPct + sharePct).toFixed(2));
          const abcClass: 'A' | 'B' | 'C' =
            idx === 0 || runningPct <= 80 ? 'A' : runningPct <= 95 ? 'B' : 'C';
          return {
            itemId: item.itemId,
            itemCode: item.itemCode,
            itemName: item.itemName,
            stockQty: item.stockQty,
            stockValueLc: item.stockValueLc,
            outQty: item.outQty,
            cogsOutLc: item.cogsOutLc,
            turnoverRatio: item.turnoverRatio,
            dioDays: item.dioDays,
            sharePct,
            cumulativePct: runningPct,
            abcClass,
          };
        });
      }
      const inventoryAbc = {
        rows: abcRows,
        summary: {
          totalStockValueLc,
          totalCogsOutLc,
          classACount: abcRows.filter((r) => r.abcClass === 'A').length,
          classBCount: abcRows.filter((r) => r.abcClass === 'B').length,
          classCCount: abcRows.filter((r) => r.abcClass === 'C').length,
        },
      };

      // 6. Eficiencia y Variación de Producción
      let prodRows: PyExecutiveAnalyticsSuite['productionVariance']['rows'] = [];
      let totalInputCostLc = 0;
      let totalWipBalanceLc = 0;
      let totalProdVarLc = 0;
      if (tbl.has_prod) {
        const prdRes = await client.query(
          `SELECT doc_entry, doc_num_formatted, parent_item_code, parent_item_name, status,
                  posting_date, planned_qty, completed_qty, rejected_qty,
                  actual_item_comp_cost_lc, actual_resource_cost_lc, actual_additional_cost_lc,
                  actual_product_cost_lc, wip_balance_lc, total_variance_lc
           FROM prod_orders
           WHERE company_id = $1 AND status <> 'CANCELLED'
             AND posting_date BETWEEN $2::DATE AND $3::DATE
           ORDER BY doc_entry DESC LIMIT 50`,
          [ctx.companyId, fromDate, toDate]
        );
        prodRows = prdRes.rows.map((r) => {
          const plannedQty = Number(r.planned_qty ?? 0);
          const completedQty = Number(r.completed_qty ?? 0);
          const rejectedQty = Number(r.rejected_qty ?? 0);
          const inputCostLc = Math.round(
            Number(r.actual_item_comp_cost_lc ?? 0) +
              Number(r.actual_resource_cost_lc ?? 0) +
              Number(r.actual_additional_cost_lc ?? 0)
          );
          const outputProductCostLc = Math.round(Number(r.actual_product_cost_lc ?? 0));
          const wipBalanceLc = Math.round(Number(r.wip_balance_lc ?? 0));
          const totalVarianceLc = Math.round(Number(r.total_variance_lc ?? 0));
          totalInputCostLc += inputCostLc;
          totalWipBalanceLc += wipBalanceLc;
          totalProdVarLc += totalVarianceLc;
          return {
            docEntry: Number(r.doc_entry),
            docNumFormatted: String(r.doc_num_formatted),
            parentItemCode: String(r.parent_item_code),
            parentItemName: String(r.parent_item_name),
            status: String(r.status),
            postingDate: isoDate(r.posting_date),
            plannedQty,
            completedQty,
            rejectedQty,
            yieldPct:
              plannedQty > 0 ? Number(((completedQty / plannedQty) * 100).toFixed(2)) : 0,
            inputCostLc,
            outputProductCostLc,
            wipBalanceLc,
            totalVarianceLc,
          };
        });
      }
      const productionVariance = {
        rows: prodRows,
        summary: {
          ordersCount: prodRows.length,
          avgYieldPct: prodRows.length
            ? Number(
                (prodRows.reduce((a, r) => a + r.yieldPct, 0) / prodRows.length).toFixed(2)
              )
            : 0,
          totalInputCostLc,
          totalWipBalanceLc,
          totalVarianceLc: totalProdVarLc,
        },
      };

      // 7. Parte Mod 02 del Semáforo Fiscal DNIT / SIFEN / IPS
      const compRes = await client.query(
        `SELECT company_code, tax_id, legal_name FROM adm_companies WHERE company_id = $1 LIMIT 1`,
        [ctx.companyId]
      );
      const companyCode = compRes.rows[0]?.company_code ? String(compRes.rows[0].company_code) : null;
      const ruc = compRes.rows[0]?.tax_id ? String(compRes.rows[0].tax_id) : null;
      const taxYear = Number(asOfDate.slice(0, 4));
      const taxMonth = Number(asOfDate.slice(5, 7));

      let sifenPendingBatchCount = 0;
      let sifenContingencyCount = 0;
      let sifenValidationFailedCount = 0;
      if (tbl.has_sifen) {
        const sRes = await client.query(
          `SELECT
             COUNT(*) FILTER (WHERE status IN ('SIGNED_OFFLINE', 'CONTINGENCY_PENDING'))::INT AS pending_batch,
             COUNT(*) FILTER (WHERE status = 'CONTINGENCY_PENDING')::INT AS contingency_cnt,
             COUNT(*) FILTER (WHERE validation_ok = FALSE)::INT AS failed_cnt
           FROM sifen_documents WHERE company_id = $1`,
          [ctx.companyId]
        );
        sifenPendingBatchCount = Number(sRes.rows[0]?.pending_batch ?? 0);
        sifenContingencyCount = Number(sRes.rows[0]?.contingency_cnt ?? 0);
        sifenValidationFailedCount = Number(sRes.rows[0]?.failed_cnt ?? 0);
      }

      const rgStats = await client.query(
        `SELECT
           COUNT(*) FILTER (WHERE book_type = 'VENTAS' AND status <> 'ANULADO')::INT AS ventas_cnt,
           COUNT(*) FILTER (WHERE book_type = 'VENTAS' AND status <> 'ANULADO' AND (cdc_44 IS NULL OR TRIM(cdc_44) = ''))::INT AS missing_cdc
         FROM fin_py_rg90_ledger
         WHERE company_id = $1 AND period_year = $2 AND period_month = $3`,
        [ctx.companyId, taxYear, taxMonth]
      );
      const rg90VentasCount = Number(rgStats.rows[0]?.ventas_cnt ?? 0);
      const rg90MissingCdcCount = Number(rgStats.rows[0]?.missing_cdc ?? 0);

      const f120Res = await client.query(
        `SELECT status FROM fin_py_tax_declarations
         WHERE company_id = $1 AND form_code = 'FORM_120_IVA'
           AND period_year = $2 AND period_month = $3 LIMIT 1`,
        [ctx.companyId, taxYear, taxMonth]
      );
      const form120Status = f120Res.rows[0]?.status ? String(f120Res.rows[0].status) : null;

      let ipsPayrollPostedThisMonth = false;
      if (tbl.has_payroll) {
        const pbRes = await client.query(
          `SELECT COUNT(*)::INT AS cnt
           FROM hr_payroll_batches
           WHERE company_id = $1 AND status IN ('POSTED', 'PAID')
             AND EXTRACT(YEAR FROM posting_date)::INT = $2
             AND EXTRACT(MONTH FROM posting_date)::INT = $3`,
          [ctx.companyId, taxYear, taxMonth]
        );
        ipsPayrollPostedThisMonth = Number(pbRes.rows[0]?.cnt ?? 0) > 0;
      }

      return {
        pnlComparative,
        cashflowForecast,
        grossMargin,
        aging,
        inventoryAbc,
        productionVariance,
        fiscalBase: {
          companyCode,
          ruc,
          taxYear,
          taxMonth,
          sifenPendingBatchCount,
          sifenContingencyCount,
          sifenValidationFailedCount,
          rg90VentasCount,
          rg90MissingCdcCount,
          form120Status,
          ipsPayrollPostedThisMonth,
        },
      };
    });

    // Consultar timbrados reales en Mod 01 (enlazando por company_code / tax_id)
    let timbradosTotal = 0;
    let timbradosExpired = 0;
    let timbradosExpiringSoon = 0;
    try {
      const m1Pool = getMod01Pool();
      const { companyCode, ruc } = mod02Suite.fiscalBase;
      if (companyCode || ruc) {
        const c1 = await m1Pool.query(
          `SELECT company_id FROM adm_companies
           WHERE company_code = $1 OR ($2 <> '' AND tax_id = $2) LIMIT 1`,
          [companyCode ?? '', ruc ?? '']
        );
        if (c1.rows.length > 0) {
          const tRes = await m1Pool.query(
            `SELECT * FROM adm_py_timbrados WHERE company_id = $1 AND is_active = TRUE`,
            [Number(c1.rows[0].company_id)]
          );
          timbradosTotal = tRes.rows.length;
          for (const t of tRes.rows) {
            const health = evaluateTimbradoHealth(
              {
                validFrom: isoDate(t.valid_from),
                validTo: isoDate(t.valid_to),
                numberTo: Number(t.number_to),
                nextNumber: Number(t.next_number),
                isActive: Boolean(t.is_active),
              },
              asOfDate
            );
            if (health.status === 'EXPIRED' || health.status === 'EXHAUSTED') {
              timbradosExpired += 1;
            } else if (health.status === 'EXPIRING_SOON' || health.remainingNumbers <= 100) {
              timbradosExpiringSoon += 1;
            }
          }
        }
      }
    } catch {
      // Tolerar si BD Mod 01 no está inicializada en escenarios aislados sin Mod 01
    }

    const fb = mod02Suite.fiscalBase;
    const nextForm120DueDate = fb.ruc
      ? getForm120DueDate(fb.ruc, fb.taxYear, fb.taxMonth)
      : `${fb.taxMonth === 12 ? fb.taxYear + 1 : fb.taxYear}-${String(fb.taxMonth === 12 ? 1 : fb.taxMonth + 1).padStart(2, '0')}-25`;
    const ipsNextMonth = fb.taxMonth === 12 ? 1 : fb.taxMonth + 1;
    const ipsNextYear = fb.taxMonth === 12 ? fb.taxYear + 1 : fb.taxYear;
    const ipsDueDate = `${ipsNextYear}-${String(ipsNextMonth).padStart(2, '0')}-15`;

    const alerts: PyExecutiveAnalyticsSuite['fiscalSemaphore']['alerts'] = [];
    if (timbradosExpired > 0) {
      alerts.push({
        severity: 'ROJO',
        area: 'TIMBRADO',
        message: `${timbradosExpired} timbrado(s) DNIT vencido(s) o agotado(s) en Administración Mod 01.`,
      });
    } else if (timbradosExpiringSoon > 0) {
      alerts.push({
        severity: 'AMARILLO',
        area: 'TIMBRADO',
        message: `${timbradosExpiringSoon} timbrado(s) próximo(s) a vencer o con rango bajo.`,
      });
    } else if (timbradosTotal > 0) {
      alerts.push({
        severity: 'VERDE',
        area: 'TIMBRADO',
        message: `${timbradosTotal} timbrado(s) vigente(s) sin alertas críticas.`,
      });
    }

    if (fb.sifenValidationFailedCount > 0) {
      alerts.push({
        severity: 'ROJO',
        area: 'SIFEN',
        message: `${fb.sifenValidationFailedCount} DE(s) con error de validación XSD/XMLDSig local.`,
      });
    } else if (fb.sifenContingencyCount > 0) {
      alerts.push({
        severity: 'AMARILLO',
        area: 'SIFEN',
        message: `${fb.sifenContingencyCount} DE(s) en contingencia (plazo legal de regularización 72 hs).`,
      });
    } else if (fb.sifenPendingBatchCount > 0) {
      alerts.push({
        severity: 'AMARILLO',
        area: 'SIFEN',
        message: `${fb.sifenPendingBatchCount} DE(s) firmado(s) pendiente(s) de empaquetar en lote.`,
      });
    }

    if (fb.rg90MissingCdcCount > 0) {
      alerts.push({
        severity: 'AMARILLO',
        area: 'RG90',
        message: `${fb.rg90MissingCdcCount} comprobante(s) RG 90 Ventas del período sin CDC de 44 dígitos vinculado.`,
      });
    }

    if (!fb.form120Status || fb.form120Status === 'DRAFT') {
      alerts.push({
        severity: fb.rg90VentasCount > 0 ? 'AMARILLO' : 'VERDE',
        area: 'FORM120',
        message: `Formulario 120 IVA (${fb.taxYear}-${String(fb.taxMonth).padStart(2, '0')}): ${fb.form120Status ?? 'PENDIENTE DE GENERAR'} · Vence ${nextForm120DueDate}.`,
      });
    } else {
      alerts.push({
        severity: 'VERDE',
        area: 'FORM120',
        message: `Formulario 120 IVA en estado ${fb.form120Status} (Vencimiento ${nextForm120DueDate}).`,
      });
    }

    alerts.push({
      severity: fb.ipsPayrollPostedThisMonth ? 'VERDE' : 'AMARILLO',
      area: 'IPS',
      message: fb.ipsPayrollPostedThisMonth
        ? `Nómina IPS del período contabilizada · Vencimiento REI/pago ${ipsDueDate}.`
        : `Nómina mensual pendiente de contabilización en Mod 14 · Vencimiento REI IPS ${ipsDueDate}.`,
    });

    const overallStatus: 'VERDE' | 'AMARILLO' | 'ROJO' = alerts.some((a) => a.severity === 'ROJO')
      ? 'ROJO'
      : alerts.some((a) => a.severity === 'AMARILLO')
        ? 'AMARILLO'
        : 'VERDE';

    return {
      fromDate,
      toDate,
      asOfDate,
      pnlComparative: mod02Suite.pnlComparative,
      cashflowForecast: mod02Suite.cashflowForecast,
      grossMargin: mod02Suite.grossMargin,
      aging: mod02Suite.aging,
      inventoryAbc: mod02Suite.inventoryAbc,
      productionVariance: mod02Suite.productionVariance,
      fiscalSemaphore: {
        overallStatus,
        ruc: fb.ruc,
        taxYear: fb.taxYear,
        taxMonth: fb.taxMonth,
        nextForm120DueDate,
        ipsDueDate,
        metrics: {
          timbradosTotal,
          timbradosExpired,
          timbradosExpiringSoon,
          sifenPendingBatchCount: fb.sifenPendingBatchCount,
          sifenContingencyCount: fb.sifenContingencyCount,
          sifenValidationFailedCount: fb.sifenValidationFailedCount,
          rg90VentasCount: fb.rg90VentasCount,
          rg90MissingCdcCount: fb.rg90MissingCdcCount,
          form120Status: fb.form120Status,
          ipsPayrollPostedThisMonth: fb.ipsPayrollPostedThisMonth,
        },
        alerts,
      },
    };
  }

  async getOperationalPulse(ctx: Mod02Context): Promise<{
    activeItemsCount: number;
    lowStockItemsCount: number;
    monthInvoicesCount: number;
    monthSalesLc: number;
    activeProductionOrdersCount: number;
    openServiceCallsCount: number;
    activeEmployeesCount: number;
    activeProjectsCount: number;
  }> {
    await this.ensureMod16SchemaInitialized();
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      await client.query('SET TRANSACTION READ ONLY');
      const reg = await client.query(
        `SELECT
           to_regclass('public.inv_items') IS NOT NULL AS has_inv,
           to_regclass('public.inv_item_warehouse_stock') IS NOT NULL AS has_inv_stock,
           to_regclass('public.sls_invoices') IS NOT NULL AS has_sls,
           to_regclass('public.prod_orders') IS NOT NULL AS has_prod,
           to_regclass('public.svc_calls') IS NOT NULL AS has_svc,
           to_regclass('public.hr_employees') IS NOT NULL AS has_hr,
           to_regclass('public.prj_projects') IS NOT NULL AS has_prj`
      );
      const t = reg.rows[0] ?? {};

      let activeItemsCount = 0;
      let lowStockItemsCount = 0;
      if (t.has_inv && t.has_inv_stock) {
        const invRes = await client.query(
          `SELECT
             COUNT(*)::INT AS active_items,
             COUNT(*) FILTER (WHERE i.min_inventory_global > 0 AND COALESCE(st.stock_qty, 0) < i.min_inventory_global)::INT AS low_stock_items
           FROM inv_items i
           LEFT JOIN (
             SELECT company_id, item_id, SUM(in_stock_qty) AS stock_qty
             FROM inv_item_warehouse_stock
             WHERE company_id = $1
             GROUP BY company_id, item_id
           ) st ON st.company_id = i.company_id AND st.item_id = i.item_id
           WHERE i.company_id = $1 AND i.is_active = TRUE`,
          [ctx.companyId]
        );
        activeItemsCount = Number(invRes.rows[0]?.active_items ?? 0);
        lowStockItemsCount = Number(invRes.rows[0]?.low_stock_items ?? 0);
      }

      let monthInvoicesCount = 0;
      let monthSalesLc = 0;
      if (t.has_sls) {
        const monthStart = `${new Date().toISOString().slice(0, 8)}01`;
        const slsRes = await client.query(
          `SELECT COUNT(*)::INT AS inv_cnt, COALESCE(SUM(doc_total_lc), 0)::NUMERIC(19,0) AS total_lc
           FROM sls_invoices
           WHERE company_id = $1
             AND cancel_status = 'NONE'
             AND doc_status <> 'CANCELLED'
             AND posting_date >= $2::DATE`,
          [ctx.companyId, monthStart]
        );
        monthInvoicesCount = Number(slsRes.rows[0]?.inv_cnt ?? 0);
        monthSalesLc = Number(slsRes.rows[0]?.total_lc ?? 0);
      }

      let activeProductionOrdersCount = 0;
      if (t.has_prod) {
        const prodRes = await client.query(
          `SELECT COUNT(*)::INT AS cnt
           FROM prod_orders
           WHERE company_id = $1 AND status IN ('PLANNED', 'RELEASED')`,
          [ctx.companyId]
        );
        activeProductionOrdersCount = Number(prodRes.rows[0]?.cnt ?? 0);
      }

      let openServiceCallsCount = 0;
      if (t.has_svc) {
        const svcRes = await client.query(
          `SELECT COUNT(*)::INT AS cnt
           FROM svc_calls c
           JOIN svc_call_statuses st ON st.status_id = c.status_id
           WHERE c.company_id = $1 AND st.is_closed_status = FALSE`,
          [ctx.companyId]
        );
        openServiceCallsCount = Number(svcRes.rows[0]?.cnt ?? 0);
      }

      let activeEmployeesCount = 0;
      if (t.has_hr) {
        const hrRes = await client.query(
          `SELECT COUNT(*)::INT AS cnt
           FROM hr_employees
           WHERE company_id = $1 AND is_active = TRUE`,
          [ctx.companyId]
        );
        activeEmployeesCount = Number(hrRes.rows[0]?.cnt ?? 0);
      }

      let activeProjectsCount = 0;
      if (t.has_prj) {
        const prjRes = await client.query(
          `SELECT COUNT(*)::INT AS cnt
           FROM prj_projects
           WHERE company_id = $1 AND is_subproject = FALSE AND status = 'STARTED'`,
          [ctx.companyId]
        );
        activeProjectsCount = Number(prjRes.rows[0]?.cnt ?? 0);
      }

      return {
        activeItemsCount,
        lowStockItemsCount,
        monthInvoicesCount,
        monthSalesLc,
        activeProductionOrdersCount,
        openServiceCallsCount,
        activeEmployeesCount,
        activeProjectsCount,
      };
    });
  }
}
