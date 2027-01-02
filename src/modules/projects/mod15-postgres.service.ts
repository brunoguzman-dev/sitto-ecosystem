import type { Pool, PoolClient } from 'pg';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import { readBootstrapSqlOrThrow } from '@/modules/shared/runtime-schema-guard';
import { isDemoSeedingAllowed } from '@/lib/demo-mode';
import { nextAtomicDocNumInTx } from '@/modules/shared/erp-doc-sequence';
import {
  getMod02Pool,
  isoDate,
  lookupExchangeRateInTx,
  withMod02CompanyTx,
  type Mod02Context,
} from '@/modules/finance/mod02-db';
import { resolveDefaultWarehouseCodeInTx } from '@/modules/inventory/mod09-operational-sync';
import { allocatePyTimbradoInTx } from '@/modules/administration/py-timbrado-allocator';
import { Mod02FixedAssetsPgService } from '@/modules/finance/mod02-fixed-assets.service';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import type { JournalEntryLineInput } from '@/modules/finance/mod02-shared';
import {
  computeCriticalPathCpm,
  computeEvmMetrics,
  detectStageDependencyCycle,
  Mod15ApiError,
  nextMonthFirstDayIso,
  type CompletionCalcMode,
  type CpmDependencyEdge,
  type FinancialDirection,
  type IssuePriority,
  type LinkedDocCategory,
  type ProjectBillingModel,
  type ProjectReportKey,
  type ProjectRiskLevel,
  type ProjectSetupCatalog,
  type ProjectStatus,
  type ProjectType,
  type RevRecCalcMethod,
  type StageDependencyType,
} from './mod15-shared';

let mod15SchemaInitPromise: Promise<void> | null = null;

const PRJ_DATE_COLUMNS = [
  'valid_from',
  'valid_to',
  'start_date',
  'due_date',
  'closing_date',
  'close_date',
  'actual_start_date',
  'actual_close_date',
  'entered_date',
  'closed_date',
  'posting_date',
  'auto_storno_date',
] as const;

const PRJ_TS_COLUMNS = [
  'created_at',
  'updated_at',
  'linked_at',
] as const;

function normalizePrjRowDates<T extends Record<string, unknown>>(row: T): T {
  const copy: Record<string, unknown> = { ...row };
  for (const col of PRJ_DATE_COLUMNS) {
    if (copy[col] instanceof Date || (typeof copy[col] === 'string' && copy[col])) {
      copy[col] = isoDate(copy[col]);
    }
  }
  for (const col of PRJ_TS_COLUMNS) {
    if (copy[col] instanceof Date) {
      copy[col] = (copy[col] as Date).toISOString();
    }
  }
  for (const idCol of [
    'project_id',
    'stage_id',
    'issue_id',
    'link_id',
    'recog_id',
    'root_project_id',
    'parent_project_id',
    'target_fixed_asset_id',
  ]) {
    if (copy[idCol] !== undefined && copy[idCol] !== null) {
      copy[idCol] = Number(copy[idCol]);
    }
  }
  return copy as T;
}

export interface UpsertProjectStageInput {
  stageId?: number;
  tempRef?: string;
  stageOrder?: number;
  stageCatId?: number;
  stageCatCode?: string;
  taskCatId?: number | null;
  taskCatCode?: string | null;
  description: string;
  ownerEmployeeId?: number | null;
  startDate: string;
  closeDate: string;
  plannedHours?: string | number;
  plannedCostLc?: string | number;
  plannedRevenueLc?: string | number;
  completionPct?: string | number;
  isFinished?: boolean;
  isChargeable?: boolean;
  isMilestone?: boolean;
  milestoneServiceItemCode?: string | null;
  overrideDependency?: boolean;
  predecessors?: Array<{
    predecessorStageId?: number;
    predecessorTempRef?: string;
    dependencyType?: StageDependencyType;
    lagDays?: number;
  }>;
}

export interface UpsertProjectInput {
  projectId?: number;
  seriesId?: number;
  projectType?: ProjectType;
  billingModel?: ProjectBillingModel;
  name: string;
  financialProjectCode?: string | null;
  parentProjectId?: number | null;
  parentStageId?: number | null;
  bpId?: number | null;
  bpCode?: string | null;
  bpName?: string | null;
  ownerEmployeeId?: number;
  branchId?: number | null;
  targetFixedAssetId?: number | null;
  cipClearingAcctCode?: string;
  status?: ProjectStatus;
  riskLevel?: ProjectRiskLevel;
  startDate: string;
  dueDate: string;
  closingDate?: string | null;
  completionPct?: string | number;
  completionCalcMode?: CompletionCalcMode;
  autoLinkByFinProject?: boolean;
  currencyCode?: string;
  dim1Code?: string | null;
  dim2Code?: string | null;
  dim3Code?: string | null;
  dim4Code?: string | null;
  dim5Code?: string | null;
  plannedRevenueLc?: string | number;
  plannedCostLc?: string | number;
  defaultExpenseMarkupPct?: string | number;
  actualGlExpenseLc?: string | number;
  remarks?: string | null;
  forceClose?: boolean;
  stages?: UpsertProjectStageInput[];
}

export interface LinkProjectDocumentInput {
  stageId?: number | null;
  docCategory: LinkedDocCategory;
  docObjType: number;
  docEntry: number;
  docLineNum?: number | null;
  docNum?: number | null;
  postingDate: string;
  financialDirection: FinancialDirection;
  amountLc: string | number;
  baseDocObjType?: number | null;
  baseDocEntry?: number | null;
  isAutoLinked?: boolean;
  isChargeable?: boolean;
  markupPct?: string | number | null;
}

export class Mod15ProjectsPgService {
  private readonly pool: Pool;
  private readonly finance: Mod02FinancePgService;
  private readonly fixedAssets: Mod02FixedAssetsPgService;
  private readonly bootstrappedCompanies = new Set<number>();

  constructor(pool?: Pool) {
    this.pool = pool ?? getMod02Pool();
    this.finance = new Mod02FinancePgService(this.pool);
    this.fixedAssets = new Mod02FixedAssetsPgService(this.finance, this.pool);
  }

  async ensureMod15SchemaInitialized(): Promise<void> {
    if (!mod15SchemaInitPromise) {
      mod15SchemaInitPromise = (async () => {
        const schemaCheckSql = `
          SELECT 1
          FROM information_schema.tables
          WHERE table_schema = 'public'
            AND table_name = 'prj_projects'
            AND to_regclass('public.prj_linked_documents') IS NOT NULL
          LIMIT 1`;
        const chk = await this.pool.query(schemaCheckSql);
        if (chk.rowCount && chk.rowCount > 0) return;

        const client = await this.pool.connect();
        try {
          await client.query('BEGIN');
          await client.query('SELECT pg_advisory_xact_lock(150015)');
          const rechk = await client.query(schemaCheckSql);
          if (rechk.rowCount && rechk.rowCount > 0) {
            await client.query('COMMIT');
            return;
          }

          const sql = readBootstrapSqlOrThrow(
            'prisma/erp_mod15_projects.sql',
            'tablas Proyectos (Mod 15)'
          );
          await client.query(sql);
          await client.query('COMMIT');
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {});
          throw err;
        } finally {
          client.release();
        }
      })().catch((err) => {
        mod15SchemaInitPromise = null;
        throw err;
      });
    }
    return mod15SchemaInitPromise;
  }

  async ensureProjectGlAccountsInTx(client: PoolClient, companyId: number): Promise<void> {
    const rootsRes = await client.query(
      `SELECT account_id, drawer_code FROM fin_chart_of_accounts
       WHERE company_id = $1 AND level_num = 1`,
      [companyId]
    );
    if (rootsRes.rows.length === 0) return;

    const byDrawer = new Map<string, number>();
    for (const r of rootsRes.rows) {
      byDrawer.set(String(r.drawer_code), Number(r.account_id));
    }

    const specs: Array<{
      code: string;
      name: string;
      drawer: string;
      type: 'REVENUE' | 'EXPENSE' | 'OTHER';
    }> = [
      {
        code: '1.1.02.005',
        name: 'Activo Contractual - Ingresos No Facturados NIIF 15',
        drawer: 'ASSETS',
        type: 'OTHER',
      },
      {
        code: '1.2.01.009',
        name: 'Obras en Curso / Proyectos CAPEX (CIP)',
        drawer: 'ASSETS',
        type: 'OTHER',
      },
      {
        code: '2.1.04.005',
        name: 'Pasivo Contractual - Ingresos Diferidos NIIF 15',
        drawer: 'LIABILITIES',
        type: 'OTHER',
      },
      {
        code: '4.1.03.001',
        name: 'Ingresos Reconocidos por Avance de Obra (PoC)',
        drawer: 'REVENUES',
        type: 'REVENUE',
      },
    ];

    for (let i = 0; i < specs.length; i++) {
      const s = specs[i];
      const parentId = byDrawer.get(s.drawer);
      if (!parentId) continue;
      await client.query(
        `INSERT INTO fin_chart_of_accounts (
           company_id, account_code, format_code, name, drawer_code, account_type,
           parent_account_id, level_num, sort_order, is_postable
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, 4, $8, TRUE)
         ON CONFLICT (company_id, account_code) DO NOTHING`,
        [companyId, s.code, s.code.replace(/\./g, ''), s.name, s.drawer, s.type, parentId, 950 + i]
      );
    }
  }

  async ensureCompanyProjectsBootstrapped(
    ctx: Mod02Context,
    opts?: { skipDemoSeed?: boolean }
  ): Promise<void> {
    if (this.bootstrappedCompanies.has(ctx.companyId)) return;
    await this.ensureMod15SchemaInitialized();

    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      await client.query(
        `INSERT INTO prj_financial_projects (company_id, project_code, name, valid_from, valid_to, created_by, updated_by)
         SELECT $1, c, n, '2026-01-01'::date, '2028-12-31'::date, $4, $4
         FROM unnest($2::varchar[], $3::varchar[]) AS t(c, n)
         ON CONFLICT (company_id, project_code) DO NOTHING`,
        [
          ctx.companyId,
          ['PRJ-ERP-2026', 'PRJ-PLANTA-01', 'PRJ-CAPEX-01'],
          [
            'Implementación Integral ERP Corporativo',
            'Montaje y Automatización Planta Industrial',
            'Proyecto Interno CAPEX Infraestructura',
          ],
          ctx.userId,
        ]
      );

      await client.query(
        `INSERT INTO prj_stage_catalog (company_id, code, name, default_chargeable)
         SELECT $1, c, n, chg
         FROM unnest($2::varchar[], $3::varchar[], $4::boolean[]) AS t(c, n, chg)
         ON CONFLICT (company_id, code) DO NOTHING`,
        [
          ctx.companyId,
          ['ANALISIS', 'DISENO', 'CONSTRUCCION', 'PRUEBAS', 'CIERRE'],
          [
            'Análisis y Relevamiento',
            'Ingeniería de Detalle y Diseño',
            'Construcción, Desarrollo y Montaje',
            'Pruebas FAT/SAT y Certificación',
            'Puesta en Marcha y Entrega Final',
          ],
          [true, true, true, true, true],
        ]
      );

      await client.query(
        `INSERT INTO prj_task_catalog (company_id, code, name, default_labor_item_code)
         SELECT $1, c, n, it
         FROM unnest($2::varchar[], $3::varchar[], $4::varchar[]) AS t(c, n, it)
         ON CONFLICT (company_id, code) DO NOTHING`,
        [
          ctx.companyId,
          ['ING-HR', 'DEV-HR', 'INSTAL', 'QA-FAT'],
          [
            'Ingeniería y Diseño Técnico',
            'Desarrollo y Configuración',
            'Montaje en Campo',
            'Pruebas Integrales y QA',
          ],
          ['SRV-MANO-OBRA-HR', 'SRV-CONSULTORIA-HR', 'SRV-MANO-OBRA-HR', 'SRV-CONSULTORIA-HR'],
        ]
      );

      await client.query(
        `INSERT INTO prj_issue_areas (company_id, code, name)
         SELECT $1, c, n
         FROM unnest($2::varchar[], $3::varchar[]) AS t(c, n)
         ON CONFLICT (company_id, code) DO NOTHING`,
        [
          ctx.companyId,
          ['TECNICO', 'SUMINISTROS', 'FINANCIERO', 'LEGAL'],
          ['Ingeniería y Técnico', 'Abastecimiento y Logística', 'Financiero y Facturación', 'Contratos y Legal'],
        ]
      );

      await this.ensureProjectGlAccountsInTx(client, ctx.companyId);

      const cntRes = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM prj_projects WHERE company_id = $1`,
        [ctx.companyId]
      );
      if (!opts?.skipDemoSeed && isDemoSeedingAllowed() && Number(cntRes.rows[0]?.cnt ?? 0) === 0) {
        const bpRes = await client.query(
          `SELECT bp_id, bp_code, bp_name FROM bp_master
           WHERE company_id = $1 AND bp_type = 'CUSTOMER' ORDER BY bp_id LIMIT 1`,
          [ctx.companyId]
        );
        const bp = bpRes.rows[0];
        const catRes = await client.query(
          `SELECT stage_cat_id, code FROM prj_stage_catalog WHERE company_id = $1`,
          [ctx.companyId]
        );
        const catByCode = new Map(catRes.rows.map((r) => [String(r.code), Number(r.stage_cat_id)]));

        const pType: ProjectType = bp ? 'EXTERNAL' : 'INTERNAL';
        const pIns = await client.query(
          `INSERT INTO prj_projects (
             company_id, series_id, project_num, project_type, billing_model, name,
             financial_project_code, bp_id, bp_code, bp_name, owner_employee_id, branch_id,
             status, risk_level, start_date, due_date, completion_pct, completion_calc_mode,
             auto_link_by_fin_project, currency_code, planned_revenue_lc, planned_cost_lc,
             default_expense_markup_pct, created_by, updated_by
           ) VALUES (
             $1, 75, 1, $2, 'HYBRID', 'Modernización Eléctrica Planta Central',
             'PRJ-PLANTA-01', $3, $4, $5, 1, $6,
             'STARTED', 'MEDIUM', '2026-11-01', '2027-02-28', 25, 'WEIGHTED_BY_COST',
             TRUE, 'PYG', 450000000, 310000000, 15, $7, $7
           ) RETURNING project_id`,
          [
            ctx.companyId,
            pType,
            bp ? Number(bp.bp_id) : null,
            bp ? String(bp.bp_code) : null,
            bp ? String(bp.bp_name) : null,
            ctx.branchId ?? null,
            ctx.userId,
          ]
        );
        const prjId = Number(pIns.rows[0].project_id);

        const st1 = await client.query(
          `INSERT INTO prj_stages (
             company_id, project_id, stage_order, stage_cat_id, description,
             start_date, close_date, planned_hours, planned_cost_lc, planned_revenue_lc,
             completion_pct, is_finished, is_chargeable, is_milestone
           ) VALUES ($1, $2, 1, $3, 'Relevamiento e Ingeniería de Detalle',
             '2026-11-01', '2026-11-20', 160, 60000000, 90000000, 100, TRUE, TRUE, TRUE)
           RETURNING stage_id`,
          [ctx.companyId, prjId, catByCode.get('DISENO') ?? catRes.rows[0].stage_cat_id]
        );
        const st2 = await client.query(
          `INSERT INTO prj_stages (
             company_id, project_id, stage_order, stage_cat_id, description,
             start_date, close_date, planned_hours, planned_cost_lc, planned_revenue_lc,
             completion_pct, is_finished, is_chargeable, is_milestone
           ) VALUES ($1, $2, 2, $3, 'Procura de Tableros y Montaje',
             '2026-11-21', '2027-01-31', 420, 190000000, 270000000, 20, FALSE, TRUE, TRUE)
           RETURNING stage_id`,
          [ctx.companyId, prjId, catByCode.get('CONSTRUCCION') ?? catRes.rows[0].stage_cat_id]
        );
        const st3 = await client.query(
          `INSERT INTO prj_stages (
             company_id, project_id, stage_order, stage_cat_id, description,
             start_date, close_date, planned_hours, planned_cost_lc, planned_revenue_lc,
             completion_pct, is_finished, is_chargeable, is_milestone
           ) VALUES ($1, $2, 3, $3, 'Pruebas SAT y Puesta en Marcha',
             '2027-02-01', '2027-02-28', 120, 60000000, 90000000, 0, FALSE, TRUE, TRUE)
           RETURNING stage_id`,
          [ctx.companyId, prjId, catByCode.get('PRUEBAS') ?? catRes.rows[0].stage_cat_id]
        );

        await client.query(
          `INSERT INTO prj_stage_dependencies (company_id, project_id, stage_id, predecessor_stage_id, dependency_type, lag_days)
           VALUES ($1, $2, $3, $4, 'FS', 0), ($1, $2, $5, $3, 'FS', 0)`,
          [
            ctx.companyId,
            prjId,
            Number(st2.rows[0].stage_id),
            Number(st1.rows[0].stage_id),
            Number(st3.rows[0].stage_id),
          ]
        );

        await this.recalculateProjectRollupInTx(client, ctx.companyId, prjId);
      }
    });

    this.bootstrappedCompanies.add(ctx.companyId);
  }

  async getOverview(ctx: Mod02Context) {
    await this.ensureCompanyProjectsBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const kpiRes = await client.query(
        `SELECT COUNT(*) FILTER (WHERE is_subproject = FALSE)::int AS root_projects,
                COUNT(*) FILTER (WHERE status = 'STARTED')::int AS active_projects,
                COUNT(*) FILTER (WHERE is_subproject = TRUE)::int AS subprojects_count,
                COALESCE(SUM(planned_revenue_lc) FILTER (WHERE is_subproject = FALSE), 0) AS portfolio_revenue_lc,
                COALESCE(SUM(planned_cost_lc) FILTER (WHERE is_subproject = FALSE), 0) AS portfolio_planned_cost_lc,
                COALESCE(SUM(actual_total_cost_lc) FILTER (WHERE is_subproject = FALSE), 0) AS portfolio_actual_cost_lc,
                COALESCE(SUM(invoiced_revenue_lc) FILTER (WHERE is_subproject = FALSE), 0) AS portfolio_invoiced_lc
         FROM prj_projects WHERE company_id = $1`,
        [ctx.companyId]
      );
      const issRes = await client.query(
        `SELECT COUNT(*) FILTER (WHERE is_closed = FALSE)::int AS open_issues,
                COUNT(*) FILTER (WHERE is_closed = TRUE)::int AS closed_issues
         FROM prj_open_issues WHERE company_id = $1`,
        [ctx.companyId]
      );
      const finProjects = await client.query(
        `SELECT * FROM prj_financial_projects WHERE company_id = $1 ORDER BY project_code`,
        [ctx.companyId]
      );
      const stageCatalog = await client.query(
        `SELECT * FROM prj_stage_catalog WHERE company_id = $1 ORDER BY stage_cat_id`,
        [ctx.companyId]
      );
      const taskCatalog = await client.query(
        `SELECT * FROM prj_task_catalog WHERE company_id = $1 ORDER BY task_cat_id`,
        [ctx.companyId]
      );
      const issueAreas = await client.query(
        `SELECT * FROM prj_issue_areas WHERE company_id = $1 ORDER BY area_id`,
        [ctx.companyId]
      );
      const bps = await client.query(
        `SELECT bp_id, bp_code, bp_name, bp_type FROM bp_master WHERE company_id = $1 ORDER BY bp_code LIMIT 50`,
        [ctx.companyId]
      );
      const k = kpiRes.rows[0];
      return {
        kpis: {
          rootProjects: Number(k?.root_projects ?? 0),
          activeProjects: Number(k?.active_projects ?? 0),
          subprojectsCount: Number(k?.subprojects_count ?? 0),
          openIssues: Number(issRes.rows[0]?.open_issues ?? 0),
          closedIssues: Number(issRes.rows[0]?.closed_issues ?? 0),
          portfolioRevenueLc: String(k?.portfolio_revenue_lc ?? '0'),
          portfolioPlannedCostLc: String(k?.portfolio_planned_cost_lc ?? '0'),
          portfolioActualCostLc: String(k?.portfolio_actual_cost_lc ?? '0'),
          portfolioInvoicedLc: String(k?.portfolio_invoiced_lc ?? '0'),
        },
        financialProjects: finProjects.rows.map(normalizePrjRowDates),
        stageCatalog: stageCatalog.rows,
        taskCatalog: taskCatalog.rows,
        issueAreas: issueAreas.rows,
        businessPartners: bps.rows,
      };
    });
  }

  async listSetupCatalog(ctx: Mod02Context, catalog: ProjectSetupCatalog) {
    await this.ensureCompanyProjectsBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      if (catalog === 'financial-projects') {
        const r = await client.query(
          `SELECT * FROM prj_financial_projects WHERE company_id = $1 ORDER BY project_code`,
          [ctx.companyId]
        );
        return r.rows.map(normalizePrjRowDates);
      }
      if (catalog === 'stages') {
        const r = await client.query(
          `SELECT * FROM prj_stage_catalog WHERE company_id = $1 ORDER BY stage_cat_id`,
          [ctx.companyId]
        );
        return r.rows;
      }
      if (catalog === 'tasks') {
        const r = await client.query(
          `SELECT * FROM prj_task_catalog WHERE company_id = $1 ORDER BY task_cat_id`,
          [ctx.companyId]
        );
        return r.rows;
      }
      const r = await client.query(
        `SELECT * FROM prj_issue_areas WHERE company_id = $1 ORDER BY area_id`,
        [ctx.companyId]
      );
      return r.rows;
    });
  }

  async upsertSetupCatalog(
    ctx: Mod02Context,
    catalog: ProjectSetupCatalog,
    payload: Record<string, unknown>
  ) {
    await this.ensureCompanyProjectsBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const code = String(payload.projectCode ?? payload.code ?? '').trim();
      const name = String(payload.name ?? '').trim();
      if (!code || !name) {
        throw new Mod15ApiError(400, 'PRJ_VALIDATION_ERROR', 'Código y nombre son obligatorios.');
      }

      if (catalog === 'financial-projects') {
        const r = await client.query(
          `INSERT INTO prj_financial_projects (
             company_id, project_code, name, valid_from, valid_to, is_active, created_by, updated_by
           ) VALUES ($1, $2, $3, $4::DATE, $5::DATE, $6, $7, $7)
           ON CONFLICT (company_id, project_code) DO UPDATE
             SET name = EXCLUDED.name, valid_from = EXCLUDED.valid_from,
                 valid_to = EXCLUDED.valid_to, is_active = EXCLUDED.is_active,
                 updated_at = NOW(), updated_by = $7, version = prj_financial_projects.version + 1
           RETURNING *`,
          [
            ctx.companyId,
            code,
            name,
            payload.validFrom ? String(payload.validFrom) : null,
            payload.validTo ? String(payload.validTo) : null,
            payload.isActive ?? true,
            ctx.userId,
          ]
        );
        return normalizePrjRowDates(r.rows[0]);
      }

      if (catalog === 'stages') {
        const r = await client.query(
          `INSERT INTO prj_stage_catalog (company_id, code, name, default_chargeable, is_active)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (company_id, code) DO UPDATE
             SET name = EXCLUDED.name, default_chargeable = EXCLUDED.default_chargeable, is_active = EXCLUDED.is_active
           RETURNING *`,
          [ctx.companyId, code, name, payload.defaultChargeable ?? true, payload.isActive ?? true]
        );
        return r.rows[0];
      }

      if (catalog === 'tasks') {
        const r = await client.query(
          `INSERT INTO prj_task_catalog (company_id, code, name, default_labor_item_code, is_active)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (company_id, code) DO UPDATE
             SET name = EXCLUDED.name, default_labor_item_code = EXCLUDED.default_labor_item_code, is_active = EXCLUDED.is_active
           RETURNING *`,
          [
            ctx.companyId,
            code,
            name,
            payload.defaultLaborItemCode ? String(payload.defaultLaborItemCode) : null,
            payload.isActive ?? true,
          ]
        );
        return r.rows[0];
      }

      const r = await client.query(
        `INSERT INTO prj_issue_areas (company_id, code, name, is_active)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (company_id, code) DO UPDATE SET name = EXCLUDED.name, is_active = EXCLUDED.is_active
         RETURNING *`,
        [ctx.companyId, code, name, payload.isActive ?? true]
      );
      return r.rows[0];
    });
  }

  private async validateParentHierarchyInTx(
    client: PoolClient,
    companyId: number,
    selfProjectId: number | null,
    parentProjectId: number
  ): Promise<{ rootProjectId: number; wbsDepth: number; parentWbsCode: string }> {
    if (selfProjectId && selfProjectId === parentProjectId) {
      throw new Mod15ApiError(
        422,
        'PRJ_HIERARCHY_CYCLE_OR_DEPTH_EXCEEDED',
        'Un proyecto no puede ser padre de sí mismo.'
      );
    }

    const ancRes = await client.query(
      `WITH RECURSIVE anc AS (
         SELECT project_id, parent_project_id, root_project_id, wbs_code, wbs_depth, 1 AS hop
         FROM prj_projects
         WHERE company_id = $1 AND project_id = $2
         UNION ALL
         SELECT p.project_id, p.parent_project_id, p.root_project_id, p.wbs_code, p.wbs_depth, anc.hop + 1
         FROM prj_projects p
         JOIN anc ON p.project_id = anc.parent_project_id
         WHERE p.company_id = $1 AND anc.hop < 20
       )
       SELECT * FROM anc`,
      [companyId, parentProjectId]
    );
    if (!ancRes.rows.length) {
      throw new Mod15ApiError(404, 'PRJ_PARENT_NOT_FOUND', `Proyecto padre #${parentProjectId} no encontrado.`);
    }

    for (const row of ancRes.rows) {
      if (selfProjectId && Number(row.project_id) === selfProjectId) {
        throw new Mod15ApiError(
          422,
          'PRJ_HIERARCHY_CYCLE_OR_DEPTH_EXCEEDED',
          `Ciclo WBS detectado al asignar padre #${parentProjectId} al proyecto #${selfProjectId}.`
        );
      }
    }

    const parentRow = ancRes.rows[0];
    const nextDepth = Number(parentRow.wbs_depth) + 1;
    if (nextDepth > 10) {
      throw new Mod15ApiError(
        422,
        'PRJ_HIERARCHY_CYCLE_OR_DEPTH_EXCEEDED',
        `Profundidad máxima WBS (10) excedida.`
      );
    }
    const rootProjectId = parentRow.root_project_id
      ? Number(parentRow.root_project_id)
      : Number(parentRow.project_id);

    return {
      rootProjectId,
      wbsDepth: nextDepth,
      parentWbsCode: String(parentRow.wbs_code),
    };
  }

  async createOrUpdateProject(ctx: Mod02Context, input: UpsertProjectInput) {
    await this.ensureCompanyProjectsBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const decRes = await client.query(
        `SELECT local_currency, decimals_amounts FROM adm_company_settings WHERE company_id = $1`,
        [ctx.companyId]
      );
      const dec = Number(decRes.rows[0]?.decimals_amounts ?? 2);
      const localCur = String(decRes.rows[0]?.local_currency ?? 'PYG').trim();

      let bpId = input.bpId ?? null;
      let bpCode = input.bpCode ?? null;
      let bpName = input.bpName ?? null;
      if (bpCode && !bpId) {
        const bpRes = await client.query(
          `SELECT bp_id, bp_code, bp_name FROM bp_master WHERE company_id = $1 AND bp_code = $2 LIMIT 1`,
          [ctx.companyId, bpCode]
        );
        if (bpRes.rows.length) {
          bpId = Number(bpRes.rows[0].bp_id);
          bpName = bpName ?? String(bpRes.rows[0].bp_name);
        }
      } else if (bpId && !bpCode) {
        const bpRes = await client.query(
          `SELECT bp_id, bp_code, bp_name FROM bp_master WHERE company_id = $1 AND bp_id = $2 LIMIT 1`,
          [ctx.companyId, bpId]
        );
        if (bpRes.rows.length) {
          bpCode = String(bpRes.rows[0].bp_code);
          bpName = bpName ?? String(bpRes.rows[0].bp_name);
        }
      }

      const projectType: ProjectType = input.projectType ?? 'EXTERNAL';
      if (projectType === 'EXTERNAL' && !bpId && !bpCode && !input.projectId) {
        throw new Mod15ApiError(
          400,
          'PRJ_EXTERNAL_BP_REQUIRED',
          'Los proyectos EXTERNAL requieren Socio de Negocio (bpId o bpCode).'
        );
      }

      if (input.financialProjectCode) {
        await client.query(
          `INSERT INTO prj_financial_projects (company_id, project_code, name, created_by, updated_by)
           VALUES ($1, $2, $3, $4, $4)
           ON CONFLICT (company_id, project_code) DO NOTHING`,
          [ctx.companyId, input.financialProjectCode.trim(), input.name, ctx.userId]
        );
      }

      let projectId = input.projectId ?? null;
      let rootProjectId: number | null = null;
      let isSubproject = false;
      let wbsDepth = 0;
      let wbsCode = '1';

      if (input.parentProjectId) {
        const h = await this.validateParentHierarchyInTx(
          client,
          ctx.companyId,
          projectId,
          input.parentProjectId
        );
        rootProjectId = h.rootProjectId;
        wbsDepth = h.wbsDepth;
        isSubproject = true;
        const sibRes = await client.query(
          `SELECT COUNT(*)::int AS cnt FROM prj_projects
           WHERE company_id = $1 AND parent_project_id = $2`,
          [ctx.companyId, input.parentProjectId]
        );
        wbsCode = `${h.parentWbsCode}.${Number(sibRes.rows[0]?.cnt ?? 0) + 1}`;
      }

      const nextStatus: ProjectStatus = input.status ?? 'STARTED';
      const finCode = input.financialProjectCode ? input.financialProjectCode.trim() : null;
      const autoLink = input.autoLinkByFinProject ?? true;

      if (!isSubproject && finCode && autoLink && nextStatus === 'STARTED') {
        const dupRes = await client.query(
          `SELECT project_id, name FROM prj_projects
           WHERE company_id = $1 AND is_subproject = FALSE
             AND financial_project_code = $2
             AND auto_link_by_fin_project = TRUE AND status = 'STARTED'
             AND ($3::bigint IS NULL OR project_id <> $3::bigint)
           LIMIT 1`,
          [ctx.companyId, finCode, projectId]
        );
        if (dupRes.rows.length > 0) {
          throw new Mod15ApiError(
            409,
            'PRJ_FIN_CODE_AMBIGUOUS_AUTOLINK',
            `Ya existe otro proyecto raíz activo con código financiero '${finCode}' y auto-enlace activo (#${dupRes.rows[0].project_id}).`
          );
        }
      }

      if (projectId) {
        const curRes = await client.query(
          `SELECT * FROM prj_projects WHERE company_id = $1 AND project_id = $2 FOR UPDATE`,
          [ctx.companyId, projectId]
        );
        if (!curRes.rows.length) {
          throw new Mod15ApiError(404, 'PRJ_NOT_FOUND', `Proyecto #${projectId} no encontrado.`);
        }
        const cur = curRes.rows[0];

        if (input.status === 'FINISHED' && !input.forceClose) {
          const openStages = await client.query(
            `SELECT stage_id FROM prj_stages WHERE company_id = $1 AND project_id = $2 AND is_finished = FALSE`,
            [ctx.companyId, projectId]
          );
          const openIssues = await client.query(
            `SELECT issue_id FROM prj_open_issues WHERE company_id = $1 AND project_id = $2 AND is_closed = FALSE`,
            [ctx.companyId, projectId]
          );
          const openChildren = await client.query(
            `SELECT project_id FROM prj_projects
             WHERE company_id = $1 AND parent_project_id = $2 AND status IN ('STARTED', 'PAUSED')`,
            [ctx.companyId, projectId]
          );
          if (openStages.rows.length > 0 || openIssues.rows.length > 0 || openChildren.rows.length > 0) {
            throw new Mod15ApiError(
              422,
              'PRJ_OPEN_SUBITEMS_EXIST',
              `No se puede cerrar el proyecto #${projectId}: etapas abiertas=${openStages.rows.length}, asuntos abiertos=${openIssues.rows.length}, subproyectos abiertos=${openChildren.rows.length}.`,
              {
                openStageIds: openStages.rows.map((r) => Number(r.stage_id)),
                openIssueIds: openIssues.rows.map((r) => Number(r.issue_id)),
                openSubprojectIds: openChildren.rows.map((r) => Number(r.project_id)),
              }
            );
          }
        }

        const closingDate =
          input.closingDate !== undefined
            ? input.closingDate
            : input.status === 'FINISHED'
              ? new Date().toISOString().slice(0, 10)
              : cur.closing_date
                ? isoDate(cur.closing_date)
                : null;

        await client.query(
          `UPDATE prj_projects SET
             name = $3,
             financial_project_code = COALESCE($4, financial_project_code),
             status = $5,
             risk_level = $6,
             start_date = $7::DATE,
             due_date = $8::DATE,
             closing_date = $9::DATE,
             completion_pct = $10,
             completion_calc_mode = $11,
             planned_revenue_lc = $12,
             planned_cost_lc = $13,
             actual_gl_expense_lc = $14::erp_amount,
             actual_total_cost_lc = actual_item_cost_lc + actual_labor_cost_lc + actual_prod_cost_lc + $14::erp_amount,
             target_fixed_asset_id = COALESCE($15, target_fixed_asset_id),
             remarks = COALESCE($16, remarks),
             updated_at = NOW(),
             updated_by = $17,
             version = version + 1
           WHERE company_id = $1 AND project_id = $2`,
          [
            ctx.companyId,
            projectId,
            input.name || cur.name,
            finCode,
            input.status ?? cur.status,
            input.riskLevel ?? cur.risk_level,
            input.startDate || isoDate(cur.start_date),
            input.dueDate || isoDate(cur.due_date),
            closingDate,
            input.completionPct !== undefined ? String(input.completionPct) : String(cur.completion_pct),
            input.completionCalcMode ?? cur.completion_calc_mode,
            input.plannedRevenueLc !== undefined
              ? ErpDecimal.from(String(input.plannedRevenueLc), dec).toFixed(dec)
              : String(cur.planned_revenue_lc),
            input.plannedCostLc !== undefined
              ? ErpDecimal.from(String(input.plannedCostLc), dec).toFixed(dec)
              : String(cur.planned_cost_lc),
            input.actualGlExpenseLc !== undefined
              ? ErpDecimal.from(String(input.actualGlExpenseLc), dec).toFixed(dec)
              : String(cur.actual_gl_expense_lc),
            input.targetFixedAssetId ?? null,
            input.remarks ?? null,
            ctx.userId,
          ]
        );
      } else {
        const seriesId = input.seriesId ?? 75;
        const numRes = await client.query(
          `SELECT COALESCE(MAX(project_num), 0)::bigint + 1 AS next_num
           FROM prj_projects WHERE company_id = $1 AND series_id = $2`,
          [ctx.companyId, seriesId]
        );
        const projectNum = Number(numRes.rows[0].next_num);

        const actualGlExp = ErpDecimal.from(String(input.actualGlExpenseLc ?? '0'), dec);
        const ins = await client.query(
          `INSERT INTO prj_projects (
             company_id, series_id, project_num, project_type, billing_model, name,
             financial_project_code, is_subproject, root_project_id, parent_project_id,
             parent_stage_id, wbs_code, wbs_depth, bp_id, bp_code, bp_name,
             owner_employee_id, branch_id, target_fixed_asset_id, cip_clearing_acct_code,
             status, risk_level, start_date, due_date, completion_pct, completion_calc_mode,
             auto_link_by_fin_project, currency_code, dim1_code, dim2_code, dim3_code, dim4_code, dim5_code,
             planned_revenue_lc, planned_cost_lc, default_expense_markup_pct,
             actual_gl_expense_lc, actual_total_cost_lc, remarks, created_by, updated_by
           ) VALUES (
             $1, $2, $3, $4, $5, $6,
             $7, $8, $9, $10,
             $11, $12, $13, $14, $15, $16,
             $17, $18, $19, $20,
             $21, $22, $23::DATE, $24::DATE, $25, $26,
             $27, $28, $29, $30, $31, $32, $33,
             $34, $35, $36,
             $37, $37, $38, $39, $39
           ) RETURNING project_id`,
          [
            ctx.companyId,
            seriesId,
            projectNum,
            projectType,
            input.billingModel ?? 'TIME_AND_MATERIALS',
            input.name,
            finCode,
            isSubproject,
            rootProjectId,
            input.parentProjectId ?? null,
            input.parentStageId ?? null,
            wbsCode,
            wbsDepth,
            bpId,
            bpCode,
            bpName,
            input.ownerEmployeeId ?? 1,
            input.branchId ?? ctx.branchId ?? null,
            input.targetFixedAssetId ?? null,
            input.cipClearingAcctCode ?? '1.2.01.009',
            nextStatus,
            input.riskLevel ?? 'LOW',
            input.startDate,
            input.dueDate,
            String(input.completionPct ?? '0'),
            input.completionCalcMode ?? 'WEIGHTED_BY_COST',
            autoLink,
            input.currencyCode ?? localCur,
            input.dim1Code ?? null,
            input.dim2Code ?? null,
            input.dim3Code ?? null,
            input.dim4Code ?? null,
            input.dim5Code ?? null,
            ErpDecimal.from(String(input.plannedRevenueLc ?? '0'), dec).toFixed(dec),
            ErpDecimal.from(String(input.plannedCostLc ?? '0'), dec).toFixed(dec),
            String(input.defaultExpenseMarkupPct ?? '0'),
            actualGlExp.toFixed(dec),
            input.remarks ?? null,
            ctx.userId,
          ]
        );
        projectId = Number(ins.rows[0].project_id);

        if (!isSubproject) {
          await client.query(
            `UPDATE prj_projects SET root_project_id = $2 WHERE company_id = $1 AND project_id = $2`,
            [ctx.companyId, projectId]
          );
          rootProjectId = projectId;
        }
      }

      if (input.stages && input.stages.length > 0) {
        const tempToRealStageId = new Map<string, number>();
        for (let i = 0; i < input.stages.length; i++) {
          const st = input.stages[i];
          const savedStage = await this.upsertStageInTx(client, ctx.companyId, projectId!, {
            ...st,
            stageOrder: st.stageOrder ?? i + 1,
          });
          if (st.tempRef) {
            tempToRealStageId.set(st.tempRef, Number(savedStage.stage_id));
          }
        }
        for (const st of input.stages) {
          if (!st.predecessors?.length || !st.tempRef) continue;
          const sid = tempToRealStageId.get(st.tempRef);
          if (!sid) continue;
          for (const pr of st.predecessors) {
            const predId =
              pr.predecessorStageId ??
              (pr.predecessorTempRef ? tempToRealStageId.get(pr.predecessorTempRef) : undefined);
            if (predId) {
              await this.addStageDependencyInTx(client, ctx.companyId, projectId!, {
                stageId: sid,
                predecessorStageId: predId,
                dependencyType: pr.dependencyType ?? 'FS',
                lagDays: pr.lagDays ?? 0,
              });
            }
          }
        }
      }

      await this.recalculateProjectRollupInTx(client, ctx.companyId, projectId!);
      return this.getProjectByIdInTx(client, ctx.companyId, projectId!);
    });
  }

  private async upsertStageInTx(
    client: PoolClient,
    companyId: number,
    projectId: number,
    input: UpsertProjectStageInput
  ) {
    let stageCatId = input.stageCatId ?? null;
    if (!stageCatId) {
      const cRes = await client.query(
        `SELECT stage_cat_id FROM prj_stage_catalog
         WHERE company_id = $1 AND ($2::varchar IS NULL OR code = $2::varchar)
         ORDER BY stage_cat_id LIMIT 1`,
        [companyId, input.stageCatCode ?? null]
      );
      if (!cRes.rows.length) {
        throw new Mod15ApiError(404, 'PRJ_STAGE_CAT_NOT_FOUND', 'Catálogo de etapas vacío.');
      }
      stageCatId = Number(cRes.rows[0].stage_cat_id);
    }

    let taskCatId = input.taskCatId ?? null;
    if (!taskCatId && input.taskCatCode) {
      const tRes = await client.query(
        `SELECT task_cat_id FROM prj_task_catalog WHERE company_id = $1 AND code = $2 LIMIT 1`,
        [companyId, input.taskCatCode]
      );
      if (tRes.rows.length) taskCatId = Number(tRes.rows[0].task_cat_id);
    }

    if (input.stageId) {
      const curRes = await client.query(
        `SELECT * FROM prj_stages WHERE company_id = $1 AND project_id = $2 AND stage_id = $3 FOR UPDATE`,
        [companyId, projectId, input.stageId]
      );
      if (!curRes.rows.length) {
        throw new Mod15ApiError(404, 'PRJ_STAGE_NOT_FOUND', `Etapa #${input.stageId} no encontrada.`);
      }
      const cur = curRes.rows[0];
      const nextFinished = input.isFinished !== undefined ? input.isFinished : Boolean(cur.is_finished);

      if (nextFinished && !input.overrideDependency) {
        const unfinishedPreds = await client.query(
          `SELECT p.stage_id, p.description
           FROM prj_stage_dependencies d
           JOIN prj_stages p ON p.stage_id = d.predecessor_stage_id
           WHERE d.company_id = $1 AND d.stage_id = $2 AND d.dependency_type = 'FS'
             AND p.is_finished = FALSE`,
          [companyId, input.stageId]
        );
        if (unfinishedPreds.rows.length > 0) {
          throw new Mod15ApiError(
            422,
            'PRJ_PREDECESSOR_STAGE_NOT_FINISHED',
            `La etapa predecesora #${unfinishedPreds.rows[0].stage_id} ('${unfinishedPreds.rows[0].description}') aún no está finalizada.`
          );
        }
      }

      const nextPct =
        input.completionPct !== undefined
          ? String(input.completionPct)
          : nextFinished
            ? '100'
            : String(cur.completion_pct);

      const upd = await client.query(
        `UPDATE prj_stages SET
           stage_order = $4, stage_cat_id = $5, task_cat_id = $6, description = $7,
           owner_employee_id = $8, start_date = $9::DATE, close_date = $10::DATE,
           planned_hours = $11, planned_cost_lc = $12, planned_revenue_lc = $13,
           completion_pct = $14, is_finished = $15, is_chargeable = $16,
           is_milestone = $17, milestone_service_item_code = COALESCE($18, milestone_service_item_code),
           actual_close_date = CASE WHEN $15 = TRUE AND actual_close_date IS NULL THEN CURRENT_DATE ELSE actual_close_date END,
           version = version + 1
         WHERE company_id = $1 AND project_id = $2 AND stage_id = $3
         RETURNING *`,
        [
          companyId,
          projectId,
          input.stageId,
          input.stageOrder ?? Number(cur.stage_order),
          stageCatId,
          taskCatId,
          input.description || cur.description,
          input.ownerEmployeeId !== undefined ? input.ownerEmployeeId : cur.owner_employee_id,
          input.startDate || isoDate(cur.start_date),
          input.closeDate || isoDate(cur.close_date),
          input.plannedHours !== undefined ? String(input.plannedHours) : String(cur.planned_hours),
          input.plannedCostLc !== undefined ? String(input.plannedCostLc) : String(cur.planned_cost_lc),
          input.plannedRevenueLc !== undefined ? String(input.plannedRevenueLc) : String(cur.planned_revenue_lc),
          nextPct,
          nextFinished,
          input.isChargeable !== undefined ? input.isChargeable : Boolean(cur.is_chargeable),
          input.isMilestone !== undefined ? input.isMilestone : Boolean(cur.is_milestone),
          input.milestoneServiceItemCode ?? null,
        ]
      );
      return normalizePrjRowDates(upd.rows[0]);
    }

    const ordRes = await client.query(
      `SELECT COALESCE(MAX(stage_order), 0)::int + 1 AS next_ord
       FROM prj_stages WHERE company_id = $1 AND project_id = $2`,
      [companyId, projectId]
    );
    const stageOrder = input.stageOrder ?? Number(ordRes.rows[0].next_ord);
    const nextFinished = input.isFinished ?? false;
    const nextPct = input.completionPct !== undefined ? String(input.completionPct) : nextFinished ? '100' : '0';

    const ins = await client.query(
      `INSERT INTO prj_stages (
         company_id, project_id, stage_order, stage_cat_id, task_cat_id, description,
         owner_employee_id, start_date, close_date, planned_hours, planned_cost_lc,
         planned_revenue_lc, completion_pct, is_finished, is_chargeable, is_milestone,
         milestone_service_item_code
       ) VALUES (
         $1, $2, $3, $4, $5, $6,
         $7, $8::DATE, $9::DATE, $10, $11,
         $12, $13, $14, $15, $16,
         $17
       ) RETURNING *`,
      [
        companyId,
        projectId,
        stageOrder,
        stageCatId,
        taskCatId,
        input.description,
        input.ownerEmployeeId ?? null,
        input.startDate,
        input.closeDate,
        String(input.plannedHours ?? '0'),
        String(input.plannedCostLc ?? '0'),
        String(input.plannedRevenueLc ?? '0'),
        nextPct,
        nextFinished,
        input.isChargeable ?? true,
        input.isMilestone ?? false,
        input.milestoneServiceItemCode ?? null,
      ]
    );
    return normalizePrjRowDates(ins.rows[0]);
  }

  private async addStageDependencyInTx(
    client: PoolClient,
    companyId: number,
    projectId: number,
    dep: {
      stageId: number;
      predecessorStageId: number;
      dependencyType?: StageDependencyType;
      lagDays?: number;
    }
  ) {
    const stId = Number(dep.stageId);
    const predStId = Number(dep.predecessorStageId);
    if (stId === predStId) {
      throw new Mod15ApiError(422, 'PRJ_CIRCULAR_STAGE_DEPENDENCY', 'Una etapa no puede depender de sí misma.');
    }

    const stagesRes = await client.query(
      `SELECT stage_id FROM prj_stages WHERE company_id = $1 AND project_id = $2`,
      [companyId, projectId]
    );
    const stageIds = stagesRes.rows.map((r) => Number(r.stage_id));
    if (!stageIds.includes(stId) || !stageIds.includes(predStId)) {
      throw new Mod15ApiError(404, 'PRJ_STAGE_NOT_FOUND', 'Etapa origen o predecesora no pertenece al proyecto.');
    }

    const edgesRes = await client.query(
      `SELECT stage_id, predecessor_stage_id, dependency_type, lag_days
       FROM prj_stage_dependencies WHERE company_id = $1 AND project_id = $2`,
      [companyId, projectId]
    );
    const allEdges: CpmDependencyEdge[] = edgesRes.rows.map((r) => ({
      stageId: Number(r.stage_id),
      predecessorStageId: Number(r.predecessor_stage_id),
      dependencyType: String(r.dependency_type) as StageDependencyType,
      lagDays: Number(r.lag_days),
    }));
    allEdges.push({
      stageId: stId,
      predecessorStageId: predStId,
      dependencyType: dep.dependencyType ?? 'FS',
      lagDays: dep.lagDays ?? 0,
    });

    detectStageDependencyCycle(stageIds, allEdges);

    const ins = await client.query(
      `INSERT INTO prj_stage_dependencies (
         company_id, project_id, stage_id, predecessor_stage_id, dependency_type, lag_days
       ) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (stage_id, predecessor_stage_id) DO UPDATE
         SET dependency_type = EXCLUDED.dependency_type, lag_days = EXCLUDED.lag_days
       RETURNING *`,
      [
        companyId,
        projectId,
        stId,
        predStId,
        dep.dependencyType ?? 'FS',
        dep.lagDays ?? 0,
      ]
    );
    return ins.rows[0];
  }

  async upsertStage(ctx: Mod02Context, projectId: number, input: UpsertProjectStageInput) {
    await this.ensureCompanyProjectsBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const stage = await this.upsertStageInTx(client, ctx.companyId, projectId, input);
      await this.recalculateProjectRollupInTx(client, ctx.companyId, projectId);
      return stage;
    });
  }

  async addStageDependency(
    ctx: Mod02Context,
    projectId: number,
    dep: {
      stageId: number;
      predecessorStageId: number;
      dependencyType?: StageDependencyType;
      lagDays?: number;
    }
  ) {
    await this.ensureCompanyProjectsBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      return this.addStageDependencyInTx(client, ctx.companyId, projectId, dep);
    });
  }

  async listStages(ctx: Mod02Context, projectId: number) {
    await this.ensureCompanyProjectsBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT s.*, sc.code AS stage_cat_code, sc.name AS stage_cat_name
         FROM prj_stages s
         JOIN prj_stage_catalog sc ON sc.stage_cat_id = s.stage_cat_id
         WHERE s.company_id = $1 AND s.project_id = $2
         ORDER BY s.stage_order, s.stage_id`,
        [ctx.companyId, projectId]
      );
      return r.rows.map(normalizePrjRowDates);
    });
  }

  async upsertOpenIssue(
    ctx: Mod02Context,
    projectId: number,
    stageId: number,
    input: {
      issueId?: number;
      areaId?: number;
      areaCode?: string;
      priority?: IssuePriority;
      remarks: string;
      solution?: string | null;
      responsibleEmpId?: number | null;
      effortHours?: string | number;
      isClosed?: boolean;
      linkedServiceCallId?: number | null;
    }
  ) {
    await this.ensureCompanyProjectsBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      let areaId = input.areaId ?? null;
      if (!areaId) {
        const aRes = await client.query(
          `SELECT area_id FROM prj_issue_areas
           WHERE company_id = $1 AND ($2::varchar IS NULL OR code = $2::varchar)
           ORDER BY area_id LIMIT 1`,
          [ctx.companyId, input.areaCode ?? null]
        );
        areaId = Number(aRes.rows[0].area_id);
      }

      if (input.issueId) {
        const cur = await client.query(
          `SELECT * FROM prj_open_issues WHERE company_id = $1 AND project_id = $2 AND issue_id = $3 FOR UPDATE`,
          [ctx.companyId, projectId, input.issueId]
        );
        if (!cur.rows.length) {
          throw new Mod15ApiError(404, 'PRJ_ISSUE_NOT_FOUND', `Asunto #${input.issueId} no encontrado.`);
        }
        const c = cur.rows[0];
        const closed = input.isClosed !== undefined ? input.isClosed : Boolean(c.is_closed);
        const upd = await client.query(
          `UPDATE prj_open_issues SET
             area_id = $4, priority = $5, remarks = $6, solution = COALESCE($7, solution),
             responsible_emp_id = COALESCE($8, responsible_emp_id), effort_hours = $9,
             is_closed = $10,
             closed_date = CASE WHEN $10 = TRUE THEN COALESCE(closed_date, CURRENT_DATE) ELSE NULL END,
             linked_service_call_id = COALESCE($11, linked_service_call_id)
           WHERE company_id = $1 AND project_id = $2 AND issue_id = $3
           RETURNING *`,
          [
            ctx.companyId,
            projectId,
            input.issueId,
            areaId,
            input.priority ?? c.priority,
            input.remarks || c.remarks,
            input.solution ?? null,
            input.responsibleEmpId ?? null,
            input.effortHours !== undefined ? String(input.effortHours) : String(c.effort_hours),
            closed,
            input.linkedServiceCallId ?? null,
          ]
        );
        return normalizePrjRowDates(upd.rows[0]);
      }

      const ins = await client.query(
        `INSERT INTO prj_open_issues (
           company_id, project_id, stage_id, area_id, priority, remarks, solution,
           responsible_emp_id, entered_by_user_id, effort_hours, is_closed, closed_date,
           linked_service_call_id
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11,
           CASE WHEN $11 = TRUE THEN CURRENT_DATE ELSE NULL END, $12
         ) RETURNING *`,
        [
          ctx.companyId,
          projectId,
          stageId,
          areaId,
          input.priority ?? 'MEDIUM',
          input.remarks,
          input.solution ?? null,
          input.responsibleEmpId ?? null,
          ctx.userId,
          String(input.effortHours ?? '0'),
          input.isClosed ?? false,
          input.linkedServiceCallId ?? null,
        ]
      );
      return normalizePrjRowDates(ins.rows[0]);
    });
  }

  async listOpenIssues(ctx: Mod02Context, projectId: number, stageId?: number) {
    await this.ensureCompanyProjectsBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const params: unknown[] = [ctx.companyId, projectId];
      let where = 'i.company_id = $1 AND i.project_id = $2';
      if (stageId) {
        params.push(stageId);
        where += ` AND i.stage_id = $${params.length}`;
      }
      const r = await client.query(
        `SELECT i.*, a.code AS area_code, a.name AS area_name, s.description AS stage_description
         FROM prj_open_issues i
         JOIN prj_issue_areas a ON a.area_id = i.area_id
         JOIN prj_stages s ON s.stage_id = i.stage_id
         WHERE ${where}
         ORDER BY i.is_closed ASC, i.issue_id DESC`,
        params
      );
      return r.rows.map(normalizePrjRowDates);
    });
  }

  async linkOrRecordProjectDocument(
    ctx: Mod02Context,
    projectId: number,
    input: LinkProjectDocumentInput
  ) {
    await this.ensureCompanyProjectsBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const pRes = await client.query(
        `SELECT project_id, default_expense_markup_pct FROM prj_projects
         WHERE company_id = $1 AND project_id = $2 FOR UPDATE`,
        [ctx.companyId, projectId]
      );
      if (!pRes.rows.length) {
        throw new Mod15ApiError(404, 'PRJ_NOT_FOUND', `Proyecto #${projectId} no encontrado.`);
      }

      const amt = ErpDecimal.from(String(input.amountLc), 2);
      const markup =
        input.markupPct !== undefined && input.markupPct !== null
          ? String(input.markupPct)
          : String(pRes.rows[0].default_expense_markup_pct ?? '0');

      const ins = await client.query(
        `INSERT INTO prj_linked_documents (
           company_id, project_id, stage_id, doc_category, doc_obj_type, doc_entry,
           doc_line_num, doc_num, posting_date, financial_direction, amount_lc,
           effective_amount_lc, base_doc_obj_type, base_doc_entry, is_auto_linked,
           is_chargeable, markup_pct, linked_by
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, $8, $9::DATE, $10, $11,
           $11, $12, $13, $14,
           $15, $16, $17
         )
         ON CONFLICT (company_id, project_id, doc_obj_type, doc_entry, COALESCE(doc_line_num, -1))
         DO UPDATE SET
           stage_id = EXCLUDED.stage_id,
           financial_direction = EXCLUDED.financial_direction,
           amount_lc = EXCLUDED.amount_lc,
           base_doc_obj_type = EXCLUDED.base_doc_obj_type,
           base_doc_entry = EXCLUDED.base_doc_entry,
           is_chargeable = EXCLUDED.is_chargeable,
           markup_pct = EXCLUDED.markup_pct
         RETURNING *`,
        [
          ctx.companyId,
          projectId,
          input.stageId ?? null,
          input.docCategory,
          input.docObjType,
          input.docEntry,
          input.docLineNum ?? null,
          input.docNum ?? input.docEntry,
          input.postingDate,
          input.financialDirection,
          amt.toFixed(2),
          input.baseDocObjType ?? null,
          input.baseDocEntry ?? null,
          input.isAutoLinked ?? false,
          input.isChargeable ?? true,
          markup,
          ctx.userId,
        ]
      );

      await this.recalculateProjectRollupInTx(client, ctx.companyId, projectId);
      return normalizePrjRowDates(ins.rows[0]);
    });
  }

  /**
   * Auto-vincula por project_code un documento externo (PO=22, GRPO=20, FactProv=18, etc.)
   */
  async autoLinkDocumentByFinancialProject(
    ctx: Mod02Context,
    financialProjectCode: string,
    input: LinkProjectDocumentInput
  ) {
    await this.ensureCompanyProjectsBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const pRes = await client.query(
        `SELECT project_id FROM prj_projects
         WHERE company_id = $1 AND financial_project_code = $2
           AND auto_link_by_fin_project = TRUE AND status IN ('STARTED', 'PAUSED')
         ORDER BY is_subproject ASC, project_id ASC LIMIT 1`,
        [ctx.companyId, financialProjectCode]
      );
      if (!pRes.rows.length) {
        return { linked: false, reason: 'NO_ACTIVE_PROJECT_FOR_CODE' };
      }
      const projectId = Number(pRes.rows[0].project_id);
      const amt = ErpDecimal.from(String(input.amountLc), 2);
      await client.query(
        `INSERT INTO prj_linked_documents (
           company_id, project_id, stage_id, doc_category, doc_obj_type, doc_entry,
           doc_line_num, doc_num, posting_date, financial_direction, amount_lc,
           effective_amount_lc, base_doc_obj_type, base_doc_entry, is_auto_linked,
           is_chargeable, markup_pct, linked_by
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, $8, $9::DATE, $10, $11,
           $11, $12, $13, TRUE,
           $14, $15, $16
         )
         ON CONFLICT (company_id, project_id, doc_obj_type, doc_entry, COALESCE(doc_line_num, -1))
         DO UPDATE SET
           amount_lc = EXCLUDED.amount_lc,
           base_doc_obj_type = EXCLUDED.base_doc_obj_type,
           base_doc_entry = EXCLUDED.base_doc_entry`,
        [
          ctx.companyId,
          projectId,
          input.stageId ?? null,
          input.docCategory,
          input.docObjType,
          input.docEntry,
          input.docLineNum ?? null,
          input.docNum ?? input.docEntry,
          input.postingDate,
          input.financialDirection,
          amt.toFixed(2),
          input.baseDocObjType ?? null,
          input.baseDocEntry ?? null,
          input.isChargeable ?? true,
          String(input.markupPct ?? '0'),
          ctx.userId,
        ]
      );
      await this.recalculateProjectRollupInTx(client, ctx.companyId, projectId);
      return { linked: true, projectId };
    });
  }

  private async syncApprovedTimesheetsIntoProjectsInTx(
    client: PoolClient,
    companyId: number,
    finProjectCode: string | null,
    targetProjectId: number
  ): Promise<void> {
    if (!finProjectCode) return;
    const hrTbl = await client.query(`SELECT to_regclass('public.hr_timesheet_lines') AS tbl`);
    if (!hrTbl.rows[0]?.tbl) return;

    const tsLines = await client.query(
      `SELECT l.ts_entry, l.line_num, l.work_date, l.effective_minutes,
              l.line_labor_cost_lc, h.doc_num, l.is_billed_to_customer, l.billed_invoice_entry
       FROM hr_timesheet_lines l
       JOIN hr_timesheets h ON h.ts_entry = l.ts_entry
       WHERE l.company_id = $1 AND h.status IN ('APPROVED', 'POSTED')
         AND l.project_code = $2`,
      [companyId, finProjectCode]
    );

    for (const r of tsLines.rows) {
      await client.query(
        `INSERT INTO prj_linked_documents (
           company_id, project_id, doc_category, doc_obj_type, doc_entry, doc_line_num,
           doc_num, posting_date, financial_direction, amount_lc, effective_amount_lc,
           is_auto_linked, is_chargeable, is_billed_to_customer, billed_target_doc_entry, linked_by
         ) VALUES (
           $1, $2, 'TIMESHEET', 205, $3, $4,
           $5, $6::DATE, 'COST', $7, $7,
           TRUE, TRUE, $8, $9, 0
         )
         ON CONFLICT (company_id, project_id, doc_obj_type, doc_entry, COALESCE(doc_line_num, -1))
         DO UPDATE SET
           amount_lc = EXCLUDED.amount_lc,
           effective_amount_lc = EXCLUDED.effective_amount_lc,
           is_billed_to_customer = EXCLUDED.is_billed_to_customer,
           billed_target_doc_entry = EXCLUDED.billed_target_doc_entry`,
        [
          companyId,
          targetProjectId,
          Number(r.ts_entry),
          Number(r.line_num),
          Number(r.doc_num),
          isoDate(r.work_date),
          String(r.line_labor_cost_lc),
          Boolean(r.is_billed_to_customer),
          r.billed_invoice_entry !== null ? Number(r.billed_invoice_entry) : null,
        ]
      );
    }
  }

  private async syncOperationalDocsIntoProjectsInTx(
    client: PoolClient,
    companyId: number,
    finProjectCode: string | null,
    targetProjectId: number
  ): Promise<void> {
    if (!finProjectCode) return;

    // 1. Facturas de Compras (Mod 06 - ObjType 18) -> Costo neto sin IVA
    const purTbl = await client.query(`SELECT to_regclass('public.pur_invoices') AS tbl`);
    if (purTbl.rows[0]?.tbl) {
      const pRows = await client.query(
        `SELECT doc_entry, doc_num, posting_date, subtotal_lc, base_obj_type, base_doc_entry
         FROM pur_invoices
         WHERE company_id = $1 AND doc_status <> 'CANCELLED' AND project_code = $2`,
        [companyId, finProjectCode]
      );
      for (const r of pRows.rows) {
        await client.query(
          `INSERT INTO prj_linked_documents (
             company_id, project_id, doc_category, doc_obj_type, doc_entry, doc_line_num,
             doc_num, posting_date, financial_direction, amount_lc, effective_amount_lc,
             base_doc_obj_type, base_doc_entry, is_auto_linked, is_chargeable, linked_by
           ) VALUES (
             $1, $2, 'PURCHASING_DOC', 18, $3, NULL,
             $4, $5::DATE, 'COST', $6, $6,
             $7, $8, TRUE, TRUE, 0
           )
           ON CONFLICT (company_id, project_id, doc_obj_type, doc_entry, COALESCE(doc_line_num, -1))
           DO UPDATE SET
             amount_lc = EXCLUDED.amount_lc,
             effective_amount_lc = EXCLUDED.effective_amount_lc`,
          [
            companyId,
            targetProjectId,
            Number(r.doc_entry),
            Number(r.doc_num),
            isoDate(r.posting_date),
            String(r.subtotal_lc),
            r.base_obj_type !== null ? Number(r.base_obj_type) : null,
            r.base_doc_entry !== null ? Number(r.base_doc_entry) : null,
          ]
        );
      }
    }

    // 2. Salidas directas de Inventario (Mod 09 - ObjType 60, excluyendo backflush de OF para evitar doble conteo)
    const invTbl = await client.query(`SELECT to_regclass('public.inv_stock_adjustments') AS tbl`);
    if (invTbl.rows[0]?.tbl) {
      const iRows = await client.query(
        `SELECT doc_entry, doc_num, posting_date, total_value_lc
         FROM inv_stock_adjustments
         WHERE company_id = $1 AND obj_type = 60
           AND source_prod_order_id IS NULL
           AND (project_code = $2 OR COALESCE(remarks, '') ILIKE '%' || $2 || '%')`,
        [companyId, finProjectCode]
      );
      for (const r of iRows.rows) {
        await client.query(
          `INSERT INTO prj_linked_documents (
             company_id, project_id, doc_category, doc_obj_type, doc_entry, doc_line_num,
             doc_num, posting_date, financial_direction, amount_lc, effective_amount_lc,
             is_auto_linked, is_chargeable, linked_by
           ) VALUES (
             $1, $2, 'INVENTORY_DOC', 60, $3, NULL,
             $4, $5::DATE, 'COST', $6, $6,
             TRUE, TRUE, 0
           )
           ON CONFLICT (company_id, project_id, doc_obj_type, doc_entry, COALESCE(doc_line_num, -1))
           DO UPDATE SET
             amount_lc = EXCLUDED.amount_lc,
             effective_amount_lc = EXCLUDED.effective_amount_lc`,
          [
            companyId,
            targetProjectId,
            Number(r.doc_entry),
            Number(r.doc_num),
            isoDate(r.posting_date),
            String(r.total_value_lc),
          ]
        );
      }
    }

    // 3. Órdenes de Producción (Mod 11 - ObjType 202)
    const prdTbl = await client.query(`SELECT to_regclass('public.prod_orders') AS tbl`);
    if (prdTbl.rows[0]?.tbl) {
      const oRows = await client.query(
        `SELECT doc_entry, doc_num, posting_date,
                (actual_item_comp_cost_lc + actual_resource_cost_lc + actual_additional_cost_lc)::NUMERIC(19,2) AS prod_cost_lc
         FROM prod_orders
         WHERE company_id = $1 AND status <> 'CANCELLED' AND project_code = $2`,
        [companyId, finProjectCode]
      );
      for (const r of oRows.rows) {
        await client.query(
          `INSERT INTO prj_linked_documents (
             company_id, project_id, doc_category, doc_obj_type, doc_entry, doc_line_num,
             doc_num, posting_date, financial_direction, amount_lc, effective_amount_lc,
             is_auto_linked, is_chargeable, linked_by
           ) VALUES (
             $1, $2, 'PRODUCTION_ORDER', 202, $3, NULL,
             $4, $5::DATE, 'COST', $6, $6,
             TRUE, TRUE, 0
           )
           ON CONFLICT (company_id, project_id, doc_obj_type, doc_entry, COALESCE(doc_line_num, -1))
           DO UPDATE SET
             amount_lc = EXCLUDED.amount_lc,
             effective_amount_lc = EXCLUDED.effective_amount_lc`,
          [
            companyId,
            targetProjectId,
            Number(r.doc_entry),
            Number(r.doc_num),
            isoDate(r.posting_date),
            String(r.prod_cost_lc),
          ]
        );
      }
    }

    // 4. Facturas de Ventas (Mod 05 - ObjType 13) etiquetadas al proyecto
    const slsTbl = await client.query(`SELECT to_regclass('public.sls_invoices') AS tbl`);
    if (slsTbl.rows[0]?.tbl) {
      const sRows = await client.query(
        `SELECT doc_entry, doc_num, posting_date,
                ROUND(subtotal_doc * exchange_rate, 2) AS net_rev_lc
         FROM sls_invoices
         WHERE company_id = $1 AND doc_status <> 'CANCELLED'
           AND (
             project_code = $2
             OR COALESCE(udf_values->>'projectCode', '') = $2
             OR COALESCE(remarks, '') ILIKE '%' || $2 || '%'
           )`,
        [companyId, finProjectCode]
      );
      for (const r of sRows.rows) {
        await client.query(
          `INSERT INTO prj_linked_documents (
             company_id, project_id, doc_category, doc_obj_type, doc_entry, doc_line_num,
             doc_num, posting_date, financial_direction, amount_lc, effective_amount_lc,
             is_auto_linked, is_chargeable, linked_by
           ) VALUES (
             $1, $2, 'SALES_DOC', 13, $3, NULL,
             $4, $5::DATE, 'REVENUE', $6, $6,
             TRUE, FALSE, 0
           )
           ON CONFLICT (company_id, project_id, doc_obj_type, doc_entry, COALESCE(doc_line_num, -1))
           DO UPDATE SET
             amount_lc = EXCLUDED.amount_lc,
             effective_amount_lc = EXCLUDED.effective_amount_lc`,
          [
            companyId,
            targetProjectId,
            Number(r.doc_entry),
            Number(r.doc_num),
            isoDate(r.posting_date),
            String(r.net_rev_lc),
          ]
        );
      }
    }
  }

  private async recomputeDocChainEffectiveAmountsInTx(
    client: PoolClient,
    companyId: number,
    projectId: number
  ): Promise<void> {
    const docsRes = await client.query(
      `SELECT link_id, doc_obj_type, doc_entry, financial_direction, amount_lc,
              base_doc_obj_type, base_doc_entry
       FROM prj_linked_documents
       WHERE company_id = $1 AND project_id = $2`,
      [companyId, projectId]
    );

    const consumedByBaseKey = new Map<string, ErpDecimal>();
    for (const d of docsRes.rows) {
      if (d.base_doc_obj_type !== null && d.base_doc_entry !== null) {
        const key = `${Number(d.base_doc_obj_type)}:${Number(d.base_doc_entry)}`;
        const prev = consumedByBaseKey.get(key) ?? ErpDecimal.zero(2);
        const amt = ErpDecimal.from(String(d.amount_lc), 2);
        consumedByBaseKey.set(key, prev.add(amt));
      }
    }

    for (const d of docsRes.rows) {
      const key = `${Number(d.doc_obj_type)}:${Number(d.doc_entry)}`;
      const baseAmt = ErpDecimal.from(String(d.amount_lc), 2);
      const consumed = consumedByBaseKey.get(key);
      let effective = baseAmt;
      if (consumed && baseAmt.gt(0)) {
        effective = baseAmt.sub(consumed);
        if (effective.lt(0)) effective = ErpDecimal.zero(2);
      }
      await client.query(
        `UPDATE prj_linked_documents SET effective_amount_lc = $3
         WHERE company_id = $1 AND link_id = $2`,
        [companyId, Number(d.link_id), effective.toFixed(2)]
      );
    }
  }

  async recalculateProjectRollupInTx(
    client: PoolClient,
    companyId: number,
    anyNodeProjectId: number
  ): Promise<void> {
    const targetRes = await client.query(
      `SELECT project_id, root_project_id FROM prj_projects WHERE company_id = $1 AND project_id = $2 LIMIT 1`,
      [companyId, anyNodeProjectId]
    );
    if (!targetRes.rows.length) return;
    const rootId = targetRes.rows[0].root_project_id
      ? Number(targetRes.rows[0].root_project_id)
      : Number(targetRes.rows[0].project_id);

    const treeRes = await client.query(
      `WITH RECURSIVE tree AS (
         SELECT project_id, parent_project_id, wbs_depth
         FROM prj_projects WHERE company_id = $1 AND project_id = $2
         UNION ALL
         SELECT c.project_id, c.parent_project_id, c.wbs_depth
         FROM prj_projects c
         JOIN tree t ON c.parent_project_id = t.project_id
         WHERE c.company_id = $1
       )
       SELECT p.* FROM prj_projects p
       JOIN tree t ON t.project_id = p.project_id
       WHERE p.company_id = $1
       ORDER BY p.wbs_depth DESC, p.project_id ASC`,
      [companyId, rootId]
    );

    const childrenByParent = new Map<number, number[]>();
    for (const row of treeRes.rows) {
      if (row.parent_project_id !== null) {
        const pid = Number(row.parent_project_id);
        const list = childrenByParent.get(pid) ?? [];
        list.push(Number(row.project_id));
        childrenByParent.set(pid, list);
      }
    }

    type NodeSummary = {
      plannedRev: ErpDecimal;
      plannedCost: ErpDecimal;
      actualItem: ErpDecimal;
      actualLabor: ErpDecimal;
      actualProd: ErpDecimal;
      actualGl: ErpDecimal;
      actualTotal: ErpDecimal;
      openCommitted: ErpDecimal;
      invoicedRev: ErpDecimal;
      openSalesRev: ErpDecimal;
      completionPct: ErpDecimal;
    };
    const summaryById = new Map<number, NodeSummary>();

    for (const node of treeRes.rows) {
      const nid = Number(node.project_id);
      const childIds = childrenByParent.get(nid) ?? [];
      const finCode = node.financial_project_code ? String(node.financial_project_code) : null;

      if (childIds.length === 0) {
        await this.syncApprovedTimesheetsIntoProjectsInTx(client, companyId, finCode, nid);
        if (Boolean(node.auto_link_by_fin_project) && finCode) {
          await this.syncOperationalDocsIntoProjectsInTx(client, companyId, finCode, nid);
        }
      }
      await this.recomputeDocChainEffectiveAmountsInTx(client, companyId, nid);

      const docsRes = await client.query(
        `SELECT doc_category, doc_obj_type, financial_direction, effective_amount_lc
         FROM prj_linked_documents
         WHERE company_id = $1 AND project_id = $2`,
        [companyId, nid]
      );

      let docItemCost = ErpDecimal.zero(2);
      let docLaborCost = ErpDecimal.zero(2);
      let docProdCost = ErpDecimal.zero(2);
      let docGlCost = ErpDecimal.zero(2);
      let docCommitted = ErpDecimal.zero(2);
      let docInvoiced = ErpDecimal.zero(2);
      let docOpenRev = ErpDecimal.zero(2);

      for (const d of docsRes.rows) {
        const dir = String(d.financial_direction) as FinancialDirection;
        const cat = String(d.doc_category) as LinkedDocCategory;
        const eff = ErpDecimal.from(String(d.effective_amount_lc ?? '0'), 2);
        if (dir === 'COMMITTED_COST') {
          docCommitted = docCommitted.add(eff);
        } else if (dir === 'COST') {
          if (cat === 'TIMESHEET') docLaborCost = docLaborCost.add(eff);
          else if (cat === 'PRODUCTION_ORDER') docProdCost = docProdCost.add(eff);
          else if (cat === 'JOURNAL_ENTRY') docGlCost = docGlCost.add(eff);
          else docItemCost = docItemCost.add(eff);
        } else if (dir === 'REVENUE') {
          docInvoiced = docInvoiced.add(eff);
        } else if (dir === 'OPEN_REVENUE') {
          docOpenRev = docOpenRev.add(eff);
        }
      }

      const directGlFallback =
        childIds.length === 0 && docsRes.rows.length === 0
          ? ErpDecimal.from(String(node.actual_gl_expense_lc ?? '0'), 2)
          : ErpDecimal.zero(2);

      const stagesRes = await client.query(
        `SELECT planned_cost_lc, planned_revenue_lc, planned_hours, completion_pct
         FROM prj_stages WHERE company_id = $1 AND project_id = $2`,
        [companyId, nid]
      );

      let plannedCost = ErpDecimal.from(String(node.planned_cost_lc ?? '0'), 2);
      let plannedRev = ErpDecimal.from(String(node.planned_revenue_lc ?? '0'), 2);
      let completionPct = ErpDecimal.from(String(node.completion_pct ?? '0'), 6);
      const calcMode = String(node.completion_calc_mode) as CompletionCalcMode;

      let actualItem = docItemCost;
      let actualLabor = docLaborCost;
      let actualProd = docProdCost;
      let actualGl = docGlCost.add(directGlFallback);
      let openCommitted = docCommitted;
      let invoicedRev = docInvoiced;
      let openSalesRev = docOpenRev;

      if (childIds.length > 0) {
        let sumChildPlanCost = ErpDecimal.zero(2);
        let sumChildPlanRev = ErpDecimal.zero(2);
        let weightedPctNum = ErpDecimal.zero(6);

        for (const cid of childIds) {
          const cs = summaryById.get(cid);
          if (!cs) continue;
          sumChildPlanCost = sumChildPlanCost.add(cs.plannedCost);
          sumChildPlanRev = sumChildPlanRev.add(cs.plannedRev);
          actualItem = actualItem.add(cs.actualItem);
          actualLabor = actualLabor.add(cs.actualLabor);
          actualProd = actualProd.add(cs.actualProd);
          actualGl = actualGl.add(cs.actualGl);
          openCommitted = openCommitted.add(cs.openCommitted);
          invoicedRev = invoicedRev.add(cs.invoicedRev);
          openSalesRev = openSalesRev.add(cs.openSalesRev);
          weightedPctNum = weightedPctNum.add(cs.plannedCost.mul(cs.completionPct, 6, 'HALF_UP'));
        }

        if (sumChildPlanCost.gt(0)) {
          plannedCost = sumChildPlanCost;
          if (calcMode !== 'MANUAL') {
            completionPct = weightedPctNum.div(sumChildPlanCost, 6, 'HALF_UP');
          }
        }
        if (sumChildPlanRev.gt(0)) {
          plannedRev = sumChildPlanRev;
        }
      } else if (stagesRes.rows.length > 0 && calcMode !== 'MANUAL') {
        let sumWeight = ErpDecimal.zero(6);
        let sumWeighted = ErpDecimal.zero(6);
        let sumSimple = ErpDecimal.zero(6);
        let sumStageCost = ErpDecimal.zero(2);
        let sumStageRev = ErpDecimal.zero(2);

        for (const st of stagesRes.rows) {
          const stCost = ErpDecimal.from(String(st.planned_cost_lc ?? '0'), 2);
          const stRev = ErpDecimal.from(String(st.planned_revenue_lc ?? '0'), 2);
          const stHrs = ErpDecimal.from(String(st.planned_hours ?? '0'), 6);
          const stPct = ErpDecimal.from(String(st.completion_pct ?? '0'), 6);
          sumStageCost = sumStageCost.add(stCost);
          sumStageRev = sumStageRev.add(stRev);
          sumSimple = sumSimple.add(stPct);

          const w = calcMode === 'WEIGHTED_BY_HOURS' ? stHrs : stCost;
          sumWeight = sumWeight.add(w);
          sumWeighted = sumWeighted.add(w.mul(stPct, 6, 'HALF_UP'));
        }

        if (sumStageCost.gt(0)) plannedCost = sumStageCost;
        if (sumStageRev.gt(0)) plannedRev = sumStageRev;
        if (sumWeight.gt(0)) {
          completionPct = sumWeighted.div(sumWeight, 6, 'HALF_UP');
        } else {
          completionPct = sumSimple.div(stagesRes.rows.length, 6, 'HALF_UP');
        }
      }

      const actualTotal = actualItem.add(actualLabor).add(actualProd).add(actualGl);

      await client.query(
        `UPDATE prj_projects SET
           planned_cost_lc = $3,
           planned_revenue_lc = $4,
           actual_item_cost_lc = $5,
           actual_labor_cost_lc = $6,
           actual_prod_cost_lc = $7,
           actual_gl_expense_lc = $8,
           actual_total_cost_lc = $9,
           open_committed_cost_lc = $10,
           invoiced_revenue_lc = $11,
           open_sales_revenue_lc = $12,
           completion_pct = LEAST(100::NUMERIC, GREATEST(0::NUMERIC, $13::NUMERIC))
         WHERE company_id = $1 AND project_id = $2`,
        [
          companyId,
          nid,
          plannedCost.toFixed(2),
          plannedRev.toFixed(2),
          actualItem.toFixed(2),
          actualLabor.toFixed(2),
          actualProd.toFixed(2),
          actualGl.toFixed(2),
          actualTotal.toFixed(2),
          openCommitted.toFixed(2),
          invoicedRev.toFixed(2),
          openSalesRev.toFixed(2),
          completionPct.toFixed(6),
        ]
      );

      summaryById.set(nid, {
        plannedRev,
        plannedCost,
        actualItem,
        actualLabor,
        actualProd,
        actualGl,
        actualTotal,
        openCommitted,
        invoicedRev,
        openSalesRev,
        completionPct,
      });
    }
  }

  private async getProjectByIdInTx(client: PoolClient, companyId: number, projectId: number) {
    const pRes = await client.query(
      `SELECT * FROM prj_projects WHERE company_id = $1 AND project_id = $2 LIMIT 1`,
      [companyId, projectId]
    );
    if (!pRes.rows.length) {
      throw new Mod15ApiError(404, 'PRJ_NOT_FOUND', `Proyecto #${projectId} no encontrado.`);
    }
    const stages = await client.query(
      `SELECT s.*, sc.code AS stage_cat_code, sc.name AS stage_cat_name
       FROM prj_stages s
       JOIN prj_stage_catalog sc ON sc.stage_cat_id = s.stage_cat_id
       WHERE s.company_id = $1 AND s.project_id = $2
       ORDER BY s.stage_order, s.stage_id`,
      [companyId, projectId]
    );
    const deps = await client.query(
      `SELECT * FROM prj_stage_dependencies WHERE company_id = $1 AND project_id = $2`,
      [companyId, projectId]
    );
    const issues = await client.query(
      `SELECT * FROM prj_open_issues WHERE company_id = $1 AND project_id = $2 ORDER BY issue_id DESC`,
      [companyId, projectId]
    );
    const docs = await client.query(
      `SELECT * FROM prj_linked_documents WHERE company_id = $1 AND project_id = $2 ORDER BY link_id DESC`,
      [companyId, projectId]
    );
    return {
      ...normalizePrjRowDates(pRes.rows[0]),
      stages: stages.rows.map(normalizePrjRowDates),
      dependencies: deps.rows,
      issues: issues.rows.map(normalizePrjRowDates),
      linkedDocuments: docs.rows.map(normalizePrjRowDates),
    };
  }

  async listProjects(ctx: Mod02Context, filters?: { status?: string | null; rootOnly?: boolean }) {
    await this.ensureCompanyProjectsBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const params: unknown[] = [ctx.companyId];
      const conds = ['company_id = $1'];
      if (filters?.status) {
        params.push(filters.status);
        conds.push(`status = $${params.length}`);
      }
      if (filters?.rootOnly) {
        conds.push('is_subproject = FALSE');
      }
      const res = await client.query(
        `SELECT * FROM prj_projects WHERE ${conds.join(' AND ')} ORDER BY project_id DESC LIMIT 200`,
        params
      );
      return res.rows.map(normalizePrjRowDates);
    });
  }

  async getProjectTree(ctx: Mod02Context, projectId: number) {
    await this.ensureCompanyProjectsBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const rootRes = await client.query(
        `SELECT * FROM prj_projects WHERE company_id = $1 AND project_id = $2 LIMIT 1`,
        [ctx.companyId, projectId]
      );
      if (!rootRes.rows.length) {
        throw new Mod15ApiError(404, 'PRJ_NOT_FOUND', `Proyecto #${projectId} no encontrado.`);
      }
      const treeRes = await client.query(
        `WITH RECURSIVE tree AS (
           SELECT project_id FROM prj_projects WHERE company_id = $1 AND project_id = $2
           UNION ALL
           SELECT c.project_id FROM prj_projects c
           JOIN tree t ON c.parent_project_id = t.project_id
           WHERE c.company_id = $1
         )
         SELECT p.* FROM prj_projects p JOIN tree t ON t.project_id = p.project_id
         ORDER BY p.wbs_depth ASC, p.project_id ASC`,
        [ctx.companyId, projectId]
      );
      const nodes = treeRes.rows.map(normalizePrjRowDates) as Array<
        Record<string, unknown> & { children?: unknown[] }
      >;
      const byId = new Map<number, Record<string, unknown> & { children: unknown[] }>();
      for (const n of nodes) {
        n.children = [];
        byId.set(Number(n.project_id), n as Record<string, unknown> & { children: unknown[] });
      }
      for (const n of nodes) {
        const pid = n.parent_project_id !== null ? Number(n.parent_project_id) : null;
        if (pid && byId.has(pid)) {
          byId.get(pid)!.children.push(n);
        }
      }
      return {
        root: byId.get(projectId) ?? nodes[0],
        flatNodes: nodes,
      };
    });
  }

  async getProjectSummary(ctx: Mod02Context, projectId: number, cutoffDate?: string) {
    await this.ensureCompanyProjectsBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      await this.recalculateProjectRollupInTx(client, ctx.companyId, projectId);
      const project = await this.getProjectByIdInTx(client, ctx.companyId, projectId);
      const evm = computeEvmMetrics({
        plannedCostLc: String(project.planned_cost_lc),
        actualTotalCostLc: String(project.actual_total_cost_lc),
        plannedRevenueLc: String(project.planned_revenue_lc),
        invoicedRevenueLc: String(project.invoiced_revenue_lc),
        completionPct: String(project.completion_pct),
        stages: (project.stages as Array<Record<string, unknown>>).map((s) => ({
          startDate: String(s.start_date),
          closeDate: String(s.close_date),
          plannedCostLc: String(s.planned_cost_lc),
        })),
        cutoffDate,
        decimals: 2,
      });
      return { project, evm };
    });
  }

  async getProjectGantt(ctx: Mod02Context, projectId: number) {
    await this.ensureCompanyProjectsBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const stagesRes = await client.query(
        `SELECT stage_id, stage_order, description, start_date, close_date, is_finished, completion_pct
         FROM prj_stages WHERE company_id = $1 AND project_id = $2
         ORDER BY stage_order ASC, stage_id ASC`,
        [ctx.companyId, projectId]
      );
      const depsRes = await client.query(
        `SELECT stage_id, predecessor_stage_id, dependency_type, lag_days
         FROM prj_stage_dependencies WHERE company_id = $1 AND project_id = $2`,
        [ctx.companyId, projectId]
      );
      const cpm = computeCriticalPathCpm(
        stagesRes.rows.map((r) => ({
          stageId: Number(r.stage_id),
          stageOrder: Number(r.stage_order),
          description: String(r.description),
          startDate: isoDate(r.start_date),
          closeDate: isoDate(r.close_date),
          isFinished: Boolean(r.is_finished),
          completionPct: String(r.completion_pct),
        })),
        depsRes.rows.map((d) => ({
          stageId: Number(d.stage_id),
          predecessorStageId: Number(d.predecessor_stage_id),
          dependencyType: String(d.dependency_type) as StageDependencyType,
          lagDays: Number(d.lag_days),
        }))
      );
      return cpm;
    });
  }

  async listLinkedDocuments(ctx: Mod02Context, projectId: number) {
    await this.ensureCompanyProjectsBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT * FROM prj_linked_documents
         WHERE company_id = $1 AND project_id = $2
         ORDER BY link_id DESC`,
        [ctx.companyId, projectId]
      );
      return r.rows.map(normalizePrjRowDates);
    });
  }

  async deleteLinkedDocument(ctx: Mod02Context, projectId: number, linkId: number) {
    await this.ensureCompanyProjectsBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      await client.query(
        `DELETE FROM prj_linked_documents WHERE company_id = $1 AND project_id = $2 AND link_id = $3`,
        [ctx.companyId, projectId, linkId]
      );
      await this.recalculateProjectRollupInTx(client, ctx.companyId, projectId);
      return { deleted: true, linkId };
    });
  }

  async recalculateProject(ctx: Mod02Context, projectId: number) {
    await this.ensureCompanyProjectsBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      await this.recalculateProjectRollupInTx(client, ctx.companyId, projectId);
      return this.getProjectByIdInTx(client, ctx.companyId, projectId);
    });
  }

  async getEligibleBillingItems(ctx: Mod02Context, projectId: number) {
    await this.ensureCompanyProjectsBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const pRes = await client.query(
        `SELECT * FROM prj_projects WHERE company_id = $1 AND project_id = $2 LIMIT 1`,
        [ctx.companyId, projectId]
      );
      if (!pRes.rows.length) {
        throw new Mod15ApiError(404, 'PRJ_NOT_FOUND', `Proyecto #${projectId} no encontrado.`);
      }
      const proj = pRes.rows[0];
      if (proj.financial_project_code) {
        await this.syncApprovedTimesheetsIntoProjectsInTx(
          client,
          ctx.companyId,
          String(proj.financial_project_code),
          projectId
        );
      }

      const milestones = await client.query(
        `SELECT stage_id, description, planned_revenue_lc, is_milestone, is_chargeable, milestone_billed
         FROM prj_stages
         WHERE company_id = $1 AND project_id = $2
           AND is_milestone = TRUE AND is_chargeable = TRUE AND milestone_billed = FALSE
         ORDER BY stage_order`,
        [ctx.companyId, projectId]
      );

      const linkedDocs = await client.query(
        `SELECT link_id, doc_category, doc_obj_type, doc_entry, doc_num, posting_date,
                amount_lc, markup_pct, is_chargeable, is_billed_to_customer
         FROM prj_linked_documents
         WHERE company_id = $1 AND project_id = $2
           AND financial_direction = 'COST' AND doc_obj_type <> 205
           AND is_chargeable = TRUE AND is_billed_to_customer = FALSE
         ORDER BY link_id`,
        [ctx.companyId, projectId]
      );

      let tsRows: Array<Record<string, unknown>> = [];
      if (proj.financial_project_code) {
        const hrTbl = await client.query(`SELECT to_regclass('public.hr_timesheet_lines') AS tbl`);
        if (hrTbl.rows[0]?.tbl) {
          const tsRes = await client.query(
            `SELECT l.ts_entry, l.line_num, l.work_date, l.billable_minutes, l.labor_item_code,
                    l.hourly_cost_rate_lc, l.line_labor_cost_lc, h.doc_num, e.full_name AS employee_name
             FROM hr_timesheet_lines l
             JOIN hr_timesheets h ON h.ts_entry = l.ts_entry
             JOIN hr_employees e ON e.employee_id = h.employee_id
             WHERE l.company_id = $1 AND h.status IN ('APPROVED', 'POSTED')
               AND l.project_code = $2
               AND l.is_billed_to_customer = FALSE AND l.billable_minutes > 0
             ORDER BY l.work_date, l.ts_entry, l.line_num`,
            [ctx.companyId, String(proj.financial_project_code)]
          );
          tsRows = tsRes.rows.map(normalizePrjRowDates);
        }
      }

      return {
        projectId,
        milestones: milestones.rows,
        linkedDocs: linkedDocs.rows.map(normalizePrjRowDates),
        timesheetLines: tsRows,
      };
    });
  }

  async executeProjectBilling(
    ctx: Mod02Context,
    projectId: number,
    input: {
      targetObjType?: 13 | 15;
      postingDate?: string;
      defaultHourlyBillingRateLc?: string | number;
      selectedItems: {
        milestoneStageIds?: number[];
        linkedDocumentIds?: number[];
        timesheetLineKeys?: Array<{ tsEntry: number; lineNum: number }>;
      };
    }
  ) {
    await this.ensureCompanyProjectsBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const pRes = await client.query(
        `SELECT * FROM prj_projects WHERE company_id = $1 AND project_id = $2 FOR UPDATE`,
        [ctx.companyId, projectId]
      );
      if (!pRes.rows.length) {
        throw new Mod15ApiError(404, 'PRJ_NOT_FOUND', `Proyecto #${projectId} no encontrado.`);
      }
      const proj = pRes.rows[0];
      if (String(proj.project_type) !== 'EXTERNAL' || !proj.bp_code) {
        throw new Mod15ApiError(
          422,
          'PRJ_NOT_BILLABLE_EXTERNAL',
          'Solo proyectos EXTERNAL con cliente asignado pueden facturarse al cliente.'
        );
      }
      const bpRes = await client.query(
        `SELECT bp_id, bp_code, bp_name, tax_id FROM bp_master WHERE company_id = $1 AND bp_code = $2 LIMIT 1`,
        [ctx.companyId, String(proj.bp_code)]
      );
      if (!bpRes.rows.length) {
        throw new Mod15ApiError(404, 'PRJ_BP_NOT_FOUND', `Socio '${proj.bp_code}' no encontrado.`);
      }
      const bp = bpRes.rows[0];

      const setRes = await client.query(
        `SELECT local_currency, system_currency, decimals_amounts FROM adm_company_settings WHERE company_id = $1`,
        [ctx.companyId]
      );
      const localCurrency = String(setRes.rows[0]?.local_currency ?? 'PYG').trim();
      const systemCurrency = String(setRes.rows[0]?.system_currency ?? 'USD').trim();
      const dec = Number(setRes.rows[0]?.decimals_amounts ?? 2);
      const postDate = input.postingDate ?? new Date().toISOString().slice(0, 10);
      const targetObjType = input.targetObjType ?? 13;

      const tblChk = await client.query<{
        has_sls: boolean;
        has_inv: boolean;
        has_prc: boolean;
        has_demo_items: boolean;
        has_rg90: boolean;
      }>(
        `SELECT
           to_regclass('public.sls_invoices') IS NOT NULL AS has_sls,
           to_regclass('public.inv_items') IS NOT NULL AS has_inv,
           to_regclass('public.prc_item_prices') IS NOT NULL AS has_prc,
           to_regclass('public.demo_items') IS NOT NULL AS has_demo_items,
           to_regclass('public.fin_py_rg90_ledger') IS NOT NULL AS has_rg90`
      );
      const hasSls = Boolean(tblChk.rows[0]?.has_sls);
      const hasInv = Boolean(tblChk.rows[0]?.has_inv);
      const hasPrc = Boolean(tblChk.rows[0]?.has_prc);
      const hasDemoItems = Boolean(tblChk.rows[0]?.has_demo_items);
      const hasRg90 = Boolean(tblChk.rows[0]?.has_rg90);
      if (!hasSls) {
        throw new Mod15ApiError(
          503,
          'PRJ_SALES_SCHEMA_REQUIRED',
          'El esquema de Ventas (sls_invoices) debe estar inicializado para facturar proyectos.'
        );
      }

      const warehouseCode = await resolveDefaultWarehouseCodeInTx(client, ctx.companyId);

      const normalizeTax = (
        rawCode?: unknown,
        rawPct?: unknown
      ): { taxCode: 'IVA10' | 'IVA5' | 'EXENTA'; taxPct: number } => {
        const codeUpper = String(rawCode ?? '').trim().toUpperCase();
        const pctNum = Number(rawPct ?? NaN);
        if (codeUpper === 'EXENTA' || pctNum === 0) return { taxCode: 'EXENTA', taxPct: 0 };
        if (codeUpper === 'IVA5' || pctNum === 5) return { taxCode: 'IVA5', taxPct: 5 };
        return { taxCode: 'IVA10', taxPct: 10 };
      };

      const billingLines: Array<{
        kind: string;
        description: string;
        quantity: string;
        unitPriceLc: string;
        lineSubtotalLc: string;
        taxCode: 'IVA10' | 'IVA5' | 'EXENTA';
        taxRatePct: number;
        lineTaxLc: string;
        [key: string]: unknown;
      }> = [];
      let subtotalLc = ErpDecimal.zero(dec);
      let taxLc = ErpDecimal.zero(dec);
      let gravado10Lc = ErpDecimal.zero(dec);
      let iva10Lc = ErpDecimal.zero(dec);
      let gravado5Lc = ErpDecimal.zero(dec);
      let iva5Lc = ErpDecimal.zero(dec);
      let exentoLc = ErpDecimal.zero(dec);

      const appendTaxTotals = (
        lineSub: ErpDecimal,
        taxCode: 'IVA10' | 'IVA5' | 'EXENTA',
        taxPct: number
      ): ErpDecimal => {
        if (taxCode === 'EXENTA' || taxPct === 0) {
          exentoLc = exentoLc.add(lineSub);
          return ErpDecimal.zero(dec);
        }
        const rateDec = ErpDecimal.from(String(taxPct), 4).div(ErpDecimal.from('100', 4), 6, 'HALF_UP');
        const lineTax = lineSub.mul(rateDec, dec, 'HALF_UP');
        if (taxCode === 'IVA5') {
          gravado5Lc = gravado5Lc.add(lineSub);
          iva5Lc = iva5Lc.add(lineTax);
        } else {
          gravado10Lc = gravado10Lc.add(lineSub);
          iva10Lc = iva10Lc.add(lineTax);
        }
        taxLc = taxLc.add(lineTax);
        return lineTax;
      };

      const billedStageIds: number[] = [];
      const billedDocIds: number[] = [];
      const billedTsKeys: Array<{ tsEntry: number; lineNum: number }> = [];

      // 1. Hitos Precio Fijo (FOR UPDATE)
      for (const sid of input.selectedItems.milestoneStageIds ?? []) {
        const sRes = await client.query(
          `SELECT * FROM prj_stages WHERE company_id = $1 AND project_id = $2 AND stage_id = $3 FOR UPDATE`,
          [ctx.companyId, projectId, sid]
        );
        if (!sRes.rows.length) {
          throw new Mod15ApiError(404, 'PRJ_STAGE_NOT_FOUND', `Hito #${sid} no encontrado.`);
        }
        const st = sRes.rows[0];
        if (!Boolean(st.is_chargeable) || Boolean(st.milestone_billed)) {
          throw new Mod15ApiError(
            409,
            'PRJ_ITEM_ALREADY_BILLED',
            `El hito #${sid} ya fue facturado o no es facturable.`
          );
        }
        const amt = ErpDecimal.from(String(st.planned_revenue_lc), dec);
        const lineTax = appendTaxTotals(amt, 'IVA10', 10);
        subtotalLc = subtotalLc.add(amt);
        billedStageIds.push(sid);
        billingLines.push({
          kind: 'MILESTONE',
          stageId: sid,
          description: `Hito: ${st.description}`,
          quantity: '1.0000',
          unitPriceLc: amt.toFixed(dec),
          lineSubtotalLc: amt.toFixed(dec),
          taxCode: 'IVA10',
          taxRatePct: 10,
          lineTaxLc: lineTax.toFixed(dec),
        });
      }

      // 2. Documentos T&M transferibles con Markup (FOR UPDATE)
      for (const linkId of input.selectedItems.linkedDocumentIds ?? []) {
        const dRes = await client.query(
          `SELECT * FROM prj_linked_documents WHERE company_id = $1 AND project_id = $2 AND link_id = $3 FOR UPDATE`,
          [ctx.companyId, projectId, linkId]
        );
        if (!dRes.rows.length) {
          throw new Mod15ApiError(404, 'PRJ_LINKED_DOC_NOT_FOUND', `Documento vinculado #${linkId} no encontrado.`);
        }
        const doc = dRes.rows[0];
        if (!Boolean(doc.is_chargeable) || Boolean(doc.is_billed_to_customer)) {
          throw new Mod15ApiError(
            409,
            'PRJ_ITEM_ALREADY_BILLED',
            `El gasto vinculado #${linkId} ya fue facturado al cliente.`
          );
        }
        const baseAmt = ErpDecimal.from(String(doc.amount_lc), dec);
        const mkPct = ErpDecimal.from(
          String(doc.markup_pct ?? proj.default_expense_markup_pct ?? '0'),
          6
        );
        const factor = ErpDecimal.from('1', 6).add(mkPct.div(ErpDecimal.from('100', 6), 6, 'HALF_UP'));
        const billAmt = baseAmt.mul(factor, dec, 'HALF_UP');
        const lineTax = appendTaxTotals(billAmt, 'IVA10', 10);
        subtotalLc = subtotalLc.add(billAmt);
        billedDocIds.push(linkId);
        billingLines.push({
          kind: 'TM_EXPENSE',
          linkId,
          description: `Gasto T&M Ref #${doc.doc_num ?? doc.doc_entry}`,
          docObjType: Number(doc.doc_obj_type),
          docEntry: Number(doc.doc_entry),
          markupPct: mkPct.toFixed(2),
          quantity: '1.0000',
          unitPriceLc: billAmt.toFixed(dec),
          lineSubtotalLc: billAmt.toFixed(dec),
          taxCode: 'IVA10',
          taxRatePct: 10,
          lineTaxLc: lineTax.toFixed(dec),
        });
      }

      // 3. Hojas de Horas aprobadas (FOR UPDATE)
      for (const key of input.selectedItems.timesheetLineKeys ?? []) {
        const tRes = await client.query(
          `SELECT l.*, h.status FROM hr_timesheet_lines l
           JOIN hr_timesheets h ON h.ts_entry = l.ts_entry
           WHERE l.company_id = $1 AND l.ts_entry = $2 AND l.line_num = $3
           FOR UPDATE OF l`,
          [ctx.companyId, key.tsEntry, key.lineNum]
        );
        if (!tRes.rows.length) {
          throw new Mod15ApiError(
            404,
            'PRJ_TIMESHEET_LINE_NOT_FOUND',
            `Línea Time Sheet ${key.tsEntry}:${key.lineNum} no encontrada.`
          );
        }
        const tl = tRes.rows[0];
        if (
          (String(tl.status) !== 'APPROVED' && String(tl.status) !== 'POSTED') ||
          Boolean(tl.is_billed_to_customer) ||
          Number(tl.billable_minutes) <= 0
        ) {
          throw new Mod15ApiError(
            409,
            'PRJ_ITEM_ALREADY_BILLED',
            `Línea Time Sheet ${key.tsEntry}:${key.lineNum} ya fue facturada o no es elegible.`
          );
        }
        const qtyHrs = ErpDecimal.from(String(tl.billable_minutes), 6).div(
          ErpDecimal.from('60', 6),
          4,
          'HALF_UP'
        );
        let rateDec: ErpDecimal | null =
          input.defaultHourlyBillingRateLc !== undefined
            ? ErpDecimal.from(String(input.defaultHourlyBillingRateLc), dec)
            : null;
        let resolvedTax = normalizeTax('IVA10', 10);

        if (tl.labor_item_code) {
          const itemCode = String(tl.labor_item_code).trim();
          let foundInv = false;
          if (hasInv) {
            const invRes = await client.query(
              `SELECT i.default_tax_code, i.is_tax_liable,
                      ${
                        hasPrc
                          ? `COALESCE((SELECT p.price_amount FROM prc_item_prices p WHERE p.company_id = i.company_id AND p.item_id = i.item_id ORDER BY p.price_list_id ASC LIMIT 1), 0)`
                          : '0'
                      } AS price_amount
               FROM inv_items i
               WHERE i.company_id = $1 AND i.item_code = $2
               LIMIT 1`,
              [ctx.companyId, itemCode]
            );
            if (invRes.rows.length) {
              foundInv = true;
              const ir = invRes.rows[0];
              resolvedTax = Boolean(ir.is_tax_liable ?? true)
                ? normalizeTax(ir.default_tax_code, undefined)
                : normalizeTax('EXENTA', 0);
              if (!rateDec && Number(ir.price_amount) > 0) {
                rateDec = ErpDecimal.from(String(ir.price_amount), dec);
              }
            }
          }
          if ((!foundInv || !rateDec) && hasDemoItems) {
            const iRes = await client.query(
              `SELECT unit_price_pyg, tax_rate_pct FROM demo_items WHERE company_id = $1 AND item_code = $2 LIMIT 1`,
              [ctx.companyId, itemCode]
            );
            if (iRes.rows.length) {
              if (!foundInv) {
                resolvedTax = normalizeTax(undefined, iRes.rows[0].tax_rate_pct);
              }
              if (!rateDec && Number(iRes.rows[0].unit_price_pyg) > 0) {
                rateDec = ErpDecimal.from(String(iRes.rows[0].unit_price_pyg), dec);
              }
            }
          }
        }
        if (!rateDec) {
          rateDec = ErpDecimal.from(String(tl.hourly_cost_rate_lc ?? '0'), dec);
        }
        const lineSub = qtyHrs.mul(rateDec, dec, 'HALF_UP');
        const lineTax = appendTaxTotals(lineSub, resolvedTax.taxCode, resolvedTax.taxPct);
        subtotalLc = subtotalLc.add(lineSub);
        billedTsKeys.push(key);
        billingLines.push({
          kind: 'TIMESHEET_HOURS',
          description: `Horas facturables TS #${key.tsEntry}:${key.lineNum}${tl.labor_item_code ? ` (${tl.labor_item_code})` : ''}`,
          tsEntry: key.tsEntry,
          lineNum: key.lineNum,
          quantity: qtyHrs.toFixed(4),
          unitPriceLc: rateDec.toFixed(dec),
          lineSubtotalLc: lineSub.toFixed(dec),
          taxCode: resolvedTax.taxCode,
          taxRatePct: resolvedTax.taxPct,
          lineTaxLc: lineTax.toFixed(dec),
        });
      }

      if (billingLines.length === 0) {
        throw new Mod15ApiError(400, 'PRJ_NO_ITEMS_SELECTED', 'Seleccione al menos un ítem para facturar.');
      }

      const totalLc = subtotalLc.add(taxLc);
      let scRate = ErpDecimal.from('7550', 8);
      try {
        scRate = await lookupExchangeRateInTx(client, ctx.companyId, systemCurrency, postDate, localCurrency);
      } catch {
        // fallback 7550 si aún no existe tipo de cambio en la fecha
      }
      const totalSc = totalLc.div(scRate, 2, 'HALF_UP');

      let timbradoId: number | null = null;
      let timbradoNumber: string | null = null;
      let pyVoucherNumber: string | null = null;
      await client.query(`SAVEPOINT sp_mod15_timbrado`);
      try {
        const alloc = await allocatePyTimbradoInTx(
          client,
          { companyId: ctx.companyId },
          {
            docTypeCode: 'FAC',
            asOfDate: postDate,
            establishmentCode: '001',
            emissionPointCode: '001',
          }
        );
        if (alloc) {
          timbradoId = alloc.timbradoId;
          timbradoNumber = alloc.timbradoNumber;
          pyVoucherNumber = alloc.voucherNumber;
        }
        await client.query(`RELEASE SAVEPOINT sp_mod15_timbrado`);
      } catch {
        await client.query(`ROLLBACK TO SAVEPOINT sp_mod15_timbrado`);
        await client.query(`RELEASE SAVEPOINT sp_mod15_timbrado`);
      }

      const slsInvoiceDocNum = await nextAtomicDocNumInTx(client, {
        companyId: ctx.companyId,
        scopeKey: 'sls_invoices',
        fallbackTable: 'sls_invoices',
      });
      const invNum = pyVoucherNumber ?? `PRJ-${String(slsInvoiceDocNum).padStart(6, '0')}`;

      const slsIns = await client.query(
        `INSERT INTO sls_invoices (
           company_id, series_id, doc_num, doc_type, is_reserve_invoice, is_pos_invoice_payment,
           py_doc_type_code, timbrado_id, timbrado_number, py_voucher_number, py_sale_condition,
           doc_status, cancel_status,
           bp_id, bp_code, bp_name, bp_tax_id,
           posting_date, due_date, tax_date, currency_code, exchange_rate,
           subtotal_doc, tax_total_doc, doc_total_before_dp,
           dp_drawn_net_doc, dp_drawn_tax_doc, dp_drawn_gross_doc,
           doc_total_doc, doc_total_lc, doc_total_sc, open_amount_lc,
           gross_profit_total_lc, num_installments, journal_entry_id, remarks, created_by
         ) VALUES (
           $1, 13, $2, 'SERVICE', FALSE, FALSE,
           'FAC', $3, $4, $5, 'CREDITO',
           'OPEN', 'NONE',
           $6, $7, $8, $9,
           $10::DATE, $10::DATE, $10::DATE, $11, 1,
           $12, $13, $14,
           0, 0, 0,
           $14, $14, $15, $14,
           0, 1, NULL, $16, $17
         ) RETURNING doc_entry`,
        [
          ctx.companyId,
          slsInvoiceDocNum,
          timbradoId,
          timbradoNumber,
          pyVoucherNumber,
          Number(bp.bp_id),
          String(bp.bp_code),
          String(bp.bp_name),
          bp.tax_id ? String(bp.tax_id) : null,
          postDate,
          localCurrency,
          subtotalLc.toFixed(dec),
          taxLc.toFixed(dec),
          totalLc.toFixed(dec),
          totalSc.toFixed(2),
          `Facturación Proyecto ${proj.name} (${proj.financial_project_code ?? proj.project_id})`,
          ctx.userId,
        ]
      );
      const slsInvoiceDocEntry = Number(slsIns.rows[0].doc_entry);
      const invoiceId = slsInvoiceDocEntry;

      let lineIdx = 1;
      for (const bLine of billingLines) {
        await client.query(
          `INSERT INTO sls_invoice_lines (
             doc_entry, line_num, company_id, line_status, tree_type,
             item_id, item_code, bp_catalog_no, description, warehouse_code, account_code,
             quantity, open_quantity, open_reserve_deliv_qty, uom_code, unit_price, discount_pct,
             tax_code, tax_rate_pct, line_total_doc, line_total_lc, tax_amount_doc, tax_amount_lc,
             base_cost_unit_lc, gross_profit_lc, base_obj_type, base_doc_entry, base_line_num
           ) VALUES (
             $1, $2, $3, 'OPEN', 'NONE',
             NULL, NULL, NULL, $4, $5, NULL,
             $6, $6, 0, 'SRV', $7, 0,
             $8, $9, $10, $10, $11, $11,
             0, 0, NULL, NULL, NULL
           )`,
          [
            slsInvoiceDocEntry,
            lineIdx,
            ctx.companyId,
            bLine.description,
            warehouseCode,
            bLine.quantity,
            bLine.unitPriceLc,
            bLine.taxCode,
            bLine.taxRatePct,
            bLine.lineSubtotalLc,
            bLine.lineTaxLc,
          ]
        );
        lineIdx += 1;
      }

      for (const sid of billedStageIds) {
        await client.query(
          `UPDATE prj_stages
           SET milestone_billed = TRUE, milestone_invoice_entry = $3, invoiced_amount_lc = planned_revenue_lc
           WHERE company_id = $1 AND stage_id = $2`,
          [ctx.companyId, sid, invoiceId]
        );
      }
      for (const lid of billedDocIds) {
        await client.query(
          `UPDATE prj_linked_documents
           SET is_billed_to_customer = TRUE, billed_target_obj_type = $3, billed_target_doc_entry = $4
           WHERE company_id = $1 AND link_id = $2`,
          [ctx.companyId, lid, targetObjType, invoiceId]
        );
      }
      for (const tk of billedTsKeys) {
        await client.query(
          `UPDATE hr_timesheet_lines
           SET is_billed_to_customer = TRUE, billed_invoice_entry = $4
           WHERE company_id = $1 AND ts_entry = $2 AND line_num = $3`,
          [ctx.companyId, tk.tsEntry, tk.lineNum, invoiceId]
        );
        await client.query(
          `UPDATE prj_linked_documents
           SET is_billed_to_customer = TRUE, billed_target_obj_type = $4, billed_target_doc_entry = $5
           WHERE company_id = $1 AND doc_obj_type = 205 AND doc_entry = $2 AND doc_line_num = $3`,
          [ctx.companyId, tk.tsEntry, tk.lineNum, targetObjType, invoiceId]
        );
      }

      // Registrar la Factura de Venta (13) como ingreso neto sin IVA en prj_linked_documents
      await client.query(
        `INSERT INTO prj_linked_documents (
           company_id, project_id, doc_category, doc_obj_type, doc_entry, doc_num,
           posting_date, financial_direction, amount_lc, effective_amount_lc,
           is_auto_linked, is_chargeable, is_billed_to_customer, linked_by
         ) VALUES (
           $1, $2, 'SALES_DOC', $3, $4, $5,
           $6::DATE, 'REVENUE', $7, $7,
           TRUE, FALSE, TRUE, $8
         )`,
        [ctx.companyId, projectId, targetObjType, invoiceId, slsInvoiceDocNum, postDate, subtotalLc.toFixed(dec), ctx.userId]
      );

      let journalTransId: number | null = null;
      if (totalLc.gt(0)) {
        const perChk = await client.query(
          `SELECT 1 FROM adm_posting_periods
           WHERE company_id = $1 AND $2::DATE BETWEEN posting_date_from AND posting_date_to
             AND period_status = 'UNLOCKED' LIMIT 1`,
          [ctx.companyId, postDate]
        );
        const coaChk = await client.query(
          `SELECT account_code FROM fin_chart_of_accounts
           WHERE company_id = $1 AND account_code IN ('1.1.02.001', '4.1.01.001', '2.1.05.001', '2.1.05.002')`,
          [ctx.companyId]
        );
        const accts = new Set(coaChk.rows.map((a) => String(a.account_code)));
        if (perChk.rows.length > 0 && accts.has('1.1.02.001') && accts.has('4.1.01.001')) {
          const postedIva10Lc = accts.has('2.1.05.001') && iva10Lc.gt(0) ? iva10Lc : ErpDecimal.zero(dec);
          const postedIva5Lc = accts.has('2.1.05.002') && iva5Lc.gt(0) ? iva5Lc : ErpDecimal.zero(dec);
          const postedIva10Sc = postedIva10Lc.gt(0) ? postedIva10Lc.div(scRate, 2, 'HALF_UP') : ErpDecimal.zero(2);
          const postedIva5Sc = postedIva5Lc.gt(0) ? postedIva5Lc.div(scRate, 2, 'HALF_UP') : ErpDecimal.zero(2);
          const revLc = totalLc.sub(postedIva10Lc).sub(postedIva5Lc);
          const revSc = totalSc.sub(postedIva10Sc).sub(postedIva5Sc);

          const jeLines: JournalEntryLineInput[] = [
            {
              accountCode: '1.1.02.001',
              bpId: Number(bp.bp_id),
              debitLC: totalLc.toFixed(dec),
              creditLC: '0',
              debitSC: totalSc.toFixed(2),
              creditSC: '0',
              projectCode: proj.financial_project_code ? String(proj.financial_project_code) : null,
              lineMemo: `Factura Proyecto ${invNum}`,
            },
            {
              accountCode: '4.1.01.001',
              debitLC: '0',
              creditLC: revLc.toFixed(dec),
              debitSC: '0',
              creditSC: revSc.toFixed(2),
              projectCode: proj.financial_project_code ? String(proj.financial_project_code) : null,
              lineMemo: 'Ingresos por facturación de proyecto',
            },
          ];
          if (postedIva10Lc.gt(0)) {
            jeLines.push({
              accountCode: '2.1.05.001',
              debitLC: '0',
              creditLC: postedIva10Lc.toFixed(dec),
              debitSC: '0',
              creditSC: postedIva10Sc.toFixed(2),
              lineMemo: 'IVA Débito 10% Factura Proyecto',
            });
          }
          if (postedIva5Lc.gt(0)) {
            jeLines.push({
              accountCode: '2.1.05.002',
              debitLC: '0',
              creditLC: postedIva5Lc.toFixed(dec),
              debitSC: '0',
              creditSC: postedIva5Sc.toFixed(2),
              lineMemo: 'IVA Débito 5% Factura Proyecto',
            });
          }
          const je = await this.finance.postJournalEntryInTx(
            client,
            ctx,
            {
              transType: targetObjType,
              postingDate: postDate,
              dueDate: postDate,
              taxDate: postDate,
              memo: `Facturación Proyecto #${projectId} ${invNum}`,
              ref1: invNum,
              projectCode: proj.financial_project_code ? String(proj.financial_project_code) : null,
              lines: jeLines,
            },
            { bypassBudgetCheck: true, sourceObjType: targetObjType, sourceDocEntry: invoiceId }
          );
          journalTransId = je.transId;
          await client.query(
            `UPDATE sls_invoices SET journal_entry_id = $3 WHERE company_id = $1 AND doc_entry = $2`,
            [ctx.companyId, slsInvoiceDocEntry, journalTransId]
          );
        }
      }

      const realTaxId = bp.tax_id ? String(bp.tax_id).trim() : '';
      if (hasRg90 && timbradoNumber && pyVoucherNumber && realTaxId.length > 0) {
        const idTypeCode = realTaxId.includes('-') ? '11' : '12';
        await client.query(
          `INSERT INTO fin_py_rg90_ledger (
             company_id, period_year, period_month, book_type, source_type, source_doc_entry,
             id_type_code, counterparty_tax_id, counterparty_name, voucher_type_code,
             issue_date, timbrado_number, voucher_number,
             gravado_10_lc, iva_10_lc, gravado_5_lc, iva_5_lc, exento_lc, total_lc,
             sale_condition, imputa_iva, imputa_ire, imputa_irp, status
           ) VALUES (
             $1, $2, $3, 'VENTAS', 'SALES_INVOICE', $4,
             $5, $6, $7, '109',
             $8::DATE, $9, $10,
             $11, $12, $13, $14, $15, $16,
             'CREDITO', TRUE, TRUE, FALSE, 'VALIDATED'
           )
           ON CONFLICT (company_id, book_type, timbrado_number, voucher_number, counterparty_tax_id)
           DO UPDATE SET
             source_doc_entry = EXCLUDED.source_doc_entry,
             total_lc = EXCLUDED.total_lc,
             status = 'VALIDATED'`,
          [
            ctx.companyId,
            Number(postDate.slice(0, 4)),
            Number(postDate.slice(5, 7)),
            slsInvoiceDocEntry,
            idTypeCode,
            realTaxId,
            String(bp.bp_name),
            postDate,
            timbradoNumber,
            pyVoucherNumber,
            gravado10Lc.toFixed(dec),
            iva10Lc.toFixed(dec),
            gravado5Lc.toFixed(dec),
            iva5Lc.toFixed(dec),
            exentoLc.toFixed(dec),
            totalLc.toFixed(dec),
          ]
        );
      }

      await this.recalculateProjectRollupInTx(client, ctx.companyId, projectId);

      return {
        invoiceId,
        invoiceNumber: invNum,
        slsInvoiceDocEntry,
        slsInvoiceDocNum,
        targetObjType,
        subtotalLc: subtotalLc.toFixed(dec),
        taxLc: taxLc.toFixed(dec),
        totalLc: totalLc.toFixed(dec),
        journalTransId,
        lines: billingLines,
      };
    });
  }

  async cancelProjectBillingInvoice(ctx: Mod02Context, projectId: number, invoiceId: number) {
    await this.ensureCompanyProjectsBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const slsChk = await client.query(`SELECT to_regclass('public.sls_invoices') AS tbl`);
      if (slsChk.rows[0]?.tbl) {
        const cancelledSls = await client.query(
          `UPDATE sls_invoices
           SET doc_status = 'CANCELLED', cancel_status = 'CANCELLED_ORIG', open_amount_lc = 0
           WHERE company_id = $1 AND doc_entry = $2
           RETURNING doc_entry`,
          [ctx.companyId, invoiceId]
        );
        if (cancelledSls.rows.length) {
          const rgChk = await client.query(
            `SELECT to_regclass('public.fin_py_rg90_ledger') AS tbl`
          );
          if (rgChk.rows[0]?.tbl) {
            await client.query(
              `UPDATE fin_py_rg90_ledger SET status = 'ANULADO'
               WHERE company_id = $1 AND book_type = 'VENTAS'
                 AND source_type = 'SALES_INVOICE' AND source_doc_entry = $2`,
              [ctx.companyId, invoiceId]
            );
          }
        }
      }
      await client.query(
        `UPDATE prj_stages
         SET milestone_billed = FALSE, milestone_invoice_entry = NULL, invoiced_amount_lc = 0
         WHERE company_id = $1 AND milestone_invoice_entry = $2`,
        [ctx.companyId, invoiceId]
      );
      await client.query(
        `UPDATE prj_linked_documents
         SET is_billed_to_customer = FALSE, billed_target_obj_type = NULL, billed_target_doc_entry = NULL
         WHERE company_id = $1 AND billed_target_doc_entry = $2`,
        [ctx.companyId, invoiceId]
      );
      const hrTbl = await client.query(`SELECT to_regclass('public.hr_timesheet_lines') AS tbl`);
      if (hrTbl.rows[0]?.tbl) {
        await client.query(
          `UPDATE hr_timesheet_lines
           SET is_billed_to_customer = FALSE, billed_invoice_entry = NULL
           WHERE company_id = $1 AND billed_invoice_entry = $2`,
          [ctx.companyId, invoiceId]
        );
      }
      await client.query(
        `DELETE FROM prj_linked_documents
         WHERE company_id = $1 AND project_id = $2 AND doc_category = 'SALES_DOC' AND doc_entry = $3`,
        [ctx.companyId, projectId, invoiceId]
      );

      await this.recalculateProjectRollupInTx(client, ctx.companyId, projectId);
      return { cancelled: true, invoiceId };
    });
  }

  async runRevenueRecognition(
    ctx: Mod02Context,
    projectId: number,
    input: {
      postingDate?: string;
      calcMethod?: RevRecCalcMethod;
      dryRun?: boolean;
    }
  ) {
    await this.ensureCompanyProjectsBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const pRes = await client.query(
        `SELECT * FROM prj_projects WHERE company_id = $1 AND project_id = $2 FOR UPDATE`,
        [ctx.companyId, projectId]
      );
      if (!pRes.rows.length) {
        throw new Mod15ApiError(404, 'PRJ_NOT_FOUND', `Proyecto #${projectId} no encontrado.`);
      }
      const proj = pRes.rows[0];
      const setRes = await client.query(
        `SELECT local_currency, system_currency, decimals_amounts FROM adm_company_settings WHERE company_id = $1`,
        [ctx.companyId]
      );
      const localCur = String(setRes.rows[0]?.local_currency ?? 'PYG').trim();
      const sysCur = String(setRes.rows[0]?.system_currency ?? 'USD').trim();
      const dec = Number(setRes.rows[0]?.decimals_amounts ?? 2);
      const postDate = input.postingDate ?? new Date().toISOString().slice(0, 10);
      const method: RevRecCalcMethod = input.calcMethod ?? 'COST_TO_COST';

      const planRev = ErpDecimal.from(String(proj.planned_revenue_lc), dec);
      const planCost = ErpDecimal.from(String(proj.planned_cost_lc), dec);
      const actCost = ErpDecimal.from(String(proj.actual_total_cost_lc), dec);
      const invoicedRev = ErpDecimal.from(String(proj.invoiced_revenue_lc), dec);

      let pocPct: ErpDecimal;
      if (method === 'COST_TO_COST') {
        if (planCost.lte(0)) {
          pocPct = ErpDecimal.zero(4);
        } else {
          const ratio = actCost.mul(100, 8, 'HALF_UP').div(planCost, 4, 'HALF_UP');
          pocPct = ratio.gt(100) ? ErpDecimal.from('100', 4) : ratio;
        }
      } else {
        const p = ErpDecimal.from(String(proj.completion_pct), 4);
        pocPct = p.gt(100) ? ErpDecimal.from('100', 4) : p;
      }

      const cumulRecognized = planRev.mul(pocPct, 8, 'HALF_UP').div(100, dec, 'HALF_UP');
      const diff = cumulRecognized.sub(invoicedRev).round(dec, 'HALF_UP');
      const unbilledAsset = diff.gt(0) ? diff : ErpDecimal.zero(dec);
      const deferredLiab = diff.lt(0) ? diff.abs() : ErpDecimal.zero(dec);
      const isOnerousContract = actCost.gt(planRev);
      const stornoDate = nextMonthFirstDayIso(postDate);

      if (input.dryRun) {
        return {
          dryRun: true,
          method,
          pocPct: pocPct.toFixed(4),
          cumulRecognizedRevLc: cumulRecognized.toFixed(dec),
          cumulInvoicedRevLc: invoicedRev.toFixed(dec),
          contractAssetUnbilledLc: unbilledAsset.toFixed(dec),
          contractLiabDeferredLc: deferredLiab.toFixed(dec),
          isOnerousContract,
          autoStornoDate: stornoDate,
        };
      }

      await this.ensureProjectGlAccountsInTx(client, ctx.companyId);
      let fxRate = ErpDecimal.from('7550', 8);
      try {
        fxRate = await lookupExchangeRateInTx(client, ctx.companyId, sysCur, postDate, localCur);
      } catch {
        // fallback 7550
      }

      const adjAmt = unbilledAsset.gt(0) ? unbilledAsset : deferredLiab;
      let journalEntryId = 0;

      if (adjAmt.gt(0)) {
        const scAmt = adjAmt.div(fxRate, 2, 'HALF_UP').toFixed(2);
        const lines: JournalEntryLineInput[] = unbilledAsset.gt(0)
          ? [
              {
                accountCode: '1.1.02.005',
                debitLC: unbilledAsset.toFixed(dec),
                creditLC: '0',
                debitSC: scAmt,
                creditSC: '0',
                projectCode: proj.financial_project_code ? String(proj.financial_project_code) : null,
                dim1Code: proj.dim1_code ? String(proj.dim1_code) : null,
                lineMemo: `Activo Contractual PoC NIIF 15 Proyecto #${projectId}`,
              },
              {
                accountCode: '4.1.03.001',
                debitLC: '0',
                creditLC: unbilledAsset.toFixed(dec),
                debitSC: '0',
                creditSC: scAmt,
                projectCode: proj.financial_project_code ? String(proj.financial_project_code) : null,
                dim1Code: proj.dim1_code ? String(proj.dim1_code) : null,
                lineMemo: `Ingreso Reconocido PoC Proyecto #${projectId}`,
              },
            ]
          : [
              {
                accountCode: '4.1.03.001',
                debitLC: deferredLiab.toFixed(dec),
                creditLC: '0',
                debitSC: scAmt,
                creditSC: '0',
                projectCode: proj.financial_project_code ? String(proj.financial_project_code) : null,
                dim1Code: proj.dim1_code ? String(proj.dim1_code) : null,
                lineMemo: `Ajuste Ingreso Facturado Adelantado #${projectId}`,
              },
              {
                accountCode: '2.1.04.005',
                debitLC: '0',
                creditLC: deferredLiab.toFixed(dec),
                debitSC: '0',
                creditSC: scAmt,
                projectCode: proj.financial_project_code ? String(proj.financial_project_code) : null,
                dim1Code: proj.dim1_code ? String(proj.dim1_code) : null,
                lineMemo: `Pasivo Contractual Ingresos Diferidos #${projectId}`,
              },
            ];

        const je = await this.finance.postJournalEntryInTx(
          client,
          ctx,
          {
            transType: 30,
            postingDate: postDate,
            dueDate: postDate,
            taxDate: postDate,
            autoStorno: true,
            stornoDate,
            memo: `Reconocimiento Ingresos NIIF 15 (${method}) Proyecto #${projectId}`,
            ref1: proj.financial_project_code ? String(proj.financial_project_code) : `PRJ-${projectId}`,
            lines,
          },
          { bypassBudgetCheck: true, sourceObjType: 234000021, sourceDocEntry: projectId }
        );
        journalEntryId = je.transId;
      }

      await client.query(
        `UPDATE prj_projects SET recognized_revenue_lc = $3, updated_at = NOW(), version = version + 1
         WHERE company_id = $1 AND project_id = $2`,
        [ctx.companyId, projectId, cumulRecognized.toFixed(dec)]
      );

      const recIns = await client.query(
        `INSERT INTO prj_revenue_recognitions (
           company_id, project_id, posting_date, calc_method, completion_pct_used,
           planned_revenue_snap_lc, actual_cost_snap_lc, planned_cost_snap_lc,
           cumul_recognized_rev_lc, cumul_invoiced_rev_lc,
           contract_asset_unbilled_lc, contract_liab_deferred_lc,
           period_delta_posting_lc, is_onerous_contract, journal_entry_id, auto_storno_date, created_by
         ) VALUES (
           $1, $2, $3::DATE, $4, $5,
           $6, $7, $8,
           $9, $10,
           $11, $12,
           $13, $14, $15, $16::DATE, $17
         ) RETURNING *`,
        [
          ctx.companyId,
          projectId,
          postDate,
          method,
          pocPct.toFixed(6),
          planRev.toFixed(dec),
          actCost.toFixed(dec),
          planCost.toFixed(dec),
          cumulRecognized.toFixed(dec),
          invoicedRev.toFixed(dec),
          unbilledAsset.toFixed(dec),
          deferredLiab.toFixed(dec),
          diff.toFixed(dec),
          isOnerousContract,
          journalEntryId,
          stornoDate,
          ctx.userId,
        ]
      );

      return {
        dryRun: false,
        recognition: normalizePrjRowDates(recIns.rows[0]),
        journalEntryId,
        autoStornoDate: stornoDate,
        isOnerousContract,
      };
    });
  }

  async capitalizeProjectToFixedAsset(
    ctx: Mod02Context,
    projectId: number,
    input: { postingDate?: string; assetCode?: string; cipClearingAcctCode?: string }
  ) {
    await this.ensureCompanyProjectsBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const pRes = await client.query(
        `SELECT * FROM prj_projects WHERE company_id = $1 AND project_id = $2 FOR UPDATE`,
        [ctx.companyId, projectId]
      );
      if (!pRes.rows.length) {
        throw new Mod15ApiError(404, 'PRJ_NOT_FOUND', `Proyecto #${projectId} no encontrado.`);
      }
      const proj = pRes.rows[0];
      if (String(proj.project_type) !== 'INTERNAL') {
        throw new Mod15ApiError(
          422,
          'PRJ_CAPEX_INTERNAL_ONLY',
          'Únicamente proyectos INTERNAL (CAPEX/Obra Propia) se capitalizan a Activo Fijo.'
        );
      }
      if (Boolean(proj.is_capitalized_to_fa)) {
        throw new Mod15ApiError(422, 'PRJ_ALREADY_CAPITALIZED', 'El proyecto ya fue capitalizado.');
      }
      const cipCost = ErpDecimal.from(String(proj.actual_total_cost_lc), 2);
      if (cipCost.lte(0)) {
        throw new Mod15ApiError(422, 'PRJ_ZERO_CIP_COST', 'El proyecto no tiene costos CIP acumulados (> 0).');
      }

      let assetCode = input.assetCode ?? null;
      if (!assetCode && proj.target_fixed_asset_id !== null) {
        const aRes = await client.query(
          `SELECT asset_code FROM fa_assets WHERE company_id = $1 AND asset_id = $2 LIMIT 1`,
          [ctx.companyId, Number(proj.target_fixed_asset_id)]
        );
        if (aRes.rows.length) assetCode = String(aRes.rows[0].asset_code);
      }
      if (!assetCode) {
        throw new Mod15ApiError(
          422,
          'PRJ_MISSING_TARGET_FIXED_ASSET',
          'El proyecto CAPEX no tiene Activo Fijo destino asignado.'
        );
      }

      const postDate = input.postingDate ?? new Date().toISOString().slice(0, 10);
      const cipAcctCode = input.cipClearingAcctCode ?? String(proj.cip_clearing_acct_code || '1.2.01.009');

      // Verificar cuenta clearing configurada en la clase de activo destino
      const faDetRes = await client.query(
        `SELECT coa_clear.account_code AS fa_clearing_acct
         FROM fa_assets a
         JOIN fa_asset_class_areas aca ON aca.asset_class_id = a.asset_class_id
         JOIN fa_account_determinations det ON det.acct_det_id = aca.acct_det_id
         JOIN fin_chart_of_accounts coa_clear ON coa_clear.account_id = det.acquisition_clearing_id
         WHERE a.company_id = $1 AND a.asset_code = $2 LIMIT 1`,
        [ctx.companyId, assetCode]
      );
      const faClearAcct = faDetRes.rows[0]?.fa_clearing_acct
        ? String(faDetRes.rows[0].fa_clearing_acct)
        : cipAcctCode;

      const capRes = await this.fixedAssets.capitalizeFixedAssetInTx(client, ctx, {
        assetCode,
        postingDate: postDate,
        apcAmountLc: cipCost.toFixed(2),
        remarks: `Capitalización CAPEX Proyecto #${projectId} (${proj.name})`,
        sourceObjType: 234000021,
        sourceDocEntry: projectId,
      });

      // Si la clase del AF usó una clearing diferente a cipAcctCode, reclasificar saldo de CIP -> 0.00
      if (faClearAcct !== cipAcctCode) {
        const setRes = await client.query(
          `SELECT system_currency, local_currency FROM adm_company_settings WHERE company_id = $1`,
          [ctx.companyId]
        );
        let fxRate = ErpDecimal.from('7550', 8);
        try {
          fxRate = await lookupExchangeRateInTx(
            client,
            ctx.companyId,
            String(setRes.rows[0]?.system_currency ?? 'USD'),
            postDate,
            String(setRes.rows[0]?.local_currency ?? 'PYG')
          );
        } catch {
          // fallback
        }
        const scAmt = cipCost.div(fxRate, 2, 'HALF_UP').toFixed(2);
        await this.finance.postJournalEntryInTx(
          client,
          ctx,
          {
            transType: 30,
            postingDate: postDate,
            dueDate: postDate,
            taxDate: postDate,
            memo: `Liquidación CIP CAPEX Proyecto #${projectId}`,
            lines: [
              {
                accountCode: faClearAcct,
                debitLC: cipCost.toFixed(2),
                creditLC: '0',
                debitSC: scAmt,
                creditSC: '0',
                lineMemo: `Compensación clearing AF ${assetCode}`,
              },
              {
                accountCode: cipAcctCode,
                debitLC: '0',
                creditLC: cipCost.toFixed(2),
                debitSC: '0',
                creditSC: scAmt,
                lineMemo: `Cierre cuenta Obras en Curso CIP #${projectId}`,
              },
            ],
          },
          { bypassBudgetCheck: true, sourceObjType: 234000021, sourceDocEntry: projectId }
        );
      }

      await client.query(
        `UPDATE prj_projects
         SET is_capitalized_to_fa = TRUE,
             capitalized_fa_doc_entry = $3,
             status = 'FINISHED',
             closing_date = $4::DATE,
             completion_pct = 100,
             updated_at = NOW(),
             version = version + 1
         WHERE company_id = $1 AND project_id = $2`,
        [ctx.companyId, projectId, capRes.faDocEntry, postDate]
      );

      return {
        projectId,
        assetCode,
        cipCapitalizedLc: cipCost.toFixed(2),
        faDocEntry: capRes.faDocEntry,
        journalEntryId: capRes.journalEntryId,
      };
    });
  }

  async getProjectReport(ctx: Mod02Context, reportKey: ProjectReportKey) {
    await this.ensureCompanyProjectsBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      if (reportKey === 'stage-analysis') {
        const r = await client.query(
          `SELECT p.project_id, p.name AS project_name, s.stage_id, s.stage_order, s.description,
                  s.start_date, s.close_date, s.planned_hours, s.actual_hours,
                  s.planned_cost_lc, s.actual_cost_lc, s.completion_pct, s.is_finished
           FROM prj_stages s
           JOIN prj_projects p ON p.project_id = s.project_id
           WHERE s.company_id = $1
           ORDER BY s.project_id DESC, s.stage_order ASC`,
          [ctx.companyId]
        );
        return { reportKey, rows: r.rows.map(normalizePrjRowDates) };
      }

      if (reportKey === 'open-issues') {
        const r = await client.query(
          `SELECT i.issue_id, p.name AS project_name, s.description AS stage_description,
                  a.name AS area_name, i.priority, i.remarks, i.effort_hours, i.entered_date, i.is_closed
           FROM prj_open_issues i
           JOIN prj_projects p ON p.project_id = i.project_id
           JOIN prj_stages s ON s.stage_id = i.stage_id
           JOIN prj_issue_areas a ON a.area_id = i.area_id
           WHERE i.company_id = $1
           ORDER BY i.is_closed ASC, i.issue_id DESC`,
          [ctx.companyId]
        );
        return { reportKey, rows: r.rows.map(normalizePrjRowDates) };
      }

      if (reportKey === 'resources-timesheets') {
        const hrTbl = await client.query(`SELECT to_regclass('public.hr_timesheet_lines') AS tbl`);
        if (!hrTbl.rows[0]?.tbl) return { reportKey, rows: [] };
        const r = await client.query(
          `SELECT l.project_code, e.full_name AS employee_name, l.work_date,
                  ROUND(l.effective_minutes / 60.0, 2) AS hours,
                  l.billable_minutes, l.line_labor_cost_lc, l.is_billed_to_customer
           FROM hr_timesheet_lines l
           JOIN hr_timesheets h ON h.ts_entry = l.ts_entry
           JOIN hr_employees e ON e.employee_id = h.employee_id
           WHERE l.company_id = $1 AND l.project_code IS NOT NULL
           ORDER BY l.work_date DESC LIMIT 200`,
          [ctx.companyId]
        );
        return { reportKey, rows: r.rows.map(normalizePrjRowDates) };
      }

      if (reportKey === 'budget-vs-actual') {
        const roots = await client.query(
          `SELECT * FROM prj_projects WHERE company_id = $1 AND is_subproject = FALSE ORDER BY project_id DESC`,
          [ctx.companyId]
        );
        for (const root of roots.rows) {
          await this.recalculateProjectRollupInTx(client, ctx.companyId, Number(root.project_id));
        }

        const refreshed = await client.query(
          `SELECT * FROM prj_projects WHERE company_id = $1 AND is_subproject = FALSE ORDER BY project_id DESC`,
          [ctx.companyId]
        );
        const catBreakdownRes = await client.query(
          `SELECT COALESCE(p.root_project_id, p.project_id) AS root_id,
                  d.doc_category,
                  SUM(d.effective_amount_lc)::NUMERIC(19,2) AS amt
           FROM prj_linked_documents d
           JOIN prj_projects p ON p.company_id = d.company_id AND p.project_id = d.project_id
           WHERE d.company_id = $1 AND d.financial_direction = 'COST'
           GROUP BY COALESCE(p.root_project_id, p.project_id), d.doc_category`,
          [ctx.companyId]
        );
        const catMap = new Map<string, number>();
        for (const row of catBreakdownRes.rows) {
          catMap.set(`${Number(row.root_id)}:${String(row.doc_category)}`, Number(row.amt ?? 0));
        }

        return {
          reportKey,
          rows: refreshed.rows.map((p) => {
            const pid = Number(p.project_id);
            const plannedRev = Number(p.planned_revenue_lc ?? 0);
            const plannedCost = Number(p.planned_cost_lc ?? 0);
            const plannedMargin = plannedRev - plannedCost;
            const purchasesCostLc = catMap.get(`${pid}:PURCHASING_DOC`) ?? 0;
            const stockCostLc = catMap.get(`${pid}:INVENTORY_DOC`) ?? 0;
            const laborHoursCostLc = Number(p.actual_labor_cost_lc ?? 0);
            const productionCostLc = Number(p.actual_prod_cost_lc ?? 0);
            const glCostLc = Number(p.actual_gl_expense_lc ?? 0);
            const totalActualCostLc = Number(p.actual_total_cost_lc ?? 0);
            const openCommittedLc = Number(p.open_committed_cost_lc ?? 0);
            const invoicedRevenueLc = Number(p.invoiced_revenue_lc ?? 0);
            const costVarianceLc = plannedCost - totalActualCostLc;
            const budgetExecutionPct =
              plannedCost > 0 ? Number(((totalActualCostLc / plannedCost) * 100).toFixed(2)) : 0;
            const grossProfitLc = invoicedRevenueLc - totalActualCostLc;
            const grossMarginPct =
              invoicedRevenueLc > 0
                ? Number(((grossProfitLc / invoicedRevenueLc) * 100).toFixed(2))
                : 0;
            const roiPct =
              totalActualCostLc > 0
                ? Number(((grossProfitLc / totalActualCostLc) * 100).toFixed(2))
                : 0;
            const healthStatus =
              totalActualCostLc > plannedCost && plannedCost > 0
                ? 'OVER_BUDGET'
                : budgetExecutionPct >= 85
                  ? 'AT_RISK'
                  : 'ON_TRACK';

            return {
              projectId: pid,
              name: String(p.name),
              financialProjectCode: p.financial_project_code ? String(p.financial_project_code) : null,
              status: String(p.status),
              completionPct: Number(p.completion_pct ?? 0),
              plannedRevenueLc: plannedRev,
              plannedCostLc: plannedCost,
              plannedMarginLc: plannedMargin,
              purchasesCostLc,
              stockCostLc,
              laborHoursCostLc,
              productionCostLc,
              glCostLc,
              totalActualCostLc,
              openCommittedLc,
              invoicedRevenueLc,
              costVarianceLc,
              budgetExecutionPct,
              grossProfitLc,
              grossMarginPct,
              roiPct,
              healthStatus,
            };
          }),
        };
      }

      const pRes = await client.query(
        `SELECT * FROM prj_projects WHERE company_id = $1 AND is_subproject = FALSE ORDER BY project_id DESC`,
        [ctx.companyId]
      );
      return {
        reportKey,
        rows: pRes.rows.map((p) => {
          const evm = computeEvmMetrics({
            plannedCostLc: String(p.planned_cost_lc),
            actualTotalCostLc: String(p.actual_total_cost_lc),
            plannedRevenueLc: String(p.planned_revenue_lc),
            invoicedRevenueLc: String(p.invoiced_revenue_lc),
            completionPct: String(p.completion_pct),
            stages: [],
            decimals: 2,
          });
          return {
            projectId: Number(p.project_id),
            name: String(p.name),
            financialProjectCode: p.financial_project_code,
            status: String(p.status),
            completionPct: String(p.completion_pct),
            ...evm,
          };
        }),
      };
    });
  }
}
