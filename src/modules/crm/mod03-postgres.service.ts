import type { Pool, PoolClient } from 'pg';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import { readBootstrapSqlOrThrow } from '@/modules/shared/runtime-schema-guard';
import { validateParaguayPartnerIdentity } from '@/lib/paraguay-catalog-2026';
import {
  getMod02Pool,
  isoDate,
  withMod02CompanyTx,
  type Mod02Context,
} from '@/modules/finance/mod02-db';
import { Mod05SalesPgService } from '@/modules/sales/mod05-postgres.service';
import type { SalesDocHeaderSummaryDto, SalesLineInput } from '@/modules/sales/mod05-shared';
import { getMod01Service } from '@/modules/administration/mod01-http';
import {
  normalizeLeadDuplicateKeys,
  validateLeadQualificationInput,
  validateQuickLeadInput,
  type CrmBulkImportLeadRow,
  type CrmBusinessPartnerSummaryDto,
  type CrmContactPersonDto,
  type CrmDuplicateMatchDto,
  type CrmLeadFiscalMode,
  type CrmQualifyLeadInput,
  type CrmQuickLeadInput,
  type CrmTeamMemberDto,
} from './crm-standalone-domain';
import {
  addDaysIso,
  buildICalendarIcs,
  computeDaysDiff,
  computeOpportunityAmounts,
  generateRecurrenceSlots,
  Mod03ApiError,
  type CrmActivityDto,
  type CrmCampaignDto,
  type CrmCampaignRoiResultDto,
  type CrmOpportunityDto,
  type CrmRecurrenceInput,
  type CrmSetupCatalogsDto,
  type CrmTargetGroupDto,
} from './mod03-shared';

let mod03SchemaInitPromise: Promise<void> | null = null;

interface CompanyCurrencyCfg {
  localCurrency: string;
  systemCurrency: string;
  rateDisplayMode: string;
  decimalsAmounts: number;
  requireLostOppReason: boolean;
  syncPotentialFromLinkedDoc: boolean;
}

export class Mod03CrmPgService {
  private readonly pool: Pool;

  constructor(pool?: Pool) {
    this.pool = pool ?? getMod02Pool();
  }

  async ensureMod03SchemaInitialized(): Promise<void> {
    if (!mod03SchemaInitPromise) {
      mod03SchemaInitPromise = (async () => {
        const chk = await this.pool.query(
          `SELECT 1 FROM information_schema.tables
           WHERE table_schema = 'public' AND table_name = 'crm_opportunities'
           LIMIT 1`
        );
        if (chk.rows.length > 0) return;
        const ddl = readBootstrapSqlOrThrow(
          'prisma/erp_mod03_crm.sql',
          'tablas CRM (Mod 03)'
        );
        await this.pool.query(ddl);
      })().catch((err) => {
        mod03SchemaInitPromise = null;
        throw err;
      });
    }
    await mod03SchemaInitPromise;
  }

  private async getCompanyCfg(
    client: PoolClient,
    companyId: number
  ): Promise<CompanyCurrencyCfg> {
    const res = await client.query(
      `SELECT local_currency, system_currency, exchange_rate_display_mode,
              decimals_amounts, require_lost_opp_reason, sync_potential_from_linked_doc
       FROM adm_company_settings WHERE company_id = $1`,
      [companyId]
    );
    const r = res.rows[0];
    return {
      localCurrency: String(r?.local_currency ?? 'PYG').trim(),
      systemCurrency: String(r?.system_currency ?? 'USD').trim(),
      rateDisplayMode: String(r?.exchange_rate_display_mode ?? 'DIRECT'),
      decimalsAmounts: Number(r?.decimals_amounts ?? 2),
      requireLostOppReason: r?.require_lost_opp_reason ?? true,
      syncPotentialFromLinkedDoc: r?.sync_potential_from_linked_doc ?? true,
    };
  }

  private async resolveRate(
    client: PoolClient,
    companyId: number,
    currencyCode: string,
    localCurrency: string,
    refDate: string
  ): Promise<string> {
    const cur = currencyCode.trim().toUpperCase();
    const lc = localCurrency.trim().toUpperCase();
    if (cur === lc) return '1.00000000';

    const exact = await client.query(
      `SELECT rate FROM adm_exchange_rates
       WHERE company_id = $1 AND currency_code = $2 AND rate_date <= $3::DATE
       ORDER BY rate_date DESC LIMIT 1`,
      [companyId, cur, refDate]
    );
    if (exact.rows.length) return String(exact.rows[0].rate);

    const anyLatest = await client.query(
      `SELECT rate FROM adm_exchange_rates
       WHERE company_id = $1 AND currency_code = $2
       ORDER BY rate_date DESC LIMIT 1`,
      [companyId, cur]
    );
    if (anyLatest.rows.length) return String(anyLatest.rows[0].rate);

    if (cur === 'USD' && lc === 'PYG') return '7550.00000000';
    if (cur === 'EUR' && lc === 'PYG') return '8200.00000000';
    return '1.00000000';
  }

  private isOppVisibleInScope(
    ctx: Mod02Context,
    row: {
      created_by?: unknown;
      salesperson_id?: unknown;
      owner_employee_id?: unknown;
      branch_id?: unknown;
    }
  ): boolean {
    const scope = ctx.dataScope ?? 'COMPANY';
    if (scope === 'COMPANY') return true;
    if (scope === 'OWN') {
      return (
        Number(row.created_by) === ctx.userId ||
        Number(row.salesperson_id) === ctx.userId ||
        Number(row.owner_employee_id) === ctx.userId
      );
    }
    if (scope === 'BRANCH') {
      const allowed = ctx.allowedBranchIds ?? [];
      if (allowed.length === 0) return false;
      const bid =
        row.branch_id !== null && row.branch_id !== undefined
          ? Number(row.branch_id)
          : null;
      if (bid !== null) return allowed.includes(bid);
      return Number(row.created_by) === ctx.userId;
    }
    return false;
  }

  private assertOppInScope(
    ctx: Mod02Context,
    row: {
      created_by?: unknown;
      salesperson_id?: unknown;
      owner_employee_id?: unknown;
      branch_id?: unknown;
    }
  ): void {
    if (!this.isOppVisibleInScope(ctx, row)) {
      throw new Mod03ApiError(
        403,
        'CRM_SCOPE_FORBIDDEN',
        'No tenés permiso para operar esta oportunidad fuera de tu alcance asignado.'
      );
    }
  }

  private resolveEffectiveUserFilter(
    ctx: Mod02Context,
    requestedUserId: number | null | undefined,
    actionLabel = 'operar'
  ): number | null {
    if (requestedUserId === null || requestedUserId === undefined) return null;
    const clean = Number(requestedUserId);
    if (!Number.isInteger(clean) || clean <= 0) {
      throw new Mod03ApiError(400, 'CRM_INVALID_QUERY_PARAM', 'Identificador de usuario inválido.');
    }
    if ((ctx.dataScope ?? 'COMPANY') === 'OWN' && clean !== ctx.userId) {
      throw new Mod03ApiError(
        403,
        'CRM_SCOPE_FORBIDDEN',
        `No tenés permiso para ${actionLabel} registros de otro vendedor fuera de tu alcance.`
      );
    }
    return clean;
  }

  private isActivityVisibleInScope(
    ctx: Mod02Context,
    row: { assigned_user_id?: unknown; created_by?: unknown }
  ): boolean {
    const scope = ctx.dataScope ?? 'COMPANY';
    if (scope === 'COMPANY') return true;
    if (scope === 'OWN') {
      return (
        Number(row.assigned_user_id) === ctx.userId ||
        Number(row.created_by) === ctx.userId
      );
    }
    if (scope === 'BRANCH') {
      const allowed = ctx.allowedBranchIds ?? [];
      if (allowed.length === 0) return false;
      return (
        Number(row.assigned_user_id) === ctx.userId ||
        Number(row.created_by) === ctx.userId
      );
    }
    return false;
  }

  private assertActivityInScope(
    ctx: Mod02Context,
    row: { assigned_user_id?: unknown; created_by?: unknown }
  ): void {
    if (!this.isActivityVisibleInScope(ctx, row)) {
      throw new Mod03ApiError(
        403,
        'CRM_SCOPE_FORBIDDEN',
        'No tenés permiso para operar esta actividad fuera de tu alcance asignado.'
      );
    }
  }

  private async assertActivityInScopeInTx(
    client: PoolClient,
    ctx: Mod02Context,
    row: {
      assigned_user_id?: unknown;
      created_by?: unknown;
      linked_obj_type?: unknown;
      linked_doc_entry?: unknown;
    }
  ): Promise<void> {
    const scope = ctx.dataScope ?? 'COMPANY';
    if (scope === 'COMPANY') return;
    if (scope === 'BRANCH') {
      const allowed = ctx.allowedBranchIds ?? [];
      if (allowed.length === 0) {
        throw new Mod03ApiError(
          403,
          'CRM_SCOPE_FORBIDDEN',
          'No tenés sucursales asignadas para operar esta actividad.'
        );
      }
      if (
        Number(row.assigned_user_id) === ctx.userId ||
        Number(row.created_by) === ctx.userId
      ) {
        return;
      }
      if (Number(row.linked_obj_type) === 97 && row.linked_doc_entry) {
        const oppRes = await client.query(
          `SELECT branch_id FROM crm_opportunities WHERE company_id = $1 AND opp_id = $2`,
          [ctx.companyId, Number(row.linked_doc_entry)]
        );
        const oppBranch =
          oppRes.rows[0]?.branch_id !== null && oppRes.rows[0]?.branch_id !== undefined
            ? Number(oppRes.rows[0].branch_id)
            : null;
        if (oppBranch !== null && allowed.includes(oppBranch)) return;
      }
      throw new Mod03ApiError(
        403,
        'CRM_SCOPE_FORBIDDEN',
        'No tenés permiso para operar esta actividad fuera de tus sucursales asignadas.'
      );
    }
    this.assertActivityInScope(ctx, row);
  }

  async ensureCompanyCrmBootstrapped(ctx: Mod02Context): Promise<void> {
    await this.ensureMod03SchemaInitialized();

    const exists = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM crm_stage_definitions WHERE company_id = $1`,
        [ctx.companyId]
      );
      return Number(r.rows[0]?.cnt ?? 0) > 0;
    });

    if (exists) return;

    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      await client.query(
        `INSERT INTO crm_stage_definitions (company_id, stage_num, name, default_closing_pct, is_sales_stage, is_purchasing_stage)
         VALUES
           ($1, 1, 'Lead / Primer Contacto', 10.000000, TRUE, FALSE),
           ($1, 2, 'Relevamiento y Demo', 25.000000, TRUE, FALSE),
           ($1, 3, 'Propuesta Económica', 50.000000, TRUE, FALSE),
           ($1, 4, 'Negociación Comercial', 75.000000, TRUE, FALSE),
           ($1, 5, 'Cierre Formal', 90.000000, TRUE, FALSE),
           ($1, 101, 'Requerimiento de Compra', 20.000000, FALSE, TRUE),
           ($1, 102, 'Comparativa RFQ Proveedores', 50.000000, FALSE, TRUE),
           ($1, 103, 'Adjudicación / Orden', 85.000000, FALSE, TRUE)
         ON CONFLICT (company_id, stage_num) DO NOTHING`,
        [ctx.companyId]
      );

      await client.query(
        `INSERT INTO crm_info_sources (company_id, name)
         VALUES ($1, 'Web'), ($1, 'Referido'), ($1, 'Campaña Email'), ($1, 'Visita Comercial')
         ON CONFLICT (company_id, name) DO NOTHING`,
        [ctx.companyId]
      );

      await client.query(
        `INSERT INTO crm_interest_levels (company_id, name, sort_order)
         VALUES ($1, 'Muy Alto', 1), ($1, 'Alto', 2), ($1, 'Medio', 3), ($1, 'Bajo', 4)
         ON CONFLICT (company_id, name) DO NOTHING`,
        [ctx.companyId]
      );

      await client.query(
        `INSERT INTO crm_interest_ranges (company_id, name)
         VALUES ($1, 'Equipos Industriales'), ($1, 'Repuestos y Mantenimiento'), ($1, 'Consultoría Técnica')
         ON CONFLICT (company_id, name) DO NOTHING`,
        [ctx.companyId]
      );

      await client.query(
        `INSERT INTO crm_competitors (company_id, name, default_threat_lvl, memo)
         VALUES
           ($1, 'Distribuidora Competidora Norte S.A.', 'MEDIUM', 'Competidor regional tradicional'),
           ($1, 'Importadora Global S.R.L.', 'HIGH', 'Foco en precio bajo')
         ON CONFLICT (company_id, name) DO NOTHING`,
        [ctx.companyId]
      );

      await client.query(
        `INSERT INTO crm_partner_relationships (company_id, name)
         VALUES ($1, 'Integrador Técnico'), ($1, 'Distribuidor / Reseller'), ($1, 'Asesor Financiero')
         ON CONFLICT (company_id, name) DO NOTHING`,
        [ctx.companyId]
      );

      await client.query(
        `INSERT INTO crm_opportunity_reasons (company_id, name, applicable_status)
         VALUES
           ($1, 'Precio Competitivo', 'BOTH'),
           ($1, 'Funcionalidad y Calidad Superior', 'WON'),
           ($1, 'Plazo de Entrega', 'LOST'),
           ($1, 'Presupuesto Postergado', 'LOST')
         ON CONFLICT (company_id, name) DO NOTHING`,
        [ctx.companyId]
      );

      await client.query(
        `INSERT INTO crm_activity_types (company_id, name)
         VALUES ($1, 'Comercial'), ($1, 'Seguimiento'), ($1, 'Campaña'), ($1, 'Administrativa')
         ON CONFLICT (company_id, name) DO NOTHING`,
        [ctx.companyId]
      );

      const typeRes = await client.query(
        `SELECT act_type_id, name FROM crm_activity_types WHERE company_id = $1`,
        [ctx.companyId]
      );
      const firstTypeId = Number(typeRes.rows[0]?.act_type_id ?? 0);
      if (firstTypeId > 0) {
        await client.query(
          `INSERT INTO crm_activity_subjects (company_id, act_type_id, name)
           VALUES
             ($1, $2, 'Llamada de Calificación'),
             ($1, $2, 'Reunión Presentación Propuesta'),
             ($1, $2, 'Seguimiento Post-Cotización')
           ON CONFLICT (company_id, act_type_id, name) DO NOTHING`,
          [ctx.companyId, firstTypeId]
        );
      }

      await client.query(
        `INSERT INTO crm_activity_locations (company_id, name)
         VALUES ($1, 'Oficina Cliente'), ($1, 'Videollamada'), ($1, 'Casa Central Asunción')
         ON CONFLICT (company_id, name) DO NOTHING`,
        [ctx.companyId]
      );

      await client.query(
        `INSERT INTO crm_activity_statuses (company_id, name, is_closed_state)
         VALUES
           ($1, 'No Iniciada', FALSE),
           ($1, 'En Progreso', FALSE),
           ($1, 'Esperando Cliente', FALSE),
           ($1, 'Completada', TRUE)
         ON CONFLICT (company_id, name) DO NOTHING`,
        [ctx.companyId]
      );

      // Si es la empresa demo Grupo Industrial Sur S.A., sembrar oportunidades realistas
      const compRes = await client.query(
        `SELECT company_code FROM adm_companies WHERE company_id = $1`,
        [ctx.companyId]
      );
      if (String(compRes.rows[0]?.company_code ?? '') === 'GRUPO-IND-SUR-PY') {
        const oppCnt = await client.query(
          `SELECT COUNT(*)::INT AS cnt FROM crm_opportunities WHERE company_id = $1`,
          [ctx.companyId]
        );
        if (Number(oppCnt.rows[0]?.cnt ?? 0) === 0) {
          const cust = await client.query(
            `SELECT bp_id, bp_code, bp_name FROM bp_master
             WHERE company_id = $1 AND bp_type IN ('CUSTOMER', 'LEAD') ORDER BY bp_id ASC LIMIT 2`,
            [ctx.companyId]
          );
          const vend = await client.query(
            `SELECT bp_id, bp_code, bp_name FROM bp_master
             WHERE company_id = $1 AND bp_type = 'VENDOR' ORDER BY bp_id ASC LIMIT 1`,
            [ctx.companyId]
          );
          const salesStage = await client.query(
            `SELECT stage_def_id, default_closing_pct FROM crm_stage_definitions
             WHERE company_id = $1 AND is_sales_stage = TRUE ORDER BY stage_num ASC`,
            [ctx.companyId]
          );
          const purchStage = await client.query(
            `SELECT stage_def_id, default_closing_pct FROM crm_stage_definitions
             WHERE company_id = $1 AND is_purchasing_stage = TRUE ORDER BY stage_num ASC LIMIT 1`,
            [ctx.companyId]
          );

          if (cust.rows[0] && salesStage.rows[2]) {
            const c1 = cust.rows[0];
            const st1 = salesStage.rows[2]; // 50%
            await client.query(
              `INSERT INTO crm_opportunities (
                 company_id, opp_num, opp_type, name, bp_id, bp_code, bp_name,
                 salesperson_id, owner_employee_id, branch_id, start_date, predicted_closing_date,
                 predicted_closing_days, status, current_stage_line_num, current_stage_def_id,
                 closing_pct, currency_code, exchange_rate,
                 potential_amt_doc, potential_amt_lc, potential_amt_sc,
                 weighted_amt_doc, weighted_amt_lc, weighted_amt_sc,
                 gross_profit_pct, gross_profit_total_doc, gross_profit_total_lc,
                 remarks, created_by, updated_by
               ) VALUES (
                 $1, 1, 'SALES', 'Provisión Sistema de Bombeo Industrial Itaipú',
                 $2, $3, $4, $5, $5, $6, '2026-11-01', '2026-12-20', 49, 'OPEN', 0, $7,
                 50, 'PYG', 1, 180000000, 180000000, 23841.06, 90000000, 90000000, 11920.53,
                 32, 57600000, 57600000, 'Propuesta técnica entregada en planta', $5, $5
               ) ON CONFLICT (company_id, opp_num) DO NOTHING`,
              [ctx.companyId, c1.bp_id, c1.bp_code, c1.bp_name, ctx.userId, ctx.branchId ?? null, st1.stage_def_id]
            );
            const o1 = await client.query(
              `SELECT opp_id FROM crm_opportunities WHERE company_id = $1 AND opp_num = 1`,
              [ctx.companyId]
            );
            if (o1.rows[0]) {
              await client.query(
                `INSERT INTO crm_opportunity_stages (
                   opp_id, line_num, company_id, stage_def_id, start_date, closing_date,
                   stage_closing_pct, potential_amt_doc, potential_amt_lc, weighted_amt_doc, weighted_amt_lc, stage_status
                 ) VALUES ($1, 0, $2, $3, '2026-11-01', '2026-12-20', 50, 180000000, 180000000, 90000000, 90000000, 'OPEN')
                 ON CONFLICT DO NOTHING`,
                [o1.rows[0].opp_id, ctx.companyId, st1.stage_def_id]
              );
            }
          }

          if ((cust.rows[1] ?? cust.rows[0]) && salesStage.rows[3]) {
            const c2 = cust.rows[1] ?? cust.rows[0];
            const st2 = salesStage.rows[3]; // 75%
            await client.query(
              `INSERT INTO crm_opportunities (
                 company_id, opp_num, opp_type, name, bp_id, bp_code, bp_name,
                 salesperson_id, owner_employee_id, branch_id, start_date, predicted_closing_date,
                 predicted_closing_days, status, current_stage_line_num, current_stage_def_id,
                 closing_pct, currency_code, exchange_rate,
                 potential_amt_doc, potential_amt_lc, potential_amt_sc,
                 weighted_amt_doc, weighted_amt_lc, weighted_amt_sc,
                 gross_profit_pct, gross_profit_total_doc, gross_profit_total_lc,
                 remarks, created_by, updated_by
               ) VALUES (
                 $1, 2, 'SALES', 'Renovación Compresores Industriales USD',
                 $2, $3, $4, $5, $5, $6, '2026-11-10', '2027-01-15', 66, 'OPEN', 0, $7,
                 75, 'USD', 7550, 35000, 264250000, 35000, 26250, 198187500, 26250,
                 29, 10150, 76632500, 'Negociación de contrato anual multimoneda', $5, $5
               ) ON CONFLICT (company_id, opp_num) DO NOTHING`,
              [ctx.companyId, c2.bp_id, c2.bp_code, c2.bp_name, ctx.userId, ctx.branchId ?? null, st2.stage_def_id]
            );
            const o2 = await client.query(
              `SELECT opp_id FROM crm_opportunities WHERE company_id = $1 AND opp_num = 2`,
              [ctx.companyId]
            );
            if (o2.rows[0]) {
              await client.query(
                `INSERT INTO crm_opportunity_stages (
                   opp_id, line_num, company_id, stage_def_id, start_date, closing_date,
                   stage_closing_pct, potential_amt_doc, potential_amt_lc, weighted_amt_doc, weighted_amt_lc, stage_status
                 ) VALUES ($1, 0, $2, $3, '2026-11-10', '2027-01-15', 75, 35000, 264250000, 26250, 198187500, 'OPEN')
                 ON CONFLICT DO NOTHING`,
                [o2.rows[0].opp_id, ctx.companyId, st2.stage_def_id]
              );
            }
          }

          if (vend.rows[0] && purchStage.rows[0]) {
            const v1 = vend.rows[0];
            const ps = purchStage.rows[0];
            await client.query(
              `INSERT INTO crm_opportunities (
                 company_id, opp_num, opp_type, name, bp_id, bp_code, bp_name,
                 salesperson_id, owner_employee_id, branch_id, start_date, predicted_closing_date,
                 predicted_closing_days, status, current_stage_line_num, current_stage_def_id,
                 closing_pct, currency_code, exchange_rate,
                 potential_amt_doc, potential_amt_lc, potential_amt_sc,
                 weighted_amt_doc, weighted_amt_lc, weighted_amt_sc,
                 gross_profit_pct, gross_profit_total_doc, gross_profit_total_lc,
                 remarks, created_by, updated_by
               ) VALUES (
                 $1, 3, 'PURCHASING', 'Licitación Anual Válvulas e Insumos',
                 $2, $3, $4, $5, $5, $6, '2026-11-05', '2026-12-30', 55, 'OPEN', 0, $7,
                 20, 'PYG', 1, 95000000, 95000000, 12582.78, 19000000, 19000000, 2516.56,
                 0, 0, 0, 'Evaluando 3 cotizaciones RFQ de proveedores', $5, $5
               ) ON CONFLICT (company_id, opp_num) DO NOTHING`,
              [ctx.companyId, v1.bp_id, v1.bp_code, v1.bp_name, ctx.userId, ctx.branchId ?? null, ps.stage_def_id]
            );
            const o3 = await client.query(
              `SELECT opp_id FROM crm_opportunities WHERE company_id = $1 AND opp_num = 3`,
              [ctx.companyId]
            );
            if (o3.rows[0]) {
              await client.query(
                `INSERT INTO crm_opportunity_stages (
                   opp_id, line_num, company_id, stage_def_id, start_date, closing_date,
                   stage_closing_pct, potential_amt_doc, potential_amt_lc, weighted_amt_doc, weighted_amt_lc, stage_status
                 ) VALUES ($1, 0, $2, $3, '2026-11-05', '2026-12-30', 20, 95000000, 95000000, 19000000, 19000000, 'OPEN')
                 ON CONFLICT DO NOTHING`,
                [o3.rows[0].opp_id, ctx.companyId, ps.stage_def_id]
              );
            }
          }
        }
      }
    });
  }

  // --------------------------------------------------------------------------
  // 1. CATÁLOGOS DE DEFINICIONES CRM (SETUP)
  // --------------------------------------------------------------------------

  async listSetupCatalogs(ctx: Mod02Context): Promise<CrmSetupCatalogsDto> {
    await this.ensureCompanyCrmBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const stages = await client.query(
        `SELECT * FROM crm_stage_definitions WHERE company_id = $1 ORDER BY stage_num ASC`,
        [ctx.companyId]
      );
      const infoSources = await client.query(
        `SELECT * FROM crm_info_sources WHERE company_id = $1 ORDER BY source_id ASC`,
        [ctx.companyId]
      );
      const interestLevels = await client.query(
        `SELECT * FROM crm_interest_levels WHERE company_id = $1 ORDER BY sort_order ASC`,
        [ctx.companyId]
      );
      const interestRanges = await client.query(
        `SELECT * FROM crm_interest_ranges WHERE company_id = $1 ORDER BY interest_range_id ASC`,
        [ctx.companyId]
      );
      const competitors = await client.query(
        `SELECT * FROM crm_competitors WHERE company_id = $1 ORDER BY competitor_id ASC`,
        [ctx.companyId]
      );
      const relationships = await client.query(
        `SELECT * FROM crm_partner_relationships WHERE company_id = $1 ORDER BY relationship_id ASC`,
        [ctx.companyId]
      );
      const reasons = await client.query(
        `SELECT * FROM crm_opportunity_reasons WHERE company_id = $1 ORDER BY reason_id ASC`,
        [ctx.companyId]
      );
      const activityTypes = await client.query(
        `SELECT * FROM crm_activity_types WHERE company_id = $1 ORDER BY act_type_id ASC`,
        [ctx.companyId]
      );
      const activitySubjects = await client.query(
        `SELECT * FROM crm_activity_subjects WHERE company_id = $1 ORDER BY act_subject_id ASC`,
        [ctx.companyId]
      );
      const activityLocations = await client.query(
        `SELECT * FROM crm_activity_locations WHERE company_id = $1 ORDER BY location_id ASC`,
        [ctx.companyId]
      );
      const activityStatuses = await client.query(
        `SELECT * FROM crm_activity_statuses WHERE company_id = $1 ORDER BY status_id ASC`,
        [ctx.companyId]
      );

      return {
        stages: stages.rows.map((r) => ({
          stageDefId: Number(r.stage_def_id),
          stageNum: Number(r.stage_num),
          name: String(r.name),
          defaultClosingPct: String(r.default_closing_pct),
          isSalesStage: Boolean(r.is_sales_stage),
          isPurchasingStage: Boolean(r.is_purchasing_stage),
          isCancelled: Boolean(r.is_cancelled),
        })),
        infoSources: infoSources.rows.map((r) => ({
          sourceId: Number(r.source_id),
          name: String(r.name),
          isActive: Boolean(r.is_active),
        })),
        interestLevels: interestLevels.rows.map((r) => ({
          interestLevelId: Number(r.interest_level_id),
          name: String(r.name),
          sortOrder: Number(r.sort_order),
        })),
        interestRanges: interestRanges.rows.map((r) => ({
          interestRangeId: Number(r.interest_range_id),
          name: String(r.name),
          isActive: Boolean(r.is_active),
        })),
        competitors: competitors.rows.map((r) => ({
          competitorId: Number(r.competitor_id),
          name: String(r.name),
          defaultThreatLvl: r.default_threat_lvl,
          website: r.website ? String(r.website) : null,
          memo: r.memo ? String(r.memo) : null,
          isActive: Boolean(r.is_active),
        })),
        relationships: relationships.rows.map((r) => ({
          relationshipId: Number(r.relationship_id),
          name: String(r.name),
        })),
        reasons: reasons.rows.map((r) => ({
          reasonId: Number(r.reason_id),
          name: String(r.name),
          applicableStatus: r.applicable_status,
          isActive: Boolean(r.is_active),
        })),
        activityTypes: activityTypes.rows.map((r) => ({
          actTypeId: Number(r.act_type_id),
          name: String(r.name),
          isActive: Boolean(r.is_active),
        })),
        activitySubjects: activitySubjects.rows.map((r) => ({
          actSubjectId: Number(r.act_subject_id),
          actTypeId: Number(r.act_type_id),
          name: String(r.name),
          isActive: Boolean(r.is_active),
        })),
        activityLocations: activityLocations.rows.map((r) => ({
          locationId: Number(r.location_id),
          name: String(r.name),
        })),
        activityStatuses: activityStatuses.rows.map((r) => ({
          statusId: Number(r.status_id),
          name: String(r.name),
          isClosedState: Boolean(r.is_closed_state),
        })),
      };
    });
  }

  async createCatalogItem(
    ctx: Mod02Context,
    catalog: string,
    payload: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyCrmBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const name = String(payload.name ?? '').trim();
      if (!name) {
        throw new Mod03ApiError(400, 'CRM_CATALOG_NAME_REQUIRED', 'El nombre es obligatorio.');
      }
      switch (catalog) {
        case 'stages': {
          const r = await client.query(
            `INSERT INTO crm_stage_definitions
               (company_id, stage_num, name, default_closing_pct, is_sales_stage, is_purchasing_stage)
             VALUES ($1,$2,$3,$4,$5,$6)
             RETURNING *`,
            [
              ctx.companyId,
              Number(payload.stageNum ?? 99),
              name,
              String(payload.defaultClosingPct ?? '20'),
              payload.isSalesStage !== false,
              Boolean(payload.isPurchasingStage),
            ]
          );
          return r.rows[0];
        }
        case 'info-sources': {
          const r = await client.query(
            `INSERT INTO crm_info_sources (company_id, name) VALUES ($1,$2) RETURNING *`,
            [ctx.companyId, name]
          );
          return r.rows[0];
        }
        case 'interest-levels': {
          const r = await client.query(
            `INSERT INTO crm_interest_levels (company_id, name, sort_order) VALUES ($1,$2,$3) RETURNING *`,
            [ctx.companyId, name, Number(payload.sortOrder ?? 10)]
          );
          return r.rows[0];
        }
        case 'interest-ranges': {
          const r = await client.query(
            `INSERT INTO crm_interest_ranges (company_id, name) VALUES ($1,$2) RETURNING *`,
            [ctx.companyId, name]
          );
          return r.rows[0];
        }
        case 'competitors': {
          const r = await client.query(
            `INSERT INTO crm_competitors (company_id, name, default_threat_lvl, website, memo)
             VALUES ($1,$2,$3,$4,$5) RETURNING *`,
            [
              ctx.companyId,
              name,
              String(payload.defaultThreatLvl ?? 'MEDIUM'),
              payload.website ? String(payload.website) : null,
              payload.memo ? String(payload.memo) : null,
            ]
          );
          return r.rows[0];
        }
        case 'relationships': {
          const r = await client.query(
            `INSERT INTO crm_partner_relationships (company_id, name) VALUES ($1,$2) RETURNING *`,
            [ctx.companyId, name]
          );
          return r.rows[0];
        }
        case 'reasons':
        case 'opportunity-reasons': {
          const r = await client.query(
            `INSERT INTO crm_opportunity_reasons (company_id, name, applicable_status)
             VALUES ($1,$2,$3) RETURNING *`,
            [ctx.companyId, name, String(payload.applicableStatus ?? 'BOTH')]
          );
          return r.rows[0];
        }
        case 'activity-types':
        case 'activities-types': {
          const r = await client.query(
            `INSERT INTO crm_activity_types (company_id, name) VALUES ($1,$2) RETURNING *`,
            [ctx.companyId, name]
          );
          return r.rows[0];
        }
        case 'activity-subjects':
        case 'activities-subjects': {
          const r = await client.query(
            `INSERT INTO crm_activity_subjects (company_id, act_type_id, name)
             VALUES ($1,$2,$3) RETURNING *`,
            [ctx.companyId, Number(payload.actTypeId), name]
          );
          return r.rows[0];
        }
        case 'activity-locations':
        case 'activities-locations': {
          const r = await client.query(
            `INSERT INTO crm_activity_locations (company_id, name) VALUES ($1,$2) RETURNING *`,
            [ctx.companyId, name]
          );
          return r.rows[0];
        }
        case 'activity-statuses':
        case 'activities-statuses': {
          const r = await client.query(
            `INSERT INTO crm_activity_statuses (company_id, name, is_closed_state)
             VALUES ($1,$2,$3) RETURNING *`,
            [ctx.companyId, name, Boolean(payload.isClosedState)]
          );
          return r.rows[0];
        }
        default:
          throw new Mod03ApiError(404, 'CRM_CATALOG_NOT_FOUND', `Catálogo '${catalog}' no existe.`);
      }
    });
  }

  // --------------------------------------------------------------------------
  // 2. OPORTUNIDADES (VENTAS Y COMPRAS — OBJTYPE 97)
  // --------------------------------------------------------------------------

  private async hydrateOpportunity(
    client: PoolClient,
    row: Record<string, unknown>
  ): Promise<CrmOpportunityDto> {
    const oppId = Number(row.opp_id);
    const companyId = Number(row.company_id);

    const stagesRes = await client.query(
      `SELECT s.*, d.name AS stage_name
       FROM crm_opportunity_stages s
       JOIN crm_stage_definitions d ON d.stage_def_id = s.stage_def_id
       WHERE s.company_id = $1 AND s.opp_id = $2
       ORDER BY s.line_num ASC`,
      [companyId, oppId]
    );
    const partnersRes = await client.query(
      `SELECT p.*, r.name AS relationship_name
       FROM crm_opportunity_partners p
       JOIN crm_partner_relationships r ON r.relationship_id = p.relationship_id
       WHERE p.company_id = $1 AND p.opp_id = $2
       ORDER BY p.line_num ASC`,
      [companyId, oppId]
    );
    const compRes = await client.query(
      `SELECT c.*, cm.name AS competitor_name
       FROM crm_opportunity_competitors c
       JOIN crm_competitors cm ON cm.competitor_id = c.competitor_id
       WHERE c.company_id = $1 AND c.opp_id = $2
       ORDER BY c.line_num ASC`,
      [companyId, oppId]
    );
    const intRes = await client.query(
      `SELECT interest_range_id FROM crm_opportunity_interests
       WHERE company_id = $1 AND opp_id = $2`,
      [companyId, oppId]
    );
    const reasonRes = await client.query(
      `SELECT rl.*, rr.name AS reason_name
       FROM crm_opportunity_reasons_log rl
       JOIN crm_opportunity_reasons rr ON rr.reason_id = rl.reason_id
       WHERE rl.company_id = $1 AND rl.opp_id = $2`,
      [companyId, oppId]
    );
    const bpRes = await client.query(
      `SELECT bp_type FROM bp_master WHERE company_id = $1 AND bp_id = $2`,
      [companyId, Number(row.bp_id)]
    );

    return {
      oppId,
      companyId,
      oppNum: Number(row.opp_num),
      oppType: row.opp_type as 'SALES' | 'PURCHASING',
      name: String(row.name),
      bpId: Number(row.bp_id),
      bpCode: String(row.bp_code),
      bpName: String(row.bp_name),
      bpType: bpRes.rows[0]?.bp_type ? String(bpRes.rows[0].bp_type) : undefined,
      contactPersonId: row.contact_person_id !== null ? Number(row.contact_person_id) : null,
      channelBpId: row.channel_bp_id !== null ? Number(row.channel_bp_id) : null,
      territoryId: row.territory_id !== null ? Number(row.territory_id) : null,
      salespersonId: row.salesperson_id !== null ? Number(row.salesperson_id) : null,
      ownerEmployeeId: row.owner_employee_id !== null ? Number(row.owner_employee_id) : null,
      branchId: row.branch_id !== null ? Number(row.branch_id) : null,
      projectCode: row.project_code ? String(row.project_code) : null,
      infoSourceId: row.info_source_id !== null ? Number(row.info_source_id) : null,
      campaignId: row.campaign_id !== null ? Number(row.campaign_id) : null,
      techContactEmpId: row.tech_contact_emp_id !== null ? Number(row.tech_contact_emp_id) : null,
      startDate: isoDate(row.start_date),
      predictedClosingDate: isoDate(row.predicted_closing_date),
      predictedClosingDays:
        row.predicted_closing_days !== null ? Number(row.predicted_closing_days) : null,
      actualClosingDate: row.actual_closing_date ? isoDate(row.actual_closing_date) : null,
      status: row.status as 'OPEN' | 'WON' | 'LOST',
      currentStageLineNum: Number(row.current_stage_line_num),
      currentStageDefId: row.current_stage_def_id !== null ? Number(row.current_stage_def_id) : null,
      closingPct: String(row.closing_pct),
      interestLevelId: row.interest_level_id !== null ? Number(row.interest_level_id) : null,
      currencyCode: String(row.currency_code).trim(),
      exchangeRate: String(row.exchange_rate),
      potentialAmtDoc: String(row.potential_amt_doc),
      potentialAmtLc: String(row.potential_amt_lc),
      potentialAmtSc: String(row.potential_amt_sc),
      weightedAmtDoc: String(row.weighted_amt_doc),
      weightedAmtLc: String(row.weighted_amt_lc),
      weightedAmtSc: String(row.weighted_amt_sc),
      grossProfitPct: String(row.gross_profit_pct),
      grossProfitTotalDoc: String(row.gross_profit_total_doc),
      grossProfitTotalLc: String(row.gross_profit_total_lc),
      remarks: row.remarks ? String(row.remarks) : null,
      linkedFinalObjType: row.linked_final_obj_type !== null ? Number(row.linked_final_obj_type) : null,
      linkedFinalDocEntry:
        row.linked_final_doc_entry !== null ? Number(row.linked_final_doc_entry) : null,
      version: Number(row.version),
      stages: stagesRes.rows.map((s) => ({
        oppId,
        lineNum: Number(s.line_num),
        stageDefId: Number(s.stage_def_id),
        stageName: String(s.stage_name),
        startDate: isoDate(s.start_date),
        closingDate: isoDate(s.closing_date),
        salespersonId: s.salesperson_id !== null ? Number(s.salesperson_id) : null,
        ownerEmployeeId: s.owner_employee_id !== null ? Number(s.owner_employee_id) : null,
        stageClosingPct: String(s.stage_closing_pct),
        potentialAmtDoc: String(s.potential_amt_doc),
        potentialAmtLc: String(s.potential_amt_lc),
        weightedAmtDoc: String(s.weighted_amt_doc),
        weightedAmtLc: String(s.weighted_amt_lc),
        linkedObjType: s.linked_obj_type !== null ? Number(s.linked_obj_type) : null,
        linkedDocEntry: s.linked_doc_entry !== null ? Number(s.linked_doc_entry) : null,
        linkedDocNum: s.linked_doc_num !== null ? Number(s.linked_doc_num) : null,
        linkedDocChkClosed: Boolean(s.linked_doc_chk_closed),
        linkedDocCancelled: Boolean(s.linked_doc_cancelled),
        stageStatus: s.stage_status as 'OPEN' | 'CLOSED',
        remarks: s.remarks ? String(s.remarks) : null,
      })),
      partners: partnersRes.rows.map((p) => ({
        lineNum: Number(p.line_num),
        partnerBpId: p.partner_bp_id !== null ? Number(p.partner_bp_id) : null,
        partnerName: String(p.partner_name),
        relationshipId: Number(p.relationship_id),
        relationshipName: String(p.relationship_name),
        remarks: p.remarks ? String(p.remarks) : null,
      })),
      competitors: compRes.rows.map((c) => ({
        lineNum: Number(c.line_num),
        competitorId: Number(c.competitor_id),
        competitorName: String(c.competitor_name),
        threatLevel: c.threat_level,
        isWinner: Boolean(c.is_winner),
        remarks: c.remarks ? String(c.remarks) : null,
      })),
      interestRangeIds: intRes.rows.map((ir) => Number(ir.interest_range_id)),
      reasons: reasonRes.rows.map((rl) => ({
        reasonId: Number(rl.reason_id),
        reasonName: String(rl.reason_name),
        remarks: rl.remarks ? String(rl.remarks) : null,
      })),
    };
  }

  private async hydrateOpportunitiesBatchInTx(
    client: PoolClient,
    companyId: number,
    rows: Array<Record<string, unknown>>
  ): Promise<CrmOpportunityDto[]> {
    if (!rows.length) return [];
    if (rows.length === 1) {
      return [await this.hydrateOpportunity(client, rows[0])];
    }

    const oppIds = rows.map((r) => Number(r.opp_id));
    const bpIds = Array.from(new Set(rows.map((r) => Number(r.bp_id))));

    const [stagesRes, partnersRes, compRes, intRes, reasonRes, bpRes] =
      await Promise.all([
        client.query(
          `SELECT s.*, d.name AS stage_name
           FROM crm_opportunity_stages s
           JOIN crm_stage_definitions d ON d.stage_def_id = s.stage_def_id
           WHERE s.company_id = $1 AND s.opp_id = ANY($2::BIGINT[])
           ORDER BY s.opp_id DESC, s.line_num ASC`,
          [companyId, oppIds]
        ),
        client.query(
          `SELECT p.*, r.name AS relationship_name
           FROM crm_opportunity_partners p
           JOIN crm_partner_relationships r ON r.relationship_id = p.relationship_id
           WHERE p.company_id = $1 AND p.opp_id = ANY($2::BIGINT[])
           ORDER BY p.opp_id DESC, p.line_num ASC`,
          [companyId, oppIds]
        ),
        client.query(
          `SELECT c.*, cm.name AS competitor_name
           FROM crm_opportunity_competitors c
           JOIN crm_competitors cm ON cm.competitor_id = c.competitor_id
           WHERE c.company_id = $1 AND c.opp_id = ANY($2::BIGINT[])
           ORDER BY c.opp_id DESC, c.line_num ASC`,
          [companyId, oppIds]
        ),
        client.query(
          `SELECT opp_id, interest_range_id FROM crm_opportunity_interests
           WHERE company_id = $1 AND opp_id = ANY($2::BIGINT[])`,
          [companyId, oppIds]
        ),
        client.query(
          `SELECT rl.*, rr.name AS reason_name
           FROM crm_opportunity_reasons_log rl
           JOIN crm_opportunity_reasons rr ON rr.reason_id = rl.reason_id
           WHERE rl.company_id = $1 AND rl.opp_id = ANY($2::BIGINT[])`,
          [companyId, oppIds]
        ),
        client.query(
          `SELECT bp_id, bp_type FROM bp_master WHERE company_id = $1 AND bp_id = ANY($2::BIGINT[])`,
          [companyId, bpIds]
        ),
      ]);

    const groupByOpp = (src: Array<Record<string, unknown>>) => {
      const m = new Map<number, Array<Record<string, unknown>>>();
      for (const r of src) {
        const id = Number(r.opp_id);
        const arr = m.get(id) ?? [];
        arr.push(r);
        m.set(id, arr);
      }
      return m;
    };

    const stagesByOpp = groupByOpp(stagesRes.rows);
    const partnersByOpp = groupByOpp(partnersRes.rows);
    const compByOpp = groupByOpp(compRes.rows);
    const reasonByOpp = groupByOpp(reasonRes.rows);
    const intByOpp = new Map<number, number[]>();
    for (const ir of intRes.rows) {
      const id = Number(ir.opp_id);
      const arr = intByOpp.get(id) ?? [];
      arr.push(Number(ir.interest_range_id));
      intByOpp.set(id, arr);
    }
    const bpTypeById = new Map<number, string>(
      bpRes.rows.map((b) => [Number(b.bp_id), String(b.bp_type)])
    );

    return rows.map((row) => {
      const oppId = Number(row.opp_id);
      return {
        oppId,
        companyId,
        oppNum: Number(row.opp_num),
        oppType: row.opp_type as 'SALES' | 'PURCHASING',
        name: String(row.name),
        bpId: Number(row.bp_id),
        bpCode: String(row.bp_code),
        bpName: String(row.bp_name),
        bpType: bpTypeById.get(Number(row.bp_id)),
        contactPersonId: row.contact_person_id !== null ? Number(row.contact_person_id) : null,
        channelBpId: row.channel_bp_id !== null ? Number(row.channel_bp_id) : null,
        territoryId: row.territory_id !== null ? Number(row.territory_id) : null,
        salespersonId: row.salesperson_id !== null ? Number(row.salesperson_id) : null,
        ownerEmployeeId: row.owner_employee_id !== null ? Number(row.owner_employee_id) : null,
        branchId: row.branch_id !== null ? Number(row.branch_id) : null,
        projectCode: row.project_code ? String(row.project_code) : null,
        infoSourceId: row.info_source_id !== null ? Number(row.info_source_id) : null,
        campaignId: row.campaign_id !== null ? Number(row.campaign_id) : null,
        techContactEmpId: row.tech_contact_emp_id !== null ? Number(row.tech_contact_emp_id) : null,
        startDate: isoDate(row.start_date),
        predictedClosingDate: isoDate(row.predicted_closing_date),
        predictedClosingDays:
          row.predicted_closing_days !== null ? Number(row.predicted_closing_days) : null,
        actualClosingDate: row.actual_closing_date ? isoDate(row.actual_closing_date) : null,
        status: row.status as 'OPEN' | 'WON' | 'LOST',
        currentStageLineNum: Number(row.current_stage_line_num),
        currentStageDefId: row.current_stage_def_id !== null ? Number(row.current_stage_def_id) : null,
        closingPct: String(row.closing_pct),
        interestLevelId: row.interest_level_id !== null ? Number(row.interest_level_id) : null,
        currencyCode: String(row.currency_code).trim(),
        exchangeRate: String(row.exchange_rate),
        potentialAmtDoc: String(row.potential_amt_doc),
        potentialAmtLc: String(row.potential_amt_lc),
        potentialAmtSc: String(row.potential_amt_sc),
        weightedAmtDoc: String(row.weighted_amt_doc),
        weightedAmtLc: String(row.weighted_amt_lc),
        weightedAmtSc: String(row.weighted_amt_sc),
        grossProfitPct: String(row.gross_profit_pct),
        grossProfitTotalDoc: String(row.gross_profit_total_doc),
        grossProfitTotalLc: String(row.gross_profit_total_lc),
        remarks: row.remarks ? String(row.remarks) : null,
        linkedFinalObjType: row.linked_final_obj_type !== null ? Number(row.linked_final_obj_type) : null,
        linkedFinalDocEntry:
          row.linked_final_doc_entry !== null ? Number(row.linked_final_doc_entry) : null,
        version: Number(row.version),
        stages: (stagesByOpp.get(oppId) ?? []).map((s) => ({
          oppId,
          lineNum: Number(s.line_num),
          stageDefId: Number(s.stage_def_id),
          stageName: String(s.stage_name),
          startDate: isoDate(s.start_date),
          closingDate: isoDate(s.closing_date),
          salespersonId: s.salesperson_id !== null ? Number(s.salesperson_id) : null,
          ownerEmployeeId: s.owner_employee_id !== null ? Number(s.owner_employee_id) : null,
          stageClosingPct: String(s.stage_closing_pct),
          potentialAmtDoc: String(s.potential_amt_doc),
          potentialAmtLc: String(s.potential_amt_lc),
          weightedAmtDoc: String(s.weighted_amt_doc),
          weightedAmtLc: String(s.weighted_amt_lc),
          linkedObjType: s.linked_obj_type !== null ? Number(s.linked_obj_type) : null,
          linkedDocEntry: s.linked_doc_entry !== null ? Number(s.linked_doc_entry) : null,
          linkedDocNum: s.linked_doc_num !== null ? Number(s.linked_doc_num) : null,
          linkedDocChkClosed: Boolean(s.linked_doc_chk_closed),
          linkedDocCancelled: Boolean(s.linked_doc_cancelled),
          stageStatus: s.stage_status as 'OPEN' | 'CLOSED',
          remarks: s.remarks ? String(s.remarks) : null,
        })),
        partners: (partnersByOpp.get(oppId) ?? []).map((p) => ({
          lineNum: Number(p.line_num),
          partnerBpId: p.partner_bp_id !== null ? Number(p.partner_bp_id) : null,
          partnerName: String(p.partner_name),
          relationshipId: Number(p.relationship_id),
          relationshipName: String(p.relationship_name),
          remarks: p.remarks ? String(p.remarks) : null,
        })),
        competitors: (compByOpp.get(oppId) ?? []).map((c) => ({
          lineNum: Number(c.line_num),
          competitorId: Number(c.competitor_id),
          competitorName: String(c.competitor_name),
          threatLevel: c.threat_level as 'LOW' | 'MEDIUM' | 'HIGH',
          isWinner: Boolean(c.is_winner),
          remarks: c.remarks ? String(c.remarks) : null,
        })),
        interestRangeIds: intByOpp.get(oppId) ?? [],
        reasons: (reasonByOpp.get(oppId) ?? []).map((rl) => ({
          reasonId: Number(rl.reason_id),
          reasonName: String(rl.reason_name),
          remarks: rl.remarks ? String(rl.remarks) : null,
        })),
      };
    });
  }

  async listTeamMembers(ctx: Mod02Context): Promise<CrmTeamMemberDto[]> {
    const scope = ctx.dataScope ?? 'COMPANY';
    try {
      const users = await getMod01Service().listUsers({
        companyId: ctx.companyId,
        userId: ctx.userId,
        branchId: ctx.branchId ?? undefined,
      });
      if (users.length > 0) {
        return users
          .filter(
            (u) =>
              u.isActive &&
              !u.isLocked &&
              (u.membershipStatus ?? 'ACTIVE') === 'ACTIVE' &&
              (scope !== 'OWN' || u.userId === ctx.userId)
          )
          .map((u) => ({
            userId: u.userId,
            userCode: u.userCode,
            fullName: u.fullName || u.userCode,
            roleCode: u.roleCode ?? (u.isSuperuser ? 'OWNER_ADMIN' : 'SALES_REP'),
          }));
      }
    } catch {
      // Fallback a la base actual si Mod 01 no está inicializado en entorno aislado
    }
    try {
      return await withMod02CompanyTx(this.pool, ctx, async (client) => {
        const res = await client.query(
          `SELECT u.user_id, u.user_code, u.full_name,
                  COALESCE(to_jsonb(u)->>'role_code', CASE WHEN u.is_superuser THEN 'OWNER_ADMIN' ELSE 'SALES_REP' END) AS role_code
           FROM adm_users u
           WHERE u.company_id = $1
             AND COALESCE(u.is_active, TRUE) = TRUE
             AND COALESCE((to_jsonb(u)->>'is_locked')::BOOLEAN, FALSE) = FALSE
             AND COALESCE(to_jsonb(u)->>'membership_status', 'ACTIVE') = 'ACTIVE'
             AND ($2::VARCHAR <> 'OWN' OR u.user_id = $3)
           ORDER BY u.full_name ASC, u.user_id ASC
           LIMIT 100`,
          [ctx.companyId, scope, ctx.userId]
        );
        return res.rows.map((r) => ({
          userId: Number(r.user_id),
          userCode: String(r.user_code ?? `U-${r.user_id}`),
          fullName: String(r.full_name ?? r.user_code ?? `Usuario #${r.user_id}`),
          roleCode: String(r.role_code ?? 'SALES_REP'),
        }));
      });
    } catch {
      return [];
    }
  }

  async listOpportunities(
    ctx: Mod02Context,
    filters?: {
      oppType?: 'SALES' | 'PURCHASING';
      status?: 'OPEN' | 'WON' | 'LOST';
      salespersonId?: number;
      search?: string;
      limit?: number;
      offset?: number;
    }
  ): Promise<CrmOpportunityDto[]> {
    const paged = await this.listOpportunitiesPaged(ctx, {
      oppType: filters?.oppType,
      status: filters?.status,
      salespersonId: filters?.salespersonId,
      search: filters?.search,
      pageSize: filters?.limit ?? 100,
      page: filters?.offset
        ? Math.floor(filters.offset / Math.max(1, filters?.limit ?? 100)) + 1
        : 1,
    });
    return paged.opportunities;
  }

  async listOpportunitiesPaged(
    ctx: Mod02Context,
    filters?: {
      oppType?: 'SALES' | 'PURCHASING';
      status?: 'OPEN' | 'WON' | 'LOST';
      salespersonId?: number;
      search?: string;
      page?: number;
      pageSize?: number;
    }
  ): Promise<{
    opportunities: CrmOpportunityDto[];
    totalCount: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }> {
    await this.ensureCompanyCrmBootstrapped(ctx);
    const rawPageSize = Number(filters?.pageSize ?? 50);
    const rawPage = Number(filters?.page ?? 1);
    const pageSize = Math.min(Math.max(1, Number.isFinite(rawPageSize) ? Math.trunc(rawPageSize) : 50), 100);
    const page = Math.max(1, Number.isFinite(rawPage) ? Math.trunc(rawPage) : 1);
    const effSalespersonId = this.resolveEffectiveUserFilter(ctx, filters?.salespersonId, 'filtrar oportunidades');
    const searchTerm = filters?.search?.trim() ? `%${filters.search.trim()}%` : null;

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const scope = ctx.dataScope ?? 'COMPANY';
      const allowedBranches = ctx.allowedBranchIds ?? [];
      const baseParams = [
        ctx.companyId,
        filters?.oppType ?? null,
        filters?.status ?? null,
        scope,
        ctx.userId,
        allowedBranches,
        effSalespersonId,
        searchTerm,
      ];
      const whereClause = `
         WHERE company_id = $1
           AND ($2::VARCHAR IS NULL OR opp_type = $2)
           AND ($3::VARCHAR IS NULL OR status = $3)
           AND (
             $4::VARCHAR = 'COMPANY'
             OR ($4::VARCHAR = 'OWN' AND (created_by = $5 OR salesperson_id = $5 OR owner_employee_id = $5))
             OR ($4::VARCHAR = 'BRANCH' AND cardinality($6::BIGINT[]) > 0 AND (branch_id = ANY($6::BIGINT[]) OR (branch_id IS NULL AND created_by = $5)))
           )
           AND ($7::BIGINT IS NULL OR salesperson_id = $7)
           AND ($8::TEXT IS NULL OR name ILIKE $8 OR bp_name ILIKE $8 OR bp_code ILIKE $8 OR COALESCE(remarks, '') ILIKE $8)`;

      const countRes = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM crm_opportunities ${whereClause}`,
        baseParams
      );
      const totalCount = Number(countRes.rows[0]?.cnt ?? 0);
      const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
      const safePage = Math.min(page, totalPages);
      const safeOffset = (safePage - 1) * pageSize;

      const res = await client.query(
        `SELECT * FROM crm_opportunities
         ${whereClause}
         ORDER BY opp_id DESC
         LIMIT $9 OFFSET $10`,
        [...baseParams, pageSize, safeOffset]
      );
      const opportunities = await this.hydrateOpportunitiesBatchInTx(client, ctx.companyId, res.rows);
      return {
        opportunities,
        totalCount,
        page: safePage,
        pageSize,
        totalPages,
      };
    });
  }

  async getOpportunity(ctx: Mod02Context, oppId: number): Promise<CrmOpportunityDto> {
    await this.ensureCompanyCrmBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM crm_opportunities WHERE company_id = $1 AND opp_id = $2`,
        [ctx.companyId, oppId]
      );
      if (!res.rows.length) {
        throw new Mod03ApiError(404, 'CRM_OPP_NOT_FOUND', `Oportunidad #${oppId} no encontrada.`);
      }
      this.assertOppInScope(ctx, res.rows[0]);
      return this.hydrateOpportunity(client, res.rows[0]);
    });
  }

  async createOpportunity(
    ctx: Mod02Context,
    input: {
      oppType?: 'SALES' | 'PURCHASING';
      name: string;
      bpId?: number;
      bpCode?: string;
      contactPersonId?: number | null;
      channelBpId?: number | null;
      territoryId?: number | null;
      salespersonId?: number | null;
      ownerEmployeeId?: number | null;
      branchId?: number | null;
      projectCode?: string | null;
      infoSourceId?: number | null;
      campaignId?: number | null;
      startDate?: string;
      predictedClosingDate?: string;
      predictedClosingDays?: number;
      currencyCode?: string;
      exchangeRate?: string | number;
      potentialAmtDoc: string | number;
      grossProfitPct?: string | number;
      interestLevelId?: number | null;
      remarks?: string | null;
      initialStage?: {
        stageDefId?: number;
        closingPct?: string | number;
        closingDate?: string;
        remarks?: string;
      };
      interestRangeIds?: number[];
      competitors?: Array<{ competitorId: number; threatLevel?: 'LOW' | 'MEDIUM' | 'HIGH'; remarks?: string }>;
      partners?: Array<{ partnerBpId?: number | null; partnerName: string; relationshipId: number; remarks?: string }>;
    }
  ): Promise<CrmOpportunityDto> {
    await this.ensureCompanyCrmBootstrapped(ctx);

    const oppType = input.oppType ?? 'SALES';
    const effSalespersonId =
      this.resolveEffectiveUserFilter(ctx, input.salespersonId, 'asignar oportunidades') ?? ctx.userId;
    const effOwnerEmployeeId =
      this.resolveEffectiveUserFilter(ctx, input.ownerEmployeeId, 'asignar responsables') ?? ctx.userId;
    const oppId = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const cfg = await this.getCompanyCfg(client, ctx.companyId);

      // Resolver socio de negocio y validar tipo (SALES vs PURCHASING) + alcance
      const bpRes = await client.query(
        `SELECT bp_id, bp_code, bp_name, bp_type, created_by FROM bp_master
         WHERE company_id = $1 AND (($2::BIGINT IS NOT NULL AND bp_id = $2) OR ($3::VARCHAR IS NOT NULL AND bp_code = $3))
         LIMIT 1`,
        [ctx.companyId, input.bpId ?? null, input.bpCode ?? null]
      );
      if (!bpRes.rows.length) {
        throw new Mod03ApiError(404, 'CRM_BP_NOT_FOUND', 'Socio de negocio no encontrado.');
      }
      const bp = bpRes.rows[0];
      await this.assertBpVisibleInScopeInTx(client, ctx, Number(bp.bp_id), bp.created_by);
      const bpType = String(bp.bp_type).toUpperCase();

      if (oppType === 'SALES' && !['CUSTOMER', 'LEAD'].includes(bpType)) {
        throw new Mod03ApiError(
          422,
          'CRM_INVALID_BP_TYPE',
          `Una oportunidad de VENTAS requiere un socio CUSTOMER o LEAD (recibido ${bpType}).`
        );
      }
      if (oppType === 'PURCHASING' && bpType !== 'VENDOR') {
        throw new Mod03ApiError(
          422,
          'CRM_INVALID_BP_TYPE',
          `Una oportunidad de COMPRAS requiere un socio VENDOR (recibido ${bpType}).`
        );
      }

      // Resolver etapa inicial y validar compatibilidad SALES/PURCHASING
      let stageDefRow: Record<string, unknown> | undefined;
      if (input.initialStage?.stageDefId) {
        const sRes = await client.query(
          `SELECT * FROM crm_stage_definitions WHERE company_id = $1 AND stage_def_id = $2`,
          [ctx.companyId, input.initialStage.stageDefId]
        );
        stageDefRow = sRes.rows[0];
      } else {
        const sRes = await client.query(
          `SELECT * FROM crm_stage_definitions
           WHERE company_id = $1 AND ${oppType === 'SALES' ? 'is_sales_stage = TRUE' : 'is_purchasing_stage = TRUE'}
           ORDER BY stage_num ASC LIMIT 1`,
          [ctx.companyId]
        );
        stageDefRow = sRes.rows[0];
      }

      if (!stageDefRow) {
        throw new Mod03ApiError(422, 'CRM_STAGE_NOT_FOUND', 'Etapa inicial no encontrada.');
      }
      if (oppType === 'SALES' && !stageDefRow.is_sales_stage) {
        throw new Mod03ApiError(
          422,
          'CRM_INVALID_STAGE_FOR_TYPE',
          'La etapa seleccionada no es válida para oportunidades de Ventas.'
        );
      }
      if (oppType === 'PURCHASING' && !stageDefRow.is_purchasing_stage) {
        throw new Mod03ApiError(
          422,
          'CRM_INVALID_STAGE_FOR_TYPE',
          'La etapa seleccionada no es válida para oportunidades de Compras.'
        );
      }

      const startDate = (input.startDate ?? isoDate(new Date())).slice(0, 10);
      let predictedClosingDate = (
        input.predictedClosingDate ??
        addDaysIso(startDate, input.predictedClosingDays ?? 30)
      ).slice(0, 10);
      if (predictedClosingDate < startDate) {
        throw new Mod03ApiError(
          422,
          'CRM_INVALID_CLOSING_DATE',
          'La fecha prevista de cierre no puede ser anterior a la fecha de inicio.'
        );
      }
      const predictedClosingDays =
        input.predictedClosingDays ?? computeDaysDiff(startDate, predictedClosingDate);
      predictedClosingDate = addDaysIso(startDate, predictedClosingDays);

      const currencyCode = (input.currencyCode ?? cfg.localCurrency).trim().toUpperCase();
      const exRate =
        input.exchangeRate !== undefined
          ? String(input.exchangeRate)
          : await this.resolveRate(client, ctx.companyId, currencyCode, cfg.localCurrency, startDate);
      const sysRate = await this.resolveRate(
        client,
        ctx.companyId,
        cfg.systemCurrency,
        cfg.localCurrency,
        startDate
      );

      const closingPct =
        input.initialStage?.closingPct !== undefined
          ? String(input.initialStage.closingPct)
          : String(stageDefRow.default_closing_pct);

      const amts = computeOpportunityAmounts({
        potentialAmtDoc: input.potentialAmtDoc,
        closingPct,
        grossProfitPct: input.grossProfitPct ?? '0',
        currencyCode,
        localCurrency: cfg.localCurrency,
        systemCurrency: cfg.systemCurrency,
        exchangeRate: exRate,
        sysExchangeRate: sysRate,
        rateDisplayMode: cfg.rateDisplayMode,
        decimalsAmounts: cfg.decimalsAmounts,
      });

      const scope = ctx.dataScope ?? 'COMPANY';
      const allowedBranches = ctx.allowedBranchIds ?? [];
      let resolvedBranchId: number | null = input.branchId ?? ctx.branchId ?? null;
      if (scope === 'BRANCH') {
        if (allowedBranches.length === 0) {
          throw new Mod03ApiError(
            403,
            'CRM_SCOPE_FORBIDDEN',
            'No tenés sucursales asignadas para crear oportunidades.'
          );
        }
        if (resolvedBranchId === null) {
          resolvedBranchId = allowedBranches[0];
        } else if (!allowedBranches.includes(resolvedBranchId)) {
          throw new Mod03ApiError(
            403,
            'CRM_SCOPE_FORBIDDEN',
            'La sucursal indicada no pertenece a tu alcance asignado.'
          );
        }
      }

      const nextNumRes = await client.query(
        `SELECT COALESCE(MAX(opp_num), 0)::BIGINT + 1 AS next_num FROM crm_opportunities WHERE company_id = $1`,
        [ctx.companyId]
      );
      const oppNum = Number(nextNumRes.rows[0].next_num);

      const ins = await client.query(
        `INSERT INTO crm_opportunities (
           company_id, opp_num, opp_type, name, bp_id, bp_code, bp_name,
           contact_person_id, channel_bp_id, territory_id, salesperson_id, owner_employee_id,
           branch_id, project_code, info_source_id, campaign_id, start_date,
           predicted_closing_date, predicted_closing_days, status, current_stage_line_num,
           current_stage_def_id, closing_pct, interest_level_id, currency_code, exchange_rate,
           potential_amt_doc, potential_amt_lc, potential_amt_sc,
           weighted_amt_doc, weighted_amt_lc, weighted_amt_sc,
           gross_profit_pct, gross_profit_total_doc, gross_profit_total_lc,
           remarks, created_by, updated_by
         ) VALUES (
           $1,$2,$3,$4,$5,$6,$7,
           $8,$9,$10,$11,$12,
           $13,$14,$15,$16,$17,
           $18,$19,'OPEN',0,
           $20,$21,$22,$23,$24,
           $25,$26,$27,
           $28,$29,$30,
           $31,$32,$33,
           $34,$35,$35
         )
         RETURNING opp_id`,
        [
          ctx.companyId,
          oppNum,
          oppType,
          input.name.trim(),
          Number(bp.bp_id),
          String(bp.bp_code),
          String(bp.bp_name),
          input.contactPersonId ?? null,
          input.channelBpId ?? null,
          input.territoryId ?? null,
          effSalespersonId,
          effOwnerEmployeeId,
          resolvedBranchId,
          input.projectCode ?? null,
          input.infoSourceId ?? null,
          input.campaignId ?? null,
          startDate,
          predictedClosingDate,
          predictedClosingDays,
          Number(stageDefRow.stage_def_id),
          closingPct,
          input.interestLevelId ?? null,
          currencyCode,
          exRate,
          amts.potentialAmtDoc,
          amts.potentialAmtLc,
          amts.potentialAmtSc,
          amts.weightedAmtDoc,
          amts.weightedAmtLc,
          amts.weightedAmtSc,
          String(input.grossProfitPct ?? '0'),
          amts.grossProfitTotalDoc,
          amts.grossProfitTotalLc,
          input.remarks ?? null,
          ctx.userId,
        ]
      );
      const newOppId = Number(ins.rows[0].opp_id);

      const stageClosingDate = (input.initialStage?.closingDate ?? predictedClosingDate).slice(0, 10);
      await client.query(
        `INSERT INTO crm_opportunity_stages (
           opp_id, line_num, company_id, stage_def_id, start_date, closing_date,
           salesperson_id, owner_employee_id, stage_closing_pct,
           potential_amt_doc, potential_amt_lc, weighted_amt_doc, weighted_amt_lc,
           stage_status, remarks
         ) VALUES ($1,0,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'OPEN',$13)`,
        [
          newOppId,
          ctx.companyId,
          Number(stageDefRow.stage_def_id),
          startDate,
          stageClosingDate,
          effSalespersonId,
          effOwnerEmployeeId,
          closingPct,
          amts.potentialAmtDoc,
          amts.potentialAmtLc,
          amts.weightedAmtDoc,
          amts.weightedAmtLc,
          input.initialStage?.remarks ?? null,
        ]
      );

      for (let i = 0; i < (input.interestRangeIds ?? []).length; i += 1) {
        await client.query(
          `INSERT INTO crm_opportunity_interests (opp_id, interest_range_id, company_id, is_primary)
           VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
          [newOppId, input.interestRangeIds![i], ctx.companyId, i === 0]
        );
      }

      for (let i = 0; i < (input.competitors ?? []).length; i += 1) {
        const comp = input.competitors![i];
        await client.query(
          `INSERT INTO crm_opportunity_competitors (opp_id, line_num, company_id, competitor_id, threat_level, is_winner, remarks)
           VALUES ($1,$2,$3,$4,$5,FALSE,$6)`,
          [
            newOppId,
            i,
            ctx.companyId,
            comp.competitorId,
            comp.threatLevel ?? 'MEDIUM',
            comp.remarks ?? null,
          ]
        );
      }

      for (let i = 0; i < (input.partners ?? []).length; i += 1) {
        const p = input.partners![i];
        await client.query(
          `INSERT INTO crm_opportunity_partners (opp_id, line_num, company_id, partner_bp_id, partner_name, relationship_id, remarks)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [
            newOppId,
            i,
            ctx.companyId,
            p.partnerBpId ?? null,
            p.partnerName,
            p.relationshipId,
            p.remarks ?? null,
          ]
        );
      }

      return newOppId;
    });

    return this.getOpportunity(ctx, oppId);
  }

  async updateOpportunity(
    ctx: Mod02Context,
    oppId: number,
    input: {
      name?: string;
      bpId?: number;
      predictedClosingDate?: string;
      predictedClosingDays?: number;
      potentialAmtDoc?: string | number;
      currencyCode?: string;
      exchangeRate?: string;
      closingPct?: string | number;
      grossProfitPct?: string | number;
      interestLevelId?: number | null;
      infoSourceId?: number | null;
      channelBpId?: number | null;
      salespersonId?: number | null;
      projectCode?: string | null;
      campaignId?: number | null;
      interestRangeIds?: number[];
      remarks?: string | null;
      expectedVersion?: number;
    }
  ): Promise<CrmOpportunityDto> {
    await this.ensureCompanyCrmBootstrapped(ctx);
    const effSalespersonId =
      input.salespersonId !== undefined
        ? this.resolveEffectiveUserFilter(ctx, input.salespersonId, 'reasignar oportunidades')
        : null;
    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM crm_opportunities WHERE company_id = $1 AND opp_id = $2 FOR UPDATE`,
        [ctx.companyId, oppId]
      );
      if (!res.rows.length) {
        throw new Mod03ApiError(404, 'CRM_OPP_NOT_FOUND', `Oportunidad #${oppId} no encontrada.`);
      }
      const cur = res.rows[0];
      this.assertOppInScope(ctx, cur);
      if (input.expectedVersion !== undefined && Number(cur.version) !== input.expectedVersion) {
        throw new Mod03ApiError(409, 'CRM_VERSION_CONFLICT', 'Versión de oportunidad desactualizada.');
      }

      let nextBpId = Number(cur.bp_id);
      let nextBpCode = String(cur.bp_code);
      let nextBpName = String(cur.bp_name);
      if (input.bpId !== undefined && Number(input.bpId) !== Number(cur.bp_id)) {
        const linked = await client.query(
          `SELECT COUNT(*)::INT AS cnt FROM crm_opportunity_stages
           WHERE company_id = $1 AND opp_id = $2 AND linked_doc_entry IS NOT NULL`,
          [ctx.companyId, oppId]
        );
        if (Number(linked.rows[0]?.cnt ?? 0) > 0) {
          throw new Mod03ApiError(
            409,
            'CRM_BP_LOCKED_WITH_LINKED_DOCS',
            'No se puede cambiar el Socio de Negocio cuando ya existen documentos vinculados.'
          );
        }
        const bpRes = await client.query(
          `SELECT bp_id, bp_code, bp_name, bp_type, created_by FROM bp_master WHERE company_id = $1 AND bp_id = $2 LIMIT 1`,
          [ctx.companyId, Number(input.bpId)]
        );
        if (!bpRes.rows.length) {
          throw new Mod03ApiError(404, 'CRM_BP_NOT_FOUND', 'Socio de Negocio no encontrado.');
        }
        const targetBp = bpRes.rows[0];
        await this.assertBpVisibleInScopeInTx(client, ctx, Number(targetBp.bp_id), targetBp.created_by);
        const targetBpType = String(targetBp.bp_type ?? '').toUpperCase();
        if (String(cur.opp_type) === 'SALES' && !['CUSTOMER', 'LEAD'].includes(targetBpType)) {
          throw new Mod03ApiError(
            422,
            'CRM_INVALID_BP_TYPE',
            'Las oportunidades de venta solo admiten Clientes o Prospectos (no Proveedores).'
          );
        }
        if (String(cur.opp_type) === 'PURCHASING' && targetBpType !== 'VENDOR') {
          throw new Mod03ApiError(
            422,
            'CRM_INVALID_BP_TYPE',
            'Las oportunidades de compra requieren un Proveedor.'
          );
        }
        nextBpId = Number(targetBp.bp_id);
        nextBpCode = String(targetBp.bp_code);
        nextBpName = String(targetBp.bp_name);
      }

      const cfg = await this.getCompanyCfg(client, ctx.companyId);
      const startDate = isoDate(cur.start_date);
      let nextClosingDate = input.predictedClosingDate ?? isoDate(cur.predicted_closing_date);
      let nextDays = input.predictedClosingDays ?? Number(cur.predicted_closing_days ?? 30);
      if (input.predictedClosingDays !== undefined && !input.predictedClosingDate) {
        nextClosingDate = addDaysIso(startDate, input.predictedClosingDays);
      } else if (input.predictedClosingDate) {
        nextDays = computeDaysDiff(startDate, input.predictedClosingDate);
      }

      const curCurrency = String(cur.currency_code ?? cfg.localCurrency).trim().toUpperCase();
      const nextCurrency = input.currencyCode
        ? input.currencyCode.trim().toUpperCase()
        : curCurrency;
      let nextExchangeRate = String(cur.exchange_rate ?? '1');
      if (input.exchangeRate !== undefined && String(input.exchangeRate).trim() !== '') {
        nextExchangeRate = String(input.exchangeRate).trim();
      } else if (nextCurrency !== curCurrency) {
        nextExchangeRate = await this.resolveRate(
          client,
          ctx.companyId,
          nextCurrency,
          cfg.localCurrency,
          startDate
        );
      }

      const sysRate = await this.resolveRate(
        client,
        ctx.companyId,
        cfg.systemCurrency,
        cfg.localCurrency,
        startDate
      );
      const potDoc = input.potentialAmtDoc ?? cur.potential_amt_doc;
      const closingPct = input.closingPct ?? cur.closing_pct;
      const gpPct = input.grossProfitPct ?? cur.gross_profit_pct;
      const amts = computeOpportunityAmounts({
        potentialAmtDoc: potDoc,
        closingPct: String(closingPct),
        grossProfitPct: String(gpPct),
        currencyCode: nextCurrency,
        localCurrency: cfg.localCurrency,
        systemCurrency: cfg.systemCurrency,
        exchangeRate: nextExchangeRate,
        sysExchangeRate: sysRate,
        rateDisplayMode: cfg.rateDisplayMode,
        decimalsAmounts: cfg.decimalsAmounts,
      });

      await client.query(
        `UPDATE crm_opportunities
         SET name = COALESCE($3, name),
             predicted_closing_date = $4,
             predicted_closing_days = $5,
             closing_pct = $6,
             potential_amt_doc = $7,
             potential_amt_lc = $8,
             potential_amt_sc = $9,
             weighted_amt_doc = $10,
             weighted_amt_lc = $11,
             weighted_amt_sc = $12,
             gross_profit_pct = $13,
             gross_profit_total_doc = $14,
             gross_profit_total_lc = $15,
             interest_level_id = CASE WHEN $16::BOOLEAN THEN $17 ELSE interest_level_id END,
             info_source_id = CASE WHEN $18::BOOLEAN THEN $19 ELSE info_source_id END,
             channel_bp_id = CASE WHEN $20::BOOLEAN THEN $21 ELSE channel_bp_id END,
             project_code = CASE WHEN $22::BOOLEAN THEN $23 ELSE project_code END,
             campaign_id = CASE WHEN $24::BOOLEAN THEN $25 ELSE campaign_id END,
             remarks = COALESCE($26, remarks),
             updated_at = NOW(),
             updated_by = $27,
             currency_code = $28,
             exchange_rate = $29,
             salesperson_id = CASE WHEN $30::BOOLEAN THEN $31 ELSE salesperson_id END,
             bp_id = $32,
             bp_code = $33,
             bp_name = $34,
             version = version + 1
         WHERE company_id = $1 AND opp_id = $2`,
        [
          ctx.companyId,
          oppId,
          input.name ?? null,
          nextClosingDate,
          nextDays,
          String(closingPct),
          amts.potentialAmtDoc,
          amts.potentialAmtLc,
          amts.potentialAmtSc,
          amts.weightedAmtDoc,
          amts.weightedAmtLc,
          amts.weightedAmtSc,
          String(gpPct),
          amts.grossProfitTotalDoc,
          amts.grossProfitTotalLc,
          input.interestLevelId !== undefined,
          input.interestLevelId ?? null,
          input.infoSourceId !== undefined,
          input.infoSourceId ?? null,
          input.channelBpId !== undefined,
          input.channelBpId ?? null,
          input.projectCode !== undefined,
          input.projectCode ?? null,
          input.campaignId !== undefined,
          input.campaignId ?? null,
          input.remarks ?? null,
          ctx.userId,
          nextCurrency,
          nextExchangeRate,
          input.salespersonId !== undefined,
          effSalespersonId,
          nextBpId,
          nextBpCode,
          nextBpName,
        ]
      );

      if (input.interestRangeIds !== undefined) {
        await client.query(
          `DELETE FROM crm_opportunity_interests WHERE company_id = $1 AND opp_id = $2`,
          [ctx.companyId, oppId]
        );
        for (let i = 0; i < input.interestRangeIds.length; i += 1) {
          await client.query(
            `INSERT INTO crm_opportunity_interests (opp_id, interest_range_id, company_id, is_primary)
             VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
            [oppId, input.interestRangeIds[i], ctx.companyId, i === 0]
          );
        }
      }
    });
    return this.getOpportunity(ctx, oppId);
  }

  async advanceOpportunityStage(
    ctx: Mod02Context,
    oppId: number,
    input: {
      stageDefId: number;
      closingPct?: string | number;
      startDate?: string;
      closingDate?: string;
      potentialAmtDoc?: string | number;
      remarks?: string;
      expectedVersion?: number;
    }
  ): Promise<CrmOpportunityDto> {
    await this.ensureCompanyCrmBootstrapped(ctx);

    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const oppRes = await client.query(
        `SELECT * FROM crm_opportunities WHERE company_id = $1 AND opp_id = $2`,
        [ctx.companyId, oppId]
      );
      if (!oppRes.rows.length) {
        throw new Mod03ApiError(404, 'CRM_OPP_NOT_FOUND', `Oportunidad #${oppId} no encontrada.`);
      }
      const cur = oppRes.rows[0];
      this.assertOppInScope(ctx, cur);
      if (String(cur.status) !== 'OPEN') {
        throw new Mod03ApiError(
          422,
          'CRM_OPPORTUNITY_NOT_OPEN',
          'No se puede avanzar de etapa una oportunidad cerrada.'
        );
      }

      const stageDefRes = await client.query(
        `SELECT * FROM crm_stage_definitions WHERE company_id = $1 AND stage_def_id = $2`,
        [ctx.companyId, input.stageDefId]
      );
      if (!stageDefRes.rows.length) {
        throw new Mod03ApiError(404, 'CRM_STAGE_NOT_FOUND', 'Etapa de destino no encontrada.');
      }
      const stageDef = stageDefRes.rows[0];
      if (cur.opp_type === 'SALES' && !stageDef.is_sales_stage) {
        throw new Mod03ApiError(422, 'CRM_INVALID_STAGE_FOR_TYPE', 'Etapa inválida para Ventas.');
      }
      if (cur.opp_type === 'PURCHASING' && !stageDef.is_purchasing_stage) {
        throw new Mod03ApiError(422, 'CRM_INVALID_STAGE_FOR_TYPE', 'Etapa inválida para Compras.');
      }

      const cfg = await this.getCompanyCfg(client, ctx.companyId);
      const startDate = (input.startDate ?? isoDate(new Date())).slice(0, 10);
      const stageClosingDate = (
        input.closingDate ?? isoDate(cur.predicted_closing_date)
      ).slice(0, 10);
      const closingPct =
        input.closingPct !== undefined
          ? String(input.closingPct)
          : String(stageDef.default_closing_pct);
      const potDoc = input.potentialAmtDoc ?? cur.potential_amt_doc;

      const sysRate = await this.resolveRate(
        client,
        ctx.companyId,
        cfg.systemCurrency,
        cfg.localCurrency,
        isoDate(cur.start_date)
      );
      const amts = computeOpportunityAmounts({
        potentialAmtDoc: potDoc,
        closingPct,
        grossProfitPct: String(cur.gross_profit_pct),
        currencyCode: String(cur.currency_code),
        localCurrency: cfg.localCurrency,
        systemCurrency: cfg.systemCurrency,
        exchangeRate: String(cur.exchange_rate),
        sysExchangeRate: sysRate,
        rateDisplayMode: cfg.rateDisplayMode,
        decimalsAmounts: cfg.decimalsAmounts,
      });

      const expectedVer = input.expectedVersion ?? Number(cur.version);
      const maxLineRes = await client.query(
        `SELECT COALESCE(MAX(line_num), -1)::INT + 1 AS next_line
         FROM crm_opportunity_stages WHERE company_id = $1 AND opp_id = $2`,
        [ctx.companyId, oppId]
      );
      const nextLineNum = Number(maxLineRes.rows[0].next_line);

      // Optimistic Locking atómico contra concurrencia en avance de etapa
      const upd = await client.query(
        `UPDATE crm_opportunities
         SET version = version + 1,
             current_stage_line_num = $4,
             current_stage_def_id = $5,
             closing_pct = $6,
             potential_amt_doc = $7,
             potential_amt_lc = $8,
             potential_amt_sc = $9,
             weighted_amt_doc = $10,
             weighted_amt_lc = $11,
             weighted_amt_sc = $12,
             updated_at = NOW(),
             updated_by = $13
         WHERE company_id = $1 AND opp_id = $2 AND version = $3 AND status = 'OPEN'
         RETURNING opp_id`,
        [
          ctx.companyId,
          oppId,
          expectedVer,
          nextLineNum,
          Number(stageDef.stage_def_id),
          closingPct,
          amts.potentialAmtDoc,
          amts.potentialAmtLc,
          amts.potentialAmtSc,
          amts.weightedAmtDoc,
          amts.weightedAmtLc,
          amts.weightedAmtSc,
          ctx.userId,
        ]
      );
      if (!upd.rows.length) {
        throw new Mod03ApiError(
          409,
          'CRM_STAGE_CONCURRENCY_CONFLICT',
          `Conflicto de concurrencia optimista (versión esperada ${expectedVer} ya modificada).`
        );
      }

      // Cerrar etapa(s) abierta(s) previa(s)
      await client.query(
        `UPDATE crm_opportunity_stages
         SET stage_status = 'CLOSED', closing_date = $3
         WHERE company_id = $1 AND opp_id = $2 AND stage_status = 'OPEN'`,
        [ctx.companyId, oppId, startDate]
      );

      await client.query(
        `INSERT INTO crm_opportunity_stages (
           opp_id, line_num, company_id, stage_def_id, start_date, closing_date,
           salesperson_id, owner_employee_id, stage_closing_pct,
           potential_amt_doc, potential_amt_lc, weighted_amt_doc, weighted_amt_lc,
           stage_status, remarks
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'OPEN',$14)`,
        [
          oppId,
          nextLineNum,
          ctx.companyId,
          Number(stageDef.stage_def_id),
          startDate,
          stageClosingDate,
          cur.salesperson_id,
          cur.owner_employee_id,
          closingPct,
          amts.potentialAmtDoc,
          amts.potentialAmtLc,
          amts.weightedAmtDoc,
          amts.weightedAmtLc,
          input.remarks ?? null,
        ]
      );
    });

    return this.getOpportunity(ctx, oppId);
  }

  async linkDocumentToStage(
    ctx: Mod02Context,
    oppId: number,
    input: {
      stageLineNum?: number;
      objType: number;
      docEntry: number;
      docNum?: number;
      docSubtotalDoc?: string | number;
      autoCloseWon?: boolean;
    }
  ): Promise<CrmOpportunityDto> {
    await this.ensureCompanyCrmBootstrapped(ctx);

    let shouldAutoClose = false;
    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const oppRes = await client.query(
        `SELECT * FROM crm_opportunities WHERE company_id = $1 AND opp_id = $2 FOR UPDATE`,
        [ctx.companyId, oppId]
      );
      if (!oppRes.rows.length) {
        throw new Mod03ApiError(404, 'CRM_OPP_NOT_FOUND', `Oportunidad #${oppId} no encontrada.`);
      }
      const cur = oppRes.rows[0];
      this.assertOppInScope(ctx, cur);
      const allowedDocs =
        cur.opp_type === 'SALES' ? [23, 17, 15, 13] : [540000006, 22, 20, 18];
      if (!allowedDocs.includes(input.objType)) {
        throw new Mod03ApiError(
          422,
          'CRM_INVALID_LINKED_DOC_TYPE',
          `El tipo de documento ${input.objType} no corresponde a oportunidad ${cur.opp_type}.`
        );
      }

      const lineNum = input.stageLineNum ?? Number(cur.current_stage_line_num);
      const cfg = await this.getCompanyCfg(client, ctx.companyId);
      const autoClose = Boolean(input.autoCloseWon) && [17, 13, 22, 18].includes(input.objType);

      await client.query(
        `UPDATE crm_opportunity_stages
         SET linked_obj_type = $4,
             linked_doc_entry = $5,
             linked_doc_num = $6,
             linked_doc_chk_closed = $7
         WHERE company_id = $1 AND opp_id = $2 AND line_num = $3`,
        [
          ctx.companyId,
          oppId,
          lineNum,
          input.objType,
          input.docEntry,
          input.docNum ?? input.docEntry,
          autoClose,
        ]
      );

      if (input.docSubtotalDoc !== undefined && cfg.syncPotentialFromLinkedDoc) {
        const sysRate = await this.resolveRate(
          client,
          ctx.companyId,
          cfg.systemCurrency,
          cfg.localCurrency,
          isoDate(cur.start_date)
        );
        const amts = computeOpportunityAmounts({
          potentialAmtDoc: input.docSubtotalDoc,
          closingPct: String(cur.closing_pct),
          grossProfitPct: String(cur.gross_profit_pct),
          currencyCode: String(cur.currency_code),
          localCurrency: cfg.localCurrency,
          systemCurrency: cfg.systemCurrency,
          exchangeRate: String(cur.exchange_rate),
          sysExchangeRate: sysRate,
          rateDisplayMode: cfg.rateDisplayMode,
          decimalsAmounts: cfg.decimalsAmounts,
        });
        await client.query(
          `UPDATE crm_opportunities
           SET potential_amt_doc = $3, potential_amt_lc = $4, potential_amt_sc = $5,
               weighted_amt_doc = $6, weighted_amt_lc = $7, weighted_amt_sc = $8,
               updated_at = NOW(), updated_by = $9, version = version + 1
           WHERE company_id = $1 AND opp_id = $2`,
          [
            ctx.companyId,
            oppId,
            amts.potentialAmtDoc,
            amts.potentialAmtLc,
            amts.potentialAmtSc,
            amts.weightedAmtDoc,
            amts.weightedAmtLc,
            amts.weightedAmtSc,
            ctx.userId,
          ]
        );
      }

      if (autoClose && String(cur.status) === 'OPEN') {
        shouldAutoClose = true;
      }
    });

    if (shouldAutoClose) {
      return this.closeOpportunity(ctx, oppId, {
        status: 'WON',
        linkedFinalObjType: input.objType,
        linkedFinalDocEntry: input.docEntry,
      });
    }

    return this.getOpportunity(ctx, oppId);
  }

  async closeOpportunity(
    ctx: Mod02Context,
    oppId: number,
    input: {
      status: 'WON' | 'LOST';
      closingDate?: string;
      reasonIds?: number[];
      winnerCompetitorId?: number | null;
      linkedFinalObjType?: number | null;
      linkedFinalDocEntry?: number | null;
      remarks?: string;
    }
  ): Promise<CrmOpportunityDto> {
    await this.ensureCompanyCrmBootstrapped(ctx);

    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM crm_opportunities WHERE company_id = $1 AND opp_id = $2 FOR UPDATE`,
        [ctx.companyId, oppId]
      );
      if (!res.rows.length) {
        throw new Mod03ApiError(404, 'CRM_OPP_NOT_FOUND', `Oportunidad #${oppId} no encontrada.`);
      }
      const cur = res.rows[0];
      this.assertOppInScope(ctx, cur);
      const cfg = await this.getCompanyCfg(client, ctx.companyId);

      if (input.status === 'LOST' && cfg.requireLostOppReason && (!input.reasonIds || input.reasonIds.length === 0)) {
        throw new Mod03ApiError(
          422,
          'CRM_LOST_REASON_REQUIRED',
          'La política corporativa exige indicar al menos un motivo de pérdida al cerrar como LOST.'
        );
      }

      if (input.status === 'WON' && input.winnerCompetitorId) {
        throw new Mod03ApiError(
          422,
          'CRM_WINNER_ONLY_ON_LOST',
          'Solo se puede marcar competidor ganador cuando la oportunidad se cierra como LOST.'
        );
      }

      const closingDate = (input.closingDate ?? isoDate(new Date())).slice(0, 10);
      const closingPct = input.status === 'WON' ? '100.000000' : '0.000000';
      const weightDoc = input.status === 'WON' ? String(cur.potential_amt_doc) : '0.0000';
      const weightLc = input.status === 'WON' ? String(cur.potential_amt_lc) : '0.0000';
      const weightSc = input.status === 'WON' ? String(cur.potential_amt_sc) : '0.0000';

      await client.query(
        `UPDATE crm_opportunities
         SET status = $3,
             actual_closing_date = $4,
             closing_pct = $5,
             weighted_amt_doc = $6,
             weighted_amt_lc = $7,
             weighted_amt_sc = $8,
             linked_final_obj_type = COALESCE($9, linked_final_obj_type),
             linked_final_doc_entry = COALESCE($10, linked_final_doc_entry),
             remarks = COALESCE($11, remarks),
             updated_at = NOW(),
             updated_by = $12,
             version = version + 1
         WHERE company_id = $1 AND opp_id = $2`,
        [
          ctx.companyId,
          oppId,
          input.status,
          closingDate,
          closingPct,
          weightDoc,
          weightLc,
          weightSc,
          input.linkedFinalObjType ?? null,
          input.linkedFinalDocEntry ?? null,
          input.remarks ?? null,
          ctx.userId,
        ]
      );

      await client.query(
        `UPDATE crm_opportunity_stages
         SET stage_status = 'CLOSED', closing_date = $3
         WHERE company_id = $1 AND opp_id = $2 AND stage_status = 'OPEN'`,
        [ctx.companyId, oppId, closingDate]
      );

      for (const rId of input.reasonIds ?? []) {
        await client.query(
          `INSERT INTO crm_opportunity_reasons_log (opp_id, reason_id, company_id, remarks)
           VALUES ($1,$2,$3,$4)
           ON CONFLICT (opp_id, reason_id) DO UPDATE SET remarks = EXCLUDED.remarks`,
          [oppId, rId, ctx.companyId, input.remarks ?? null]
        );
      }

      if (input.status === 'LOST' && input.winnerCompetitorId) {
        const existingComp = await client.query(
          `SELECT line_num FROM crm_opportunity_competitors
           WHERE company_id = $1 AND opp_id = $2 AND competitor_id = $3 LIMIT 1`,
          [ctx.companyId, oppId, input.winnerCompetitorId]
        );
        if (existingComp.rows.length) {
          await client.query(
            `UPDATE crm_opportunity_competitors SET is_winner = TRUE
             WHERE company_id = $1 AND opp_id = $2 AND competitor_id = $3`,
            [ctx.companyId, oppId, input.winnerCompetitorId]
          );
        } else {
          const maxLine = await client.query(
            `SELECT COALESCE(MAX(line_num), -1)::INT + 1 AS nxt FROM crm_opportunity_competitors
             WHERE company_id = $1 AND opp_id = $2`,
            [ctx.companyId, oppId]
          );
          await client.query(
            `INSERT INTO crm_opportunity_competitors
               (opp_id, line_num, company_id, competitor_id, threat_level, is_winner)
             VALUES ($1,$2,$3,$4,'HIGH',TRUE)`,
            [oppId, Number(maxLine.rows[0].nxt), ctx.companyId, input.winnerCompetitorId]
          );
        }
      }
    });

    return this.getOpportunity(ctx, oppId);
  }

  async reopenOpportunity(ctx: Mod02Context, oppId: number): Promise<CrmOpportunityDto> {
    await this.ensureCompanyCrmBootstrapped(ctx);
    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM crm_opportunities WHERE company_id = $1 AND opp_id = $2 FOR UPDATE`,
        [ctx.companyId, oppId]
      );
      if (!res.rows.length) {
        throw new Mod03ApiError(404, 'CRM_OPP_NOT_FOUND', `Oportunidad #${oppId} no encontrada.`);
      }
      const cur = res.rows[0];
      this.assertOppInScope(ctx, cur);
      if (String(cur.status) === 'OPEN') {
        return;
      }

      const lastStage = await client.query(
        `SELECT * FROM crm_opportunity_stages
         WHERE company_id = $1 AND opp_id = $2
         ORDER BY line_num DESC LIMIT 1`,
        [ctx.companyId, oppId]
      );
      const restoredPct = String(lastStage.rows[0]?.stage_closing_pct ?? '25.000000');
      const cfg = await this.getCompanyCfg(client, ctx.companyId);
      const sysRate = await this.resolveRate(
        client,
        ctx.companyId,
        cfg.systemCurrency,
        cfg.localCurrency,
        isoDate(cur.start_date)
      );
      const amts = computeOpportunityAmounts({
        potentialAmtDoc: String(cur.potential_amt_doc),
        closingPct: restoredPct,
        grossProfitPct: String(cur.gross_profit_pct),
        currencyCode: String(cur.currency_code),
        localCurrency: cfg.localCurrency,
        systemCurrency: cfg.systemCurrency,
        exchangeRate: String(cur.exchange_rate),
        sysExchangeRate: sysRate,
        rateDisplayMode: cfg.rateDisplayMode,
        decimalsAmounts: cfg.decimalsAmounts,
      });

      await client.query(
        `UPDATE crm_opportunities
         SET status = 'OPEN',
             actual_closing_date = NULL,
             closing_pct = $3,
             weighted_amt_doc = $4,
             weighted_amt_lc = $5,
             weighted_amt_sc = $6,
             updated_at = NOW(),
             updated_by = $7,
             version = version + 1
         WHERE company_id = $1 AND opp_id = $2`,
        [
          ctx.companyId,
          oppId,
          restoredPct,
          amts.weightedAmtDoc,
          amts.weightedAmtLc,
          amts.weightedAmtSc,
          ctx.userId,
        ]
      );
      if (lastStage.rows.length) {
        await client.query(
          `UPDATE crm_opportunity_stages SET stage_status = 'OPEN'
           WHERE company_id = $1 AND opp_id = $2 AND line_num = $3`,
          [ctx.companyId, oppId, Number(lastStage.rows[0].line_num)]
        );
      }
    });
    return this.getOpportunity(ctx, oppId);
  }

  async convertLeadToCustomer(
    ctx: Mod02Context,
    oppId: number,
    input?: { taxId?: string; billingAddress?: string }
  ): Promise<{ opp: CrmOpportunityDto; bpId: number; previousType: string; currentType: 'CUSTOMER' }> {
    await this.ensureCompanyCrmBootstrapped(ctx);
    const meta = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const oppRes = await client.query(
        `SELECT bp_id, created_by, salesperson_id, owner_employee_id, branch_id
         FROM crm_opportunities WHERE company_id = $1 AND opp_id = $2`,
        [ctx.companyId, oppId]
      );
      if (!oppRes.rows.length) {
        throw new Mod03ApiError(404, 'CRM_OPP_NOT_FOUND', `Oportunidad #${oppId} no encontrada.`);
      }
      this.assertOppInScope(ctx, oppRes.rows[0]);
      const bpId = Number(oppRes.rows[0].bp_id);
      const bpRes = await client.query(
        `SELECT bp_id, bp_type, tax_id, control_account_id FROM bp_master WHERE company_id = $1 AND bp_id = $2 FOR UPDATE`,
        [ctx.companyId, bpId]
      );
      const bp = bpRes.rows[0];
      const prevType = String(bp.bp_type);
      if (prevType !== 'LEAD') {
        throw new Mod03ApiError(
          409,
          'BP_IMMUTABLE_TYPE',
          `El socio tiene tipo '${prevType}'; solo un LEAD puede convertirse a Cliente.`
        );
      }
      const taxId = input?.taxId?.trim() || (bp.tax_id ? String(bp.tax_id).trim() : '');
      if (!taxId) {
        throw new Mod03ApiError(
          422,
          'CRM_LEAD_TAX_ID_REQUIRED',
          'Se requiere RUC o CI fiscal para convertir un Lead a Cliente.'
        );
      }
      const dupTax = await client.query(
        `SELECT bp_code FROM bp_master
         WHERE company_id = $1 AND bp_id <> $2 AND tax_id IS NOT NULL AND LOWER(TRIM(tax_id)) = LOWER($3)
         LIMIT 1`,
        [ctx.companyId, bpId, taxId]
      );
      if (dupTax.rows.length) {
        throw new Mod03ApiError(
          409,
          'BP_DUPLICATE_TAX_ID',
          `Ya existe otro socio ('${String(dupTax.rows[0].bp_code)}') con el documento '${taxId}'.`
        );
      }
      await client.query(
        `UPDATE bp_master
         SET bp_type = 'CUSTOMER',
             tax_id = $3,
             billing_address = COALESCE($4, billing_address)
         WHERE company_id = $1 AND bp_id = $2`,
        [ctx.companyId, bpId, taxId, input?.billingAddress ?? null]
      );
      return { bpId, previousType: prevType };
    });

    const opp = await this.getOpportunity(ctx, oppId);
    return { opp, bpId: meta.bpId, previousType: meta.previousType, currentType: 'CUSTOMER' };
  }

  async convertOpportunityToQuotation(
    ctx: Mod02Context,
    oppId: number,
    input: {
      postingDate: string;
      validUntilDate?: string;
      docType?: 'ITEM' | 'SERVICE';
      currencyCode?: string;
      exchangeRate?: string;
      remarks?: string;
      convertLeadToCustomer?: boolean;
      taxId?: string;
      taxDocType?: 'RUC' | 'CI' | 'PASSPORT' | 'CARNET_RESIDENCIA' | 'INNOMINADO';
      billingAddress?: string;
      lines?: SalesLineInput[];
    }
  ): Promise<{
    opportunity: CrmOpportunityDto;
    quotation: SalesDocHeaderSummaryDto;
    alreadyConverted?: boolean;
  }> {
    await this.ensureCompanyCrmBootstrapped(ctx);

    const oppMeta = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const oppRes = await client.query(
        `SELECT opp_id, opp_type, name, bp_id, bp_code, currency_code, exchange_rate,
                potential_amt_doc, created_by, salesperson_id, owner_employee_id, branch_id,
                linked_final_obj_type, linked_final_doc_entry
         FROM crm_opportunities
         WHERE company_id = $1 AND opp_id = $2
         FOR UPDATE`,
        [ctx.companyId, oppId]
      );
      if (!oppRes.rows.length) {
        throw new Mod03ApiError(404, 'CRM_OPP_NOT_FOUND', `Oportunidad #${oppId} no encontrada.`);
      }
      const opp = oppRes.rows[0];
      this.assertOppInScope(ctx, opp);
      if (String(opp.opp_type) !== 'SALES') {
        throw new Mod03ApiError(
          422,
          'CRM_QUOTATION_REQUIRES_SALES_OPP',
          'Solo oportunidades comerciales (SALES) pueden convertirse en Oferta de Venta.'
        );
      }

      let existingQuoteDocEntry: number | null = null;
      if (opp.linked_final_doc_entry !== null && opp.linked_final_doc_entry !== undefined) {
        const linkedId = Number(opp.linked_final_doc_entry);
        const linkedChk = await client.query(
          `SELECT doc_entry FROM sls_quotations
           WHERE company_id = $1 AND doc_entry = $2
             AND cancel_status = 'NONE' AND doc_status <> 'CANCELLED'
           LIMIT 1`,
          [ctx.companyId, linkedId]
        );
        if (linkedChk.rows.length > 0) {
          existingQuoteDocEntry = linkedId;
        }
      }
      if (existingQuoteDocEntry === null) {
        try {
          const dupQ = await client.query(
            `SELECT doc_entry FROM sls_quotations
             WHERE company_id = $1 AND source_opportunity_id = $2
               AND cancel_status = 'NONE' AND doc_status <> 'CANCELLED'
             ORDER BY doc_entry DESC LIMIT 1`,
            [ctx.companyId, oppId]
          );
          if (dupQ.rows.length) {
            existingQuoteDocEntry = Number(dupQ.rows[0].doc_entry);
            await client.query(
              `UPDATE crm_opportunities
                  SET linked_final_obj_type = 23,
                      linked_final_doc_entry = $3
                WHERE company_id = $1 AND opp_id = $2`,
              [ctx.companyId, oppId, existingQuoteDocEntry]
            );
          }
        } catch {
          // Columna opcional en esquemas previos
        }
      }

      const cfg = await this.getCompanyCfg(client, ctx.companyId);
      const oppCurrency = opp.currency_code
        ? String(opp.currency_code).trim().toUpperCase()
        : cfg.localCurrency;
      const targetCurrency = (input.currencyCode ?? oppCurrency).trim().toUpperCase();
      const storedRate = opp.exchange_rate !== null && opp.exchange_rate !== undefined
        ? String(opp.exchange_rate)
        : null;
      let resolvedExchangeRate = input.exchangeRate?.trim();
      if (!resolvedExchangeRate) {
        if (
          targetCurrency === oppCurrency &&
          storedRate &&
          Number(storedRate) > 0 &&
          (targetCurrency === cfg.localCurrency || Number(storedRate) !== 1)
        ) {
          resolvedExchangeRate = storedRate;
        } else {
          resolvedExchangeRate = await this.resolveRate(
            client,
            ctx.companyId,
            targetCurrency,
            cfg.localCurrency,
            input.postingDate
          );
        }
      }

      const bpId = Number(opp.bp_id);
      const bpRes = await client.query(
        `SELECT bp_id, bp_type, tax_id
         FROM bp_master
         WHERE company_id = $1 AND bp_id = $2`,
        [ctx.companyId, bpId]
      );
      const bp = bpRes.rows[0];
      return {
        bpId,
        bpType: bp ? String(bp.bp_type) : 'CUSTOMER',
        existingTaxId: bp?.tax_id ? String(bp.tax_id) : null,
        oppName: String(opp.name),
        currencyCode: targetCurrency,
        exchangeRate: resolvedExchangeRate,
        potentialAmtDoc: String(opp.potential_amt_doc ?? '0'),
        existingQuoteDocEntry,
      };
    });

    const fetchActiveQuotationByDocEntry = async (docEntry: number): Promise<SalesDocHeaderSummaryDto | undefined> => {
      const existingList = await salesSvc.listQuotations(ctx);
      const fromList = existingList.find((q) => q.docEntry === docEntry);
      if (fromList) return fromList;
      return withMod02CompanyTx(this.pool, ctx, async (client) => {
        const qRes = await client.query(
          `SELECT * FROM sls_quotations WHERE company_id = $1 AND doc_entry = $2 LIMIT 1`,
          [ctx.companyId, docEntry]
        );
        if (!qRes.rows.length) return undefined;
        const r = qRes.rows[0];
        const lnRes = await client.query(
          `SELECT * FROM sls_quotation_lines WHERE company_id = $1 AND doc_entry = $2 ORDER BY line_num ASC`,
          [ctx.companyId, docEntry]
        );
        return {
          docEntry: Number(r.doc_entry),
          objType: 23,
          docNum: Number(r.doc_num),
          docType: (r.doc_type ?? 'SERVICE') as 'ITEM' | 'SERVICE',
          docStatus: (r.doc_status ?? 'OPEN') as SalesDocHeaderSummaryDto['docStatus'],
          cancelStatus: String(r.cancel_status ?? 'NONE'),
          bpId: Number(r.bp_id),
          bpCode: String(r.bp_code),
          bpName: String(r.bp_name),
          bpTaxId: r.bp_tax_id ? String(r.bp_tax_id) : null,
          postingDate: isoDate(r.posting_date),
          dueDate: isoDate(r.valid_until_date ?? r.posting_date),
          currencyCode: String(r.currency_code ?? 'PYG'),
          exchangeRate: String(r.exchange_rate ?? '1'),
          subtotalDoc: String(r.subtotal_doc ?? '0'),
          taxTotalDoc: String(r.tax_total_doc ?? '0'),
          docTotalDoc: String(r.doc_total_doc ?? '0'),
          docTotalLc: String(r.doc_total_lc ?? '0'),
          openAmountLc: '0',
          grossProfitTotalLc: String(r.gross_profit_total_lc ?? '0'),
          remarks: r.remarks ? String(r.remarks) : null,
          lines: lnRes.rows.map((l) => ({
            lineNum: Number(l.line_num),
            lineStatus: String(l.line_status ?? 'OPEN'),
            itemId: l.item_id !== null && l.item_id !== undefined ? Number(l.item_id) : null,
            itemCode: l.item_code ? String(l.item_code) : null,
            description: String(l.description ?? ''),
            warehouseCode: String(l.warehouse_code ?? '01'),
            quantity: String(l.quantity ?? '0'),
            openQuantity: String(l.open_qty ?? l.quantity ?? '0'),
            unitPrice: String(l.unit_price_doc ?? l.unit_price ?? '0'),
            discountPct: String(l.discount_pct ?? '0'),
            taxCode: String(l.tax_code ?? 'IVA10'),
            lineTotalDoc: String(l.line_total_doc ?? '0'),
            taxAmountDoc: String(l.tax_amount_doc ?? '0'),
          })),
        } satisfies SalesDocHeaderSummaryDto;
      });
    };

    const salesSvc = new Mod05SalesPgService(this.pool);
    if (oppMeta.existingQuoteDocEntry !== null) {
      const existingQuotation = await fetchActiveQuotationByDocEntry(oppMeta.existingQuoteDocEntry);
      if (existingQuotation) {
        const opportunity = await this.getOpportunity(ctx, oppId);
        return { opportunity, quotation: existingQuotation, alreadyConverted: true };
      }
    }

    let convertedTaxId = input.taxId?.trim();
    if (convertedTaxId) {
      const inferredType =
        input.taxDocType ?? (convertedTaxId.includes('-') ? 'RUC' : 'CI');
      const check = validateParaguayPartnerIdentity(inferredType, convertedTaxId);
      if (!check.valid) {
        throw new Mod03ApiError(
          422,
          'CRM_INVALID_PY_TAX_ID',
          check.error ?? 'Identificación fiscal paraguaya inválida.'
        );
      }
      convertedTaxId = check.formatted;
    }

    if (input.convertLeadToCustomer && oppMeta.bpType === 'LEAD') {
      await this.convertLeadToCustomer(ctx, oppId, {
        taxId: convertedTaxId ?? oppMeta.existingTaxId ?? undefined,
        billingAddress: input.billingAddress,
      });
    }

    const hasExplicitLines = Array.isArray(input.lines) && input.lines.length > 0;
    const resolvedDocType: 'ITEM' | 'SERVICE' =
      input.docType ?? (hasExplicitLines ? 'ITEM' : 'SERVICE');
    const lines: SalesLineInput[] = hasExplicitLines
      ? input.lines!
      : [
          {
            description: oppMeta.oppName,
            quantity: '1',
            unitPrice: oppMeta.potentialAmtDoc,
            taxCode: 'IVA10',
          },
        ];

    const marker = `[CRM-OPP:#${oppId}]`;
    const baseRemarks = input.remarks?.trim() || `Generado desde Oportunidad CRM #${oppId}`;
    const remarks = baseRemarks.includes(marker) ? baseRemarks : `${marker} ${baseRemarks}`;
    let quotation: SalesDocHeaderSummaryDto;
    try {
      quotation = await salesSvc.createQuotation(ctx, {
        bpId: oppMeta.bpId,
        docType: resolvedDocType,
        postingDate: input.postingDate,
        validUntilDate: input.validUntilDate,
        currencyCode: oppMeta.currencyCode,
        exchangeRate: oppMeta.exchangeRate,
        sourceOpportunityId: oppId,
        remarks,
        lines,
      });
    } catch (err) {
      const pgCode =
        err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
      const msg = err instanceof Error ? err.message : String(err ?? '');
      if (pgCode === '23505' || msg.includes('uq_sls_quotations_source_opp_active')) {
        const recoveredDocEntry = await withMod02CompanyTx(this.pool, ctx, async (client) => {
          const dupQ = await client.query(
            `SELECT doc_entry FROM sls_quotations
             WHERE company_id = $1 AND source_opportunity_id = $2
               AND cancel_status = 'NONE' AND doc_status <> 'CANCELLED'
             ORDER BY doc_entry DESC LIMIT 1`,
            [ctx.companyId, oppId]
          );
          if (!dupQ.rows.length) return null;
          const de = Number(dupQ.rows[0].doc_entry);
          await client.query(
            `UPDATE crm_opportunities
                SET linked_final_obj_type = 23,
                    linked_final_doc_entry = $3
              WHERE company_id = $1 AND opp_id = $2`,
            [ctx.companyId, oppId, de]
          );
          return de;
        });
        if (recoveredDocEntry !== null) {
          const recoveredQuote = await fetchActiveQuotationByDocEntry(recoveredDocEntry);
          if (recoveredQuote) {
            const opportunity = await this.getOpportunity(ctx, oppId);
            return { opportunity, quotation: recoveredQuote, alreadyConverted: true };
          }
        }
      }
      throw err;
    }

    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      await client.query(
        `UPDATE crm_opportunities
            SET linked_final_obj_type = 23,
                linked_final_doc_entry = $3
          WHERE company_id = $1 AND opp_id = $2`,
        [ctx.companyId, oppId, quotation.docEntry]
      );
    });

    const opportunity = await this.linkDocumentToStage(ctx, oppId, {
      objType: 23,
      docEntry: quotation.docEntry,
      docNum: quotation.docNum,
      docSubtotalDoc: quotation.subtotalDoc,
    });

    return { opportunity, quotation };
  }

  async addOpportunityPartner(
    ctx: Mod02Context,
    oppId: number,
    input: {
      partnerBpId?: number | null;
      partnerName: string;
      relationshipId: number;
      remarks?: string | null;
    }
  ): Promise<CrmOpportunityDto> {
    await this.ensureCompanyCrmBootstrapped(ctx);
    const partnerName = input.partnerName.trim();
    if (!partnerName) {
      throw new Mod03ApiError(400, 'CRM_PARTNER_NAME_REQUIRED', 'El nombre del socio colaborador es obligatorio.');
    }
    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const exists = await client.query(
        `SELECT opp_id, created_by, salesperson_id, owner_employee_id, branch_id
         FROM crm_opportunities WHERE company_id = $1 AND opp_id = $2 FOR UPDATE`,
        [ctx.companyId, oppId]
      );
      if (!exists.rows.length) {
        throw new Mod03ApiError(404, 'CRM_OPP_NOT_FOUND', `Oportunidad #${oppId} no encontrada.`);
      }
      this.assertOppInScope(ctx, exists.rows[0]);
      const nextLine = await client.query(
        `SELECT COALESCE(MAX(line_num), -1)::INT + 1 AS nxt
         FROM crm_opportunity_partners WHERE company_id = $1 AND opp_id = $2`,
        [ctx.companyId, oppId]
      );
      await client.query(
        `INSERT INTO crm_opportunity_partners
           (opp_id, line_num, company_id, partner_bp_id, partner_name, relationship_id, remarks)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          oppId,
          Number(nextLine.rows[0].nxt),
          ctx.companyId,
          input.partnerBpId ?? null,
          partnerName,
          input.relationshipId,
          input.remarks ?? null,
        ]
      );
      await client.query(
        `UPDATE crm_opportunities SET version = version + 1, updated_at = NOW(), updated_by = $3
         WHERE company_id = $1 AND opp_id = $2`,
        [ctx.companyId, oppId, ctx.userId]
      );
    });
    return this.getOpportunity(ctx, oppId);
  }

  async addOpportunityCompetitor(
    ctx: Mod02Context,
    oppId: number,
    input: {
      competitorId: number;
      threatLevel?: 'LOW' | 'MEDIUM' | 'HIGH';
      isWinner?: boolean;
      remarks?: string | null;
    }
  ): Promise<CrmOpportunityDto> {
    await this.ensureCompanyCrmBootstrapped(ctx);
    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const oppRes = await client.query(
        `SELECT opp_id, status, created_by, salesperson_id, owner_employee_id, branch_id
         FROM crm_opportunities WHERE company_id = $1 AND opp_id = $2 FOR UPDATE`,
        [ctx.companyId, oppId]
      );
      if (!oppRes.rows.length) {
        throw new Mod03ApiError(404, 'CRM_OPP_NOT_FOUND', `Oportunidad #${oppId} no encontrada.`);
      }
      this.assertOppInScope(ctx, oppRes.rows[0]);
      if (input.isWinner && String(oppRes.rows[0].status) !== 'LOST') {
        throw new Mod03ApiError(
          422,
          'CRM_WINNER_ONLY_ON_LOST',
          'Solo se permite marcar competidor ganador en oportunidades con estado LOST.'
        );
      }
      const nextLine = await client.query(
        `SELECT COALESCE(MAX(line_num), -1)::INT + 1 AS nxt
         FROM crm_opportunity_competitors WHERE company_id = $1 AND opp_id = $2`,
        [ctx.companyId, oppId]
      );
      await client.query(
        `INSERT INTO crm_opportunity_competitors
           (opp_id, line_num, company_id, competitor_id, threat_level, is_winner, remarks)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          oppId,
          Number(nextLine.rows[0].nxt),
          ctx.companyId,
          input.competitorId,
          input.threatLevel ?? 'MEDIUM',
          Boolean(input.isWinner),
          input.remarks ?? null,
        ]
      );
      await client.query(
        `UPDATE crm_opportunities SET version = version + 1, updated_at = NOW(), updated_by = $3
         WHERE company_id = $1 AND opp_id = $2`,
        [ctx.companyId, oppId, ctx.userId]
      );
    });
    return this.getOpportunity(ctx, oppId);
  }

  async setOpportunityInterests(
    ctx: Mod02Context,
    oppId: number,
    interestRangeIds: number[]
  ): Promise<CrmOpportunityDto> {
    await this.ensureCompanyCrmBootstrapped(ctx);
    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const oppRes = await client.query(
        `SELECT opp_id, created_by, salesperson_id, owner_employee_id, branch_id
         FROM crm_opportunities WHERE company_id = $1 AND opp_id = $2 FOR UPDATE`,
        [ctx.companyId, oppId]
      );
      if (!oppRes.rows.length) {
        throw new Mod03ApiError(404, 'CRM_OPP_NOT_FOUND', `Oportunidad #${oppId} no encontrada.`);
      }
      this.assertOppInScope(ctx, oppRes.rows[0]);

      await client.query(
        `DELETE FROM crm_opportunity_interests WHERE company_id = $1 AND opp_id = $2`,
        [ctx.companyId, oppId]
      );
      const uniqueIds = Array.from(new Set(interestRangeIds));
      for (let i = 0; i < uniqueIds.length; i += 1) {
        await client.query(
          `INSERT INTO crm_opportunity_interests (opp_id, interest_range_id, company_id, is_primary)
           VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
          [oppId, uniqueIds[i], ctx.companyId, i === 0]
        );
      }
    });
    return this.getOpportunity(ctx, oppId);
  }

  // --------------------------------------------------------------------------
  // 3. ACTIVIDADES, MOTOR DE RECURRENCIA, PRIVACIDAD Y RECORDATORIOS (§3.5)
  // --------------------------------------------------------------------------

  private mapActivityRow(
    r: Record<string, unknown>,
    viewerUserId: number
  ): CrmActivityDto {
    const isPersonal = Boolean(r.is_personal);
    const assigned = r.assigned_user_id !== null ? Number(r.assigned_user_id) : null;
    const creator = Number(r.created_by);
    const masked = isPersonal && viewerUserId !== assigned && viewerUserId !== creator;

    return {
      activityId: Number(r.activity_id),
      companyId: Number(r.company_id),
      actionType: r.action_type as CrmActivityDto['actionType'],
      actTypeId: r.act_type_id !== null ? Number(r.act_type_id) : null,
      actSubjectId: r.act_subject_id !== null ? Number(r.act_subject_id) : null,
      statusId: r.status_id !== null ? Number(r.status_id) : null,
      priority: r.priority as CrmActivityDto['priority'],
      assignedUserId: assigned,
      assignedEmployeeId: r.assigned_employee_id !== null ? Number(r.assigned_employee_id) : null,
      handledByUserId: Number(r.handled_by_user_id),
      isPersonal,
      isMaskedPersonal: masked,
      isInactive: Boolean(r.is_inactive),
      isClosed: Boolean(r.is_closed),
      closedAt: r.closed_at ? new Date(String(r.closed_at)).toISOString() : null,
      bpId: masked ? null : r.bp_id !== null ? Number(r.bp_id) : null,
      bpCode: masked ? null : r.bp_code ? String(r.bp_code) : null,
      bpName: masked ? 'Reservado' : r.bp_name ? String(r.bp_name) : null,
      contactPersonId: masked || r.contact_person_id === null ? null : Number(r.contact_person_id),
      phone: masked ? null : r.phone ? String(r.phone) : null,
      linkedObjType: masked || r.linked_obj_type === null ? null : Number(r.linked_obj_type),
      linkedDocEntry: masked || r.linked_doc_entry === null ? null : Number(r.linked_doc_entry),
      linkedOppStageLine:
        masked || r.linked_opp_stage_line === null ? null : Number(r.linked_opp_stage_line),
      parentActivityId: r.parent_activity_id !== null ? Number(r.parent_activity_id) : null,
      startDatetime: new Date(String(r.start_datetime)).toISOString(),
      endDatetime: new Date(String(r.end_datetime)).toISOString(),
      durationMinutes: Number(r.duration_minutes),
      isAllDay: Boolean(r.is_all_day),
      locationId: masked || r.location_id === null ? null : Number(r.location_id),
      meetingAddress: masked ? null : r.meeting_address ? String(r.meeting_address) : null,
      reminderEnabled: Boolean(r.reminder_enabled),
      reminderQty: Number(r.reminder_qty ?? 15),
      reminderUnit: (r.reminder_unit as 'MINUTES' | 'HOURS' | 'DAYS') ?? 'MINUTES',
      reminderTriggerAt: r.reminder_trigger_at
        ? new Date(String(r.reminder_trigger_at)).toISOString()
        : null,
      reminderSent: Boolean(r.reminder_sent),
      reminderSnoozedUntil: r.reminder_snoozed_until
        ? new Date(String(r.reminder_snoozed_until)).toISOString()
        : null,
      recurrenceId: r.recurrence_id !== null ? Number(r.recurrence_id) : null,
      recurrenceSeqNum: r.recurrence_seq_num !== null ? Number(r.recurrence_seq_num) : null,
      isRecurrenceException: Boolean(r.is_recurrence_exception),
      notes: masked ? 'Ocupado (Actividad personal)' : r.notes ? String(r.notes) : null,
      contentRichText: masked ? null : r.content_rich_text ? String(r.content_rich_text) : null,
      version: Number(r.version),
    };
  }

  async listActivities(
    ctx: Mod02Context,
    filters?: {
      assignedUserId?: number;
      onlyOpen?: boolean;
      viewerUserId?: number;
      recurrenceId?: number;
      search?: string;
      limit?: number;
      offset?: number;
    }
  ): Promise<CrmActivityDto[]> {
    const res = await this.listActivitiesPaged(ctx, {
      assignedUserId: filters?.assignedUserId,
      onlyOpen: filters?.onlyOpen,
      viewerUserId: filters?.viewerUserId,
      recurrenceId: filters?.recurrenceId,
      search: filters?.search,
      pageSize: filters?.limit ?? 100,
      page: filters?.offset
        ? Math.floor(filters.offset / Math.max(1, filters?.limit ?? 100)) + 1
        : 1,
    });
    return res.activities;
  }

  async listActivitiesPaged(
    ctx: Mod02Context,
    filters?: {
      assignedUserId?: number;
      onlyOpen?: boolean;
      viewerUserId?: number;
      recurrenceId?: number;
      search?: string;
      page?: number;
      pageSize?: number;
    }
  ): Promise<{
    activities: CrmActivityDto[];
    totalCount: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }> {
    await this.ensureCompanyCrmBootstrapped(ctx);
    const viewer = filters?.viewerUserId ?? ctx.userId;
    const scope = ctx.dataScope ?? 'COMPANY';
    const allowedBranches = ctx.allowedBranchIds ?? [];
    const effAssignedUserId = this.resolveEffectiveUserFilter(
      ctx,
      filters?.assignedUserId,
      'filtrar actividades'
    );
    const rawPageSize = Number(filters?.pageSize ?? 50);
    const rawPage = Number(filters?.page ?? 1);
    const pageSize = Math.min(Math.max(1, Number.isFinite(rawPageSize) ? Math.trunc(rawPageSize) : 50), 100);
    const page = Math.max(1, Number.isFinite(rawPage) ? Math.trunc(rawPage) : 1);
    const searchTerm = filters?.search?.trim() ? `%${filters.search.trim()}%` : null;

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const baseParams = [
        ctx.companyId,
        effAssignedUserId,
        Boolean(filters?.onlyOpen),
        filters?.recurrenceId ?? null,
        scope,
        ctx.userId,
        searchTerm,
        allowedBranches,
      ];
      const whereClause = `
         FROM crm_activities a
         LEFT JOIN bp_master bp ON bp.bp_id = a.bp_id AND bp.company_id = a.company_id
         WHERE a.company_id = $1
           AND ($2::BIGINT IS NULL OR a.assigned_user_id = $2)
           AND ($3::BOOLEAN = FALSE OR a.is_closed = FALSE)
           AND ($4::BIGINT IS NULL OR a.recurrence_id = $4)
           AND (
             $5::VARCHAR = 'COMPANY'
             OR ($5::VARCHAR = 'OWN' AND (a.assigned_user_id = $6 OR a.created_by = $6))
             OR ($5::VARCHAR = 'BRANCH' AND cardinality($8::BIGINT[]) > 0 AND (
               a.assigned_user_id = $6
               OR a.created_by = $6
               OR (a.linked_obj_type = 97 AND a.linked_doc_entry IS NOT NULL AND EXISTS (
                 SELECT 1 FROM crm_opportunities o
                  WHERE o.company_id = a.company_id AND o.opp_id = a.linked_doc_entry
                    AND o.branch_id = ANY($8::BIGINT[])
               ))
             ))
           )
           AND ($7::TEXT IS NULL OR COALESCE(a.notes, '') ILIKE $7 OR COALESCE(bp.bp_name, '') ILIKE $7 OR COALESCE(bp.bp_code, '') ILIKE $7)`;

      const countRes = await client.query(`SELECT COUNT(*)::INT AS cnt ${whereClause}`, baseParams);
      const totalCount = Number(countRes.rows[0]?.cnt ?? 0);
      const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
      const safePage = Math.min(page, totalPages);
      const safeOffset = (safePage - 1) * pageSize;

      const res = await client.query(
        `SELECT a.*, COALESCE(NULLIF(a.phone, ''), NULLIF(bp.phone, ''), NULLIF(to_jsonb(bp)->>'phone1', ''), NULLIF(to_jsonb(bp)->>'mobile_phone', '')) AS phone, bp.bp_code, bp.bp_name
         ${whereClause}
         ORDER BY a.is_closed ASC,
                  CASE WHEN a.is_closed THEN NULL ELSE a.start_datetime END ASC NULLS LAST,
                  a.start_datetime DESC,
                  a.activity_id DESC
         LIMIT $9 OFFSET $10`,
        [...baseParams, pageSize, safeOffset]
      );
      return {
        activities: res.rows.map((r) => this.mapActivityRow(r, viewer)),
        totalCount,
        page: safePage,
        pageSize,
        totalPages,
      };
    });
  }

  private computeReminderTrigger(
    startIso: string,
    enabled: boolean,
    qty: number,
    unit: 'MINUTES' | 'HOURS' | 'DAYS'
  ): string | null {
    if (!enabled) return null;
    const ms = new Date(startIso).getTime();
    const mult = unit === 'DAYS' ? 86400000 : unit === 'HOURS' ? 3600000 : 60000;
    return new Date(ms - qty * mult).toISOString();
  }

  async createActivity(
    ctx: Mod02Context,
    input: {
      actionType?: CrmActivityDto['actionType'];
      actTypeId?: number | null;
      actSubjectId?: number | null;
      statusId?: number | null;
      priority?: CrmActivityDto['priority'];
      assignedUserId?: number | null;
      assignedEmployeeId?: number | null;
      isPersonal?: boolean;
      bpId?: number | null;
      bpCode?: string | null;
      contactPersonId?: number | null;
      phone?: string | null;
      linkedObjType?: number | null;
      linkedDocEntry?: number | null;
      linkedOppStageLine?: number | null;
      parentActivityId?: number | null;
      startDatetime: string;
      endDatetime: string;
      isAllDay?: boolean;
      locationId?: number | null;
      meetingAddress?: string | null;
      reminderEnabled?: boolean;
      reminderQty?: number;
      reminderUnit?: 'MINUTES' | 'HOURS' | 'DAYS';
      notes?: string | null;
      contentRichText?: string | null;
      recurrence?: CrmRecurrenceInput;
      rejectOnConflict?: boolean;
    }
  ): Promise<{ activities: CrmActivityDto[]; recurrenceId: number | null; conflicts: number[] }> {
    await this.ensureCompanyCrmBootstrapped(ctx);

    const actionType = input.actionType ?? 'TASK';
    const assignedUserId =
      this.resolveEffectiveUserFilter(ctx, input.assignedUserId, 'asignar actividades') ??
      ctx.userId;
    if (input.assignedEmployeeId != null) {
      this.resolveEffectiveUserFilter(ctx, input.assignedEmployeeId, 'asignar empleados');
    }
    const reminderEnabled = Boolean(input.reminderEnabled);
    const reminderQty = input.reminderQty ?? 15;
    const reminderUnit = input.reminderUnit ?? 'MINUTES';

    const slots = input.recurrence
      ? generateRecurrenceSlots({
          startDatetime: input.startDatetime,
          endDatetime: input.endDatetime,
          recurrence: input.recurrence,
        })
      : [
          {
            seqNum: null as number | null,
            startDatetime: new Date(input.startDatetime).toISOString(),
            endDatetime: new Date(input.endDatetime).toISOString(),
          },
        ];

    const created = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      if (input.linkedObjType === 97 && input.linkedDocEntry) {
        const oppChk = await client.query(
          `SELECT opp_id, created_by, salesperson_id, owner_employee_id, branch_id
             FROM crm_opportunities WHERE company_id = $1 AND opp_id = $2 LIMIT 1`,
          [ctx.companyId, Number(input.linkedDocEntry)]
        );
        if (!oppChk.rows.length) {
          throw new Mod03ApiError(404, 'CRM_OPP_NOT_FOUND', 'Oportunidad vinculada no encontrada.');
        }
        this.assertOppInScope(ctx, oppChk.rows[0]);
      }

      let resolvedBpId = input.bpId ?? null;
      let resolvedPhone = input.phone?.trim() || null;
      if (!resolvedBpId && input.bpCode) {
        const bpRes = await client.query(
          `SELECT bp_id, bp_type, created_by,
                  COALESCE(NULLIF(phone, ''), NULLIF(to_jsonb(bp_master)->>'phone1', ''), NULLIF(to_jsonb(bp_master)->>'mobile_phone', '')) AS best_phone
             FROM bp_master WHERE company_id = $1 AND bp_code = $2 LIMIT 1`,
          [ctx.companyId, input.bpCode]
        );
        if (!bpRes.rows.length) {
          throw new Mod03ApiError(404, 'CRM_BP_NOT_FOUND', 'Socio de negocio no encontrado.');
        }
        const bpRow = bpRes.rows[0];
        if (String(bpRow.bp_type ?? '').toUpperCase() === 'VENDOR') {
          throw new Mod03ApiError(
            422,
            'CRM_INVALID_BP_TYPE',
            'No se pueden asociar Proveedores ERP a actividades comerciales.'
          );
        }
        resolvedBpId = Number(bpRow.bp_id);
        await this.assertBpVisibleInScopeInTx(client, ctx, resolvedBpId, bpRow.created_by);
        if (!resolvedPhone && bpRow.best_phone) {
          resolvedPhone = String(bpRow.best_phone).trim() || null;
        }
      } else if (resolvedBpId) {
        const bpRes = await client.query(
          `SELECT bp_id, bp_type, created_by,
                  COALESCE(NULLIF(phone, ''), NULLIF(to_jsonb(bp_master)->>'phone1', ''), NULLIF(to_jsonb(bp_master)->>'mobile_phone', '')) AS best_phone
             FROM bp_master WHERE company_id = $1 AND bp_id = $2 LIMIT 1`,
          [ctx.companyId, resolvedBpId]
        );
        if (!bpRes.rows.length) {
          throw new Mod03ApiError(404, 'CRM_BP_NOT_FOUND', 'Socio de negocio no encontrado.');
        }
        const bpRow = bpRes.rows[0];
        if (String(bpRow.bp_type ?? '').toUpperCase() === 'VENDOR') {
          throw new Mod03ApiError(
            422,
            'CRM_INVALID_BP_TYPE',
            'No se pueden asociar Proveedores ERP a actividades comerciales.'
          );
        }
        await this.assertBpVisibleInScopeInTx(client, ctx, Number(bpRow.bp_id), bpRow.created_by);
        if (!resolvedPhone && bpRow.best_phone) {
          resolvedPhone = String(bpRow.best_phone).trim() || null;
        }
      }

      // Detección de conflictos de agenda para reuniones / llamadas
      const conflicts: number[] = [];
      if (['MEETING', 'PHONE_CALL'].includes(actionType)) {
        for (const sl of slots.slice(0, 5)) {
          const ov = await client.query(
            `SELECT activity_id FROM crm_activities
             WHERE company_id = $1 AND assigned_user_id = $2 AND is_closed = FALSE
               AND start_datetime < $4::TIMESTAMPTZ AND end_datetime > $3::TIMESTAMPTZ`,
            [ctx.companyId, assignedUserId, sl.startDatetime, sl.endDatetime]
          );
          for (const row of ov.rows) {
            conflicts.push(Number(row.activity_id));
          }
        }
        if (input.rejectOnConflict && conflicts.length > 0) {
          throw new Mod03ApiError(
            409,
            'CRM_ACTIVITY_CONFLICT',
            'Existe un conflicto de horario en la agenda del usuario asignado.',
            { conflicts }
          );
        }
      }

      let recurrenceId: number | null = null;
      if (input.recurrence) {
        const recIns = await client.query(
          `INSERT INTO crm_activity_recurrences (
             company_id, pattern_type, interval_value, days_of_week,
             day_of_month, week_of_month, month_of_year, series_start_date,
             end_type, max_occurrences, series_end_date, created_by
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
           RETURNING recurrence_id`,
          [
            ctx.companyId,
            input.recurrence.patternType,
            input.recurrence.intervalValue ?? 1,
            input.recurrence.daysOfWeek ?? null,
            input.recurrence.dayOfMonth ?? null,
            input.recurrence.weekOfMonth ?? null,
            input.recurrence.monthOfYear ?? null,
            slots[0].startDatetime.slice(0, 10),
            input.recurrence.endType,
            input.recurrence.maxOccurrences ?? null,
            input.recurrence.seriesEndDate ?? null,
            ctx.userId,
          ]
        );
        recurrenceId = Number(recIns.rows[0].recurrence_id);
      }

      const insertedIds: number[] = [];
      for (const slot of slots) {
        const durationMin = Math.max(
          0,
          Math.round(
            (new Date(slot.endDatetime).getTime() - new Date(slot.startDatetime).getTime()) / 60000
          )
        );
        const trig = this.computeReminderTrigger(
          slot.startDatetime,
          reminderEnabled,
          reminderQty,
          reminderUnit
        );

        const ins = await client.query(
          `INSERT INTO crm_activities (
             company_id, action_type, act_type_id, act_subject_id, status_id, priority,
             assigned_user_id, assigned_employee_id, handled_by_user_id, is_personal,
             bp_id, contact_person_id, phone, linked_obj_type, linked_doc_entry,
             linked_opp_stage_line, parent_activity_id, start_datetime, end_datetime,
             duration_minutes, is_all_day, location_id, meeting_address,
             reminder_enabled, reminder_qty, reminder_unit, reminder_trigger_at,
             recurrence_id, recurrence_seq_num, notes, content_rich_text,
             created_by, updated_by
           ) VALUES (
             $1,$2,$3,$4,$5,$6,
             $7,$8,$9,$10,
             $11,$12,$13,$14,$15,
             $16,$17,$18,$19,
             $20,$21,$22,$23,
             $24,$25,$26,$27,
             $28,$29,$30,$31,
             $9,$9
           ) RETURNING activity_id`,
          [
            ctx.companyId,
            actionType,
            input.actTypeId ?? null,
            input.actSubjectId ?? null,
            input.statusId ?? null,
            input.priority ?? 'NORMAL',
            assignedUserId,
            input.assignedEmployeeId ?? null,
            ctx.userId,
            Boolean(input.isPersonal),
            resolvedBpId,
            input.contactPersonId ?? null,
            resolvedPhone,
            input.linkedObjType ?? null,
            input.linkedDocEntry ?? null,
            input.linkedOppStageLine ?? null,
            input.parentActivityId ?? null,
            slot.startDatetime,
            slot.endDatetime,
            durationMin,
            Boolean(input.isAllDay),
            input.locationId ?? null,
            input.meetingAddress ?? null,
            reminderEnabled,
            reminderQty,
            reminderUnit,
            trig,
            recurrenceId,
            slot.seqNum,
            input.notes ?? null,
            input.contentRichText ?? null,
          ]
        );
        insertedIds.push(Number(ins.rows[0].activity_id));
      }

      const rowsRes = await client.query(
        `SELECT a.*, COALESCE(NULLIF(a.phone, ''), NULLIF(bp.phone, ''), NULLIF(to_jsonb(bp)->>'phone1', ''), NULLIF(to_jsonb(bp)->>'mobile_phone', '')) AS phone, bp.bp_code, bp.bp_name
         FROM crm_activities a
         LEFT JOIN bp_master bp ON bp.bp_id = a.bp_id AND bp.company_id = a.company_id
         WHERE a.company_id = $1 AND a.activity_id = ANY($2::BIGINT[])
         ORDER BY a.start_datetime ASC`,
        [ctx.companyId, insertedIds]
      );

      return {
        activities: rowsRes.rows.map((r) => this.mapActivityRow(r, ctx.userId)),
        recurrenceId,
        conflicts,
      };
    });

    return created;
  }

  async updateActivity(
    ctx: Mod02Context,
    activityId: number,
    input: {
      startDatetime?: string;
      endDatetime?: string;
      locationId?: number | null;
      meetingAddress?: string | null;
      notes?: string | null;
      priority?: CrmActivityDto['priority'];
    },
    scope: 'THIS_ONLY' | 'THIS_AND_FOLLOWING' | 'ENTIRE_SERIES' = 'THIS_ONLY'
  ): Promise<CrmActivityDto[]> {
    await this.ensureCompanyCrmBootstrapped(ctx);

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const targetRes = await client.query(
        `SELECT * FROM crm_activities WHERE company_id = $1 AND activity_id = $2 FOR UPDATE`,
        [ctx.companyId, activityId]
      );
      if (!targetRes.rows.length) {
        throw new Mod03ApiError(404, 'CRM_ACT_NOT_FOUND', `Actividad #${activityId} no encontrada.`);
      }
      const target = targetRes.rows[0];
      await this.assertActivityInScopeInTx(client, ctx, target);
      const recId = target.recurrence_id ? Number(target.recurrence_id) : null;

      if (!recId || scope === 'THIS_ONLY') {
        await client.query(
          `UPDATE crm_activities
           SET start_datetime = COALESCE($3::TIMESTAMPTZ, start_datetime),
               end_datetime = COALESCE($4::TIMESTAMPTZ, end_datetime),
               location_id = COALESCE($5, location_id),
               meeting_address = COALESCE($6, meeting_address),
               notes = COALESCE($7, notes),
               priority = COALESCE($8, priority),
               is_recurrence_exception = CASE WHEN recurrence_id IS NOT NULL THEN TRUE ELSE is_recurrence_exception END,
               updated_at = NOW(),
               updated_by = $9,
               version = version + 1
           WHERE company_id = $1 AND activity_id = $2`,
          [
            ctx.companyId,
            activityId,
            input.startDatetime ?? null,
            input.endDatetime ?? null,
            input.locationId ?? null,
            input.meetingAddress ?? null,
            input.notes ?? null,
            input.priority ?? null,
            ctx.userId,
          ]
        );
      } else {
        const minSeq =
          scope === 'THIS_AND_FOLLOWING' ? Number(target.recurrence_seq_num ?? 0) : 0;
        // Regla Edge Case #3: nunca altera ocurrencias ya cerradas ni excepciones editadas manualmente
        await client.query(
          `UPDATE crm_activities
           SET location_id = COALESCE($4, location_id),
               meeting_address = COALESCE($5, meeting_address),
               notes = COALESCE($6, notes),
               priority = COALESCE($7, priority),
               updated_at = NOW(),
               updated_by = $8,
               version = version + 1
           WHERE company_id = $1
             AND recurrence_id = $2
             AND COALESCE(recurrence_seq_num, 0) >= $3
             AND is_closed = FALSE
             AND is_recurrence_exception = FALSE`,
          [
            ctx.companyId,
            recId,
            minSeq,
            input.locationId ?? null,
            input.meetingAddress ?? null,
            input.notes ?? null,
            input.priority ?? null,
            ctx.userId,
          ]
        );
      }

      const fetchRes = await client.query(
        `SELECT a.*, COALESCE(NULLIF(a.phone, ''), bp.phone) AS phone, bp.bp_code, bp.bp_name
         FROM crm_activities a
         LEFT JOIN bp_master bp ON bp.bp_id = a.bp_id AND bp.company_id = a.company_id
         WHERE a.company_id = $1 AND ${recId ? 'a.recurrence_id = $2' : 'a.activity_id = $2'}
         ORDER BY a.start_datetime ASC`,
        [ctx.companyId, recId ?? activityId]
      );
      return fetchRes.rows.map((r) => this.mapActivityRow(r, ctx.userId));
    });
  }

  async closeActivity(ctx: Mod02Context, activityId: number): Promise<CrmActivityDto> {
    await this.ensureCompanyCrmBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const existing = await client.query(
        `SELECT * FROM crm_activities WHERE company_id = $1 AND activity_id = $2 FOR UPDATE`,
        [ctx.companyId, activityId]
      );
      if (!existing.rows.length) {
        throw new Mod03ApiError(404, 'CRM_ACT_NOT_FOUND', `Actividad #${activityId} no encontrada.`);
      }
      await this.assertActivityInScopeInTx(client, ctx, existing.rows[0]);
      const closedStatus = await client.query(
        `SELECT status_id FROM crm_activity_statuses WHERE company_id = $1 AND is_closed_state = TRUE LIMIT 1`,
        [ctx.companyId]
      );
      const upd = await client.query(
        `UPDATE crm_activities
         SET is_closed = TRUE,
             closed_at = NOW(),
             status_id = COALESCE($3, status_id),
             updated_at = NOW(),
             updated_by = $4,
             version = version + 1
         WHERE company_id = $1 AND activity_id = $2
         RETURNING *`,
        [ctx.companyId, activityId, closedStatus.rows[0]?.status_id ?? null, ctx.userId]
      );
      return this.mapActivityRow(upd.rows[0], ctx.userId);
    });
  }

  async createFollowUpActivity(
    ctx: Mod02Context,
    parentActivityId: number,
    input: {
      actionType?: CrmActivityDto['actionType'];
      startDatetime: string;
      endDatetime: string;
      notes?: string;
    }
  ): Promise<CrmActivityDto> {
    await this.ensureCompanyCrmBootstrapped(ctx);
    const parent = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM crm_activities WHERE company_id = $1 AND activity_id = $2`,
        [ctx.companyId, parentActivityId]
      );
      if (!res.rows.length) {
        throw new Mod03ApiError(404, 'CRM_ACT_NOT_FOUND', 'Actividad origen no encontrada.');
      }
      await this.assertActivityInScopeInTx(client, ctx, res.rows[0]);
      return this.mapActivityRow(res.rows[0], ctx.userId);
    });
    const created = await this.createActivity(ctx, {
      actionType: input.actionType ?? parent.actionType,
      assignedUserId: parent.assignedUserId,
      bpId: parent.bpId,
      linkedObjType: parent.linkedObjType,
      linkedDocEntry: parent.linkedDocEntry,
      parentActivityId,
      startDatetime: input.startDatetime,
      endDatetime: input.endDatetime,
      notes: input.notes ?? `Seguimiento de actividad #${parentActivityId}`,
    });
    return created.activities[0];
  }

  async processDueReminders(
    ctx: Mod02Context,
    asOfIso?: string
  ): Promise<{ dispatchedCount: number; activityIds: number[] }> {
    await this.ensureCompanyCrmBootstrapped(ctx);
    const refTime = asOfIso ?? new Date().toISOString();

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const due = await client.query(
        `SELECT activity_id, assigned_user_id, notes, action_type, start_datetime
         FROM crm_activities
         WHERE company_id = $1
           AND reminder_enabled = TRUE
           AND reminder_sent = FALSE
           AND is_closed = FALSE
           AND COALESCE(reminder_snoozed_until, reminder_trigger_at) <= $2::TIMESTAMPTZ
         ORDER BY activity_id ASC
         FOR UPDATE SKIP LOCKED`,
        [ctx.companyId, refTime]
      );

      const ids: number[] = [];
      for (const r of due.rows) {
        const actId = Number(r.activity_id);
        await client.query(
          `INSERT INTO demo_outbox_events
             (company_id, flow_id, topic, target_role, kanban_column, payload_json, status)
           VALUES ($1, $2, 'crm.activity.reminder', 'COMERCIAL', 'INBOX', $3::jsonb, 'DELIVERED')`,
          [
            ctx.companyId,
            actId,
            JSON.stringify({
              activityId: actId,
              assignedUserId: r.assigned_user_id,
              actionType: r.action_type,
              notes: r.notes,
              startDatetime: r.start_datetime,
            }),
          ]
        );
        await client.query(
          `UPDATE crm_activities SET reminder_sent = TRUE WHERE company_id = $1 AND activity_id = $2`,
          [ctx.companyId, actId]
        );
        ids.push(actId);
      }

      return { dispatchedCount: ids.length, activityIds: ids };
    });
  }

  async snoozeActivityReminder(
    ctx: Mod02Context,
    activityId: number,
    minutes = 15,
    baseIso?: string
  ): Promise<CrmActivityDto> {
    await this.ensureCompanyCrmBootstrapped(ctx);
    const baseMs = baseIso ? Date.parse(baseIso) : Date.now();
    const snoozeIso = new Date(baseMs + Math.max(1, minutes) * 60000).toISOString();

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const existing = await client.query(
        `SELECT * FROM crm_activities WHERE company_id = $1 AND activity_id = $2 FOR UPDATE`,
        [ctx.companyId, activityId]
      );
      if (!existing.rows.length) {
        throw new Mod03ApiError(404, 'CRM_ACT_NOT_FOUND', `Actividad #${activityId} no encontrada.`);
      }
      await this.assertActivityInScopeInTx(client, ctx, existing.rows[0]);

      const upd = await client.query(
        `UPDATE crm_activities
         SET reminder_enabled = TRUE,
             reminder_sent = FALSE,
             reminder_snoozed_until = $3::TIMESTAMPTZ,
             updated_at = NOW(),
             updated_by = $4
         WHERE company_id = $1 AND activity_id = $2
         RETURNING *`,
        [ctx.companyId, activityId, snoozeIso, ctx.userId]
      );
      return this.mapActivityRow(upd.rows[0], ctx.userId);
    });
  }

  async getCalendarFeed(
    ctx: Mod02Context,
    input: {
      fromDate?: string;
      toDate?: string;
      assignedUserId?: number;
      viewerUserId?: number;
      format?: 'JSON' | 'ICS';
    }
  ): Promise<{
    events: Array<{
      activityId: number;
      title: string;
      actionType: string;
      assignedUserId: number | null;
      startDatetime: string;
      endDatetime: string;
      isPersonal: boolean;
      isMaskedPersonal: boolean;
      isClosed: boolean;
      location: string | null;
      bpName: string | null;
      notes: string | null;
    }>;
    icsText?: string;
  }> {
    await this.ensureCompanyCrmBootstrapped(ctx);
    const viewer = input.viewerUserId ?? ctx.userId;
    const scope = ctx.dataScope ?? 'COMPANY';
    const allowedBranches = ctx.allowedBranchIds ?? [];
    const effAssignedUserId = this.resolveEffectiveUserFilter(
      ctx,
      input.assignedUserId,
      'consultar calendario'
    );

    const events = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT a.*, bp.bp_name, loc.name AS location_name
         FROM crm_activities a
         LEFT JOIN bp_master bp ON bp.bp_id = a.bp_id AND bp.company_id = a.company_id
         LEFT JOIN crm_activity_locations loc ON loc.location_id = a.location_id AND loc.company_id = a.company_id
         WHERE a.company_id = $1
           AND ($2::BIGINT IS NULL OR a.assigned_user_id = $2)
           AND ($3::TIMESTAMPTZ IS NULL OR a.end_datetime >= $3::TIMESTAMPTZ)
           AND ($4::TIMESTAMPTZ IS NULL OR a.start_datetime <= $4::TIMESTAMPTZ)
           AND (
             $5::VARCHAR = 'COMPANY'
             OR ($5::VARCHAR = 'OWN' AND (a.assigned_user_id = $6 OR a.created_by = $6))
             OR ($5::VARCHAR = 'BRANCH' AND cardinality($7::BIGINT[]) > 0 AND (
               a.assigned_user_id = $6
               OR a.created_by = $6
               OR (a.linked_obj_type = 97 AND a.linked_doc_entry IS NOT NULL AND EXISTS (
                 SELECT 1 FROM crm_opportunities o
                  WHERE o.company_id = a.company_id AND o.opp_id = a.linked_doc_entry
                    AND o.branch_id = ANY($7::BIGINT[])
               ))
             ))
           )
         ORDER BY a.start_datetime ASC
         LIMIT 200`,
        [
          ctx.companyId,
          effAssignedUserId,
          input.fromDate ? `${input.fromDate.slice(0, 10)}T00:00:00Z` : null,
          input.toDate ? `${input.toDate.slice(0, 10)}T23:59:59Z` : null,
          scope,
          ctx.userId,
          allowedBranches,
        ]
      );

      return res.rows.map((r) => {
        const dto = this.mapActivityRow(r, viewer);
        const masked = Boolean(dto.isMaskedPersonal);
        return {
          activityId: dto.activityId,
          title: masked ? 'Ocupado' : dto.notes || `${dto.actionType}${dto.bpName ? ` · ${dto.bpName}` : ''}`,
          actionType: dto.actionType,
          assignedUserId: dto.assignedUserId,
          startDatetime: dto.startDatetime,
          endDatetime: dto.endDatetime,
          isPersonal: dto.isPersonal,
          isMaskedPersonal: masked,
          isClosed: dto.isClosed,
          location: masked ? null : r.location_name ? String(r.location_name) : dto.meetingAddress,
          bpName: masked ? null : dto.bpName ?? null,
          notes: masked ? null : dto.notes,
        };
      });
    });

    if (input.format === 'ICS') {
      const icsText = buildICalendarIcs(
        events.map((ev) => ({
          activityId: ev.activityId,
          summary: ev.title,
          description: ev.isMaskedPersonal ? 'Ocupado' : ev.notes,
          location: ev.location,
          startDatetime: ev.startDatetime,
          endDatetime: ev.endDatetime,
        }))
      );
      return { events, icsText };
    }

    return { events };
  }

  // --------------------------------------------------------------------------
  // 4. GRUPOS OBJETIVO Y CAMPAÑAS DE MARKETING (§3.6)
  // --------------------------------------------------------------------------

  async listTargetGroups(ctx: Mod02Context): Promise<CrmTargetGroupDto[]> {
    await this.ensureCompanyCrmBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const tgs = await client.query(
        `SELECT * FROM crm_target_groups WHERE company_id = $1 ORDER BY target_group_id DESC LIMIT 100`,
        [ctx.companyId]
      );
      const mems = await client.query(
        `SELECT m.*, bp.bp_code, bp.bp_name, bp.bp_type
         FROM crm_target_group_members m
         JOIN bp_master bp ON bp.bp_id = m.bp_id AND bp.company_id = m.company_id
         WHERE m.company_id = $1
         ORDER BY m.target_group_id, m.line_num ASC`,
        [ctx.companyId]
      );

      const byGroup = new Map<number, typeof mems.rows>();
      for (const m of mems.rows) {
        const gid = Number(m.target_group_id);
        const list = byGroup.get(gid) ?? [];
        list.push(m);
        byGroup.set(gid, list);
      }

      return tgs.rows.map((g) => {
        const gid = Number(g.target_group_id);
        const rawMembers = byGroup.get(gid) ?? [];
        const members = rawMembers.map((m) => ({
          lineNum: Number(m.line_num),
          bpId: Number(m.bp_id),
          bpCode: String(m.bp_code),
          bpName: String(m.bp_name),
          bpType: String(m.bp_type),
          contactPersonId: m.contact_person_id !== null ? Number(m.contact_person_id) : null,
          emailSnapshot: m.email_snapshot ? String(m.email_snapshot) : null,
          phoneSnapshot: m.phone_snapshot ? String(m.phone_snapshot) : null,
          isOptedOut: Boolean(m.is_opted_out),
        }));
        return {
          targetGroupId: gid,
          code: String(g.code),
          name: String(g.name),
          groupType: g.group_type,
          isDynamic: Boolean(g.is_dynamic),
          filterCriteriaJson: g.filter_criteria_json ?? null,
          isActive: Boolean(g.is_active),
          membersCount: members.length,
          optedOutCount: members.filter((m) => m.isOptedOut).length,
          members,
        };
      });
    });
  }

  async createTargetGroup(
    ctx: Mod02Context,
    input: {
      code: string;
      name: string;
      groupType?: 'CUSTOMER' | 'VENDOR' | 'LEAD' | 'MIXED';
      isDynamic?: boolean;
      filterCriteria?: Record<string, unknown>;
      staticBpIds?: number[];
    }
  ): Promise<CrmTargetGroupDto> {
    await this.ensureCompanyCrmBootstrapped(ctx);
    const tgId = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const ins = await client.query(
        `INSERT INTO crm_target_groups (
           company_id, code, name, group_type, is_dynamic, filter_criteria_json, created_by, updated_by
         ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$7)
         RETURNING target_group_id`,
        [
          ctx.companyId,
          input.code.trim().toUpperCase(),
          input.name.trim(),
          input.groupType ?? 'MIXED',
          Boolean(input.isDynamic),
          input.filterCriteria ? JSON.stringify(input.filterCriteria) : null,
          ctx.userId,
        ]
      );
      const id = Number(ins.rows[0].target_group_id);

      if (!input.isDynamic && input.staticBpIds?.length) {
        const bps = await client.query(
          `SELECT bp_id, email, phone, consent_marketing FROM bp_master
           WHERE company_id = $1 AND bp_id = ANY($2::BIGINT[]) ORDER BY bp_id ASC`,
          [ctx.companyId, Array.from(new Set(input.staticBpIds))]
        );
        for (let i = 0; i < bps.rows.length; i += 1) {
          const b = bps.rows[i];
          await client.query(
            `INSERT INTO crm_target_group_members
               (target_group_id, line_num, company_id, bp_id, email_snapshot, phone_snapshot, is_opted_out)
             VALUES ($1,$2,$3,$4,$5,$6,$7)`,
            [
              id,
              i,
              ctx.companyId,
              Number(b.bp_id),
              b.email ?? null,
              b.phone ?? null,
              b.consent_marketing === false,
            ]
          );
        }
      }
      return id;
    });

    if (input.isDynamic) {
      return this.evaluateTargetGroup(ctx, tgId);
    }

    const list = await this.listTargetGroups(ctx);
    return list.find((g) => g.targetGroupId === tgId)!;
  }

  async evaluateTargetGroup(ctx: Mod02Context, tgId: number): Promise<CrmTargetGroupDto> {
    await this.ensureCompanyCrmBootstrapped(ctx);
    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const gRes = await client.query(
        `SELECT * FROM crm_target_groups WHERE company_id = $1 AND target_group_id = $2 FOR UPDATE`,
        [ctx.companyId, tgId]
      );
      if (!gRes.rows.length) {
        throw new Mod03ApiError(404, 'CRM_TARGET_GROUP_NOT_FOUND', 'Grupo objetivo no encontrado.');
      }
      const g = gRes.rows[0];
      const crit = (g.filter_criteria_json ?? {}) as {
        bpType?: string;
        codePrefix?: string;
        territoryId?: number;
      };
      const effectiveType = crit.bpType ?? (g.group_type !== 'MIXED' ? g.group_type : null);

      const matches = await client.query(
        `SELECT bp_id, email, phone, consent_marketing
         FROM bp_master
         WHERE company_id = $1
           AND ($2::VARCHAR IS NULL OR bp_type = $2)
           AND ($3::VARCHAR IS NULL OR bp_code ILIKE $3 || '%')
           AND ($4::BIGINT IS NULL OR territory_id = $4)
         ORDER BY bp_id ASC`,
        [
          ctx.companyId,
          effectiveType ?? null,
          crit.codePrefix ?? null,
          crit.territoryId ?? null,
        ]
      );

      await client.query(
        `DELETE FROM crm_target_group_members WHERE company_id = $1 AND target_group_id = $2`,
        [ctx.companyId, tgId]
      );

      for (let i = 0; i < matches.rows.length; i += 1) {
        const b = matches.rows[i];
        await client.query(
          `INSERT INTO crm_target_group_members
             (target_group_id, line_num, company_id, bp_id, email_snapshot, phone_snapshot, is_opted_out)
           VALUES ($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT DO NOTHING`,
          [
            tgId,
            i,
            ctx.companyId,
            Number(b.bp_id),
            b.email ?? null,
            b.phone ?? null,
            b.consent_marketing === false,
          ]
        );
      }
    });

    const list = await this.listTargetGroups(ctx);
    return list.find((g) => g.targetGroupId === tgId)!;
  }

  async listCampaigns(ctx: Mod02Context): Promise<CrmCampaignDto[]> {
    await this.ensureCompanyCrmBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const camps = await client.query(
        `SELECT c.*, tg.name AS tg_name
         FROM crm_campaigns c
         LEFT JOIN crm_target_groups tg ON tg.target_group_id = c.target_group_id
         WHERE c.company_id = $1 ORDER BY c.campaign_id DESC LIMIT 100`,
        [ctx.companyId]
      );
      const bpsRes = await client.query(
        `SELECT cb.*, bp.bp_code, bp.bp_name
         FROM crm_campaign_bps cb
         JOIN bp_master bp ON bp.bp_id = cb.bp_id AND bp.company_id = cb.company_id
         WHERE cb.company_id = $1 ORDER BY cb.campaign_id, cb.line_num ASC`,
        [ctx.companyId]
      );
      const itemsRes = await client.query(
        `SELECT campaign_id, COUNT(*)::INT AS cnt FROM crm_campaign_items WHERE company_id = $1 GROUP BY campaign_id`,
        [ctx.companyId]
      );
      const partsRes = await client.query(
        `SELECT campaign_id, COUNT(*)::INT AS cnt FROM crm_campaign_partners WHERE company_id = $1 GROUP BY campaign_id`,
        [ctx.companyId]
      );

      const bpByCamp = new Map<number, typeof bpsRes.rows>();
      for (const r of bpsRes.rows) {
        const cid = Number(r.campaign_id);
        const arr = bpByCamp.get(cid) ?? [];
        arr.push(r);
        bpByCamp.set(cid, arr);
      }
      const itemsCnt = new Map(itemsRes.rows.map((r) => [Number(r.campaign_id), Number(r.cnt)]));
      const partsCnt = new Map(partsRes.rows.map((r) => [Number(r.campaign_id), Number(r.cnt)]));

      return camps.rows.map((c) => {
        const cid = Number(c.campaign_id);
        return {
          campaignId: cid,
          campaignNum: Number(c.campaign_num),
          name: String(c.name),
          campaignType: c.campaign_type,
          targetGroupId: c.target_group_id !== null ? Number(c.target_group_id) : null,
          targetGroupName: c.tg_name ? String(c.tg_name) : null,
          ownerEmployeeId: c.owner_employee_id !== null ? Number(c.owner_employee_id) : null,
          status: c.status,
          startDate: isoDate(c.start_date),
          finishDate: c.finish_date ? isoDate(c.finish_date) : null,
          budgetLc: String(c.budget_lc),
          actualCostLc: String(c.actual_cost_lc),
          expectedRevenueLc: String(c.expected_revenue_lc),
          remarks: c.remarks ? String(c.remarks) : null,
          templateSubject: c.template_subject ? String(c.template_subject) : null,
          templateBodyHtml: c.template_body_html ? String(c.template_body_html) : null,
          bps: (bpByCamp.get(cid) ?? []).map((b) => ({
            lineNum: Number(b.line_num),
            bpId: Number(b.bp_id),
            bpCode: String(b.bp_code),
            bpName: String(b.bp_name),
            contactPersonId: b.contact_person_id !== null ? Number(b.contact_person_id) : null,
            deliveryStatus: b.delivery_status,
            sentAt: b.sent_at ? new Date(String(b.sent_at)).toISOString() : null,
            hasResponded: Boolean(b.has_responded),
            responseType: b.response_type ? String(b.response_type) : null,
            responseDate: b.response_date ? isoDate(b.response_date) : null,
            responseNotes: b.response_notes ? String(b.response_notes) : null,
            generatedObjType: b.generated_obj_type !== null ? Number(b.generated_obj_type) : null,
            generatedDocEntry: b.generated_doc_entry !== null ? Number(b.generated_doc_entry) : null,
            generatedActivityId:
              b.generated_activity_id !== null ? Number(b.generated_activity_id) : null,
          })),
          itemsCount: itemsCnt.get(cid) ?? 0,
          partnersCount: partsCnt.get(cid) ?? 0,
        };
      });
    });
  }

  async createCampaign(
    ctx: Mod02Context,
    input: {
      name: string;
      campaignType?: CrmCampaignDto['campaignType'];
      targetGroupId?: number | null;
      startDate?: string;
      finishDate?: string | null;
      budgetLc?: string | number;
      actualCostLc?: string | number;
      expectedRevenueLc?: string | number;
      templateSubject?: string;
      templateBodyHtml?: string;
      remarks?: string;
    }
  ): Promise<CrmCampaignDto> {
    await this.ensureCompanyCrmBootstrapped(ctx);

    const campId = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const nextNum = await client.query(
        `SELECT COALESCE(MAX(campaign_num), 0)::BIGINT + 1 AS nxt FROM crm_campaigns WHERE company_id = $1`,
        [ctx.companyId]
      );
      const ins = await client.query(
        `INSERT INTO crm_campaigns (
           company_id, campaign_num, name, campaign_type, target_group_id,
           owner_employee_id, status, start_date, finish_date,
           budget_lc, actual_cost_lc, expected_revenue_lc,
           template_subject, template_body_html, remarks, created_by, updated_by
         ) VALUES ($1,$2,$3,$4,$5,$6,'OPEN',$7,$8,$9,$10,$11,$12,$13,$14,$6,$6)
         RETURNING campaign_id`,
        [
          ctx.companyId,
          Number(nextNum.rows[0].nxt),
          input.name.trim(),
          input.campaignType ?? 'EMAIL',
          input.targetGroupId ?? null,
          ctx.userId,
          (input.startDate ?? isoDate(new Date())).slice(0, 10),
          input.finishDate ? input.finishDate.slice(0, 10) : null,
          String(input.budgetLc ?? '0'),
          String(input.actualCostLc ?? '0'),
          String(input.expectedRevenueLc ?? '0'),
          input.templateSubject ?? null,
          input.templateBodyHtml ?? null,
          input.remarks ?? null,
        ]
      );
      return Number(ins.rows[0].campaign_id);
    });

    const list = await this.listCampaigns(ctx);
    return list.find((c) => c.campaignId === campId)!;
  }

  async executeCampaignWizard(
    ctx: Mod02Context,
    campaignId: number,
    options?: { refreshTargetGroup?: boolean; generateActivities?: boolean }
  ): Promise<{
    campaign: CrmCampaignDto;
    sentCount: number;
    optedOutCount: number;
  }> {
    await this.ensureCompanyCrmBootstrapped(ctx);

    const preCamp = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT target_group_id FROM crm_campaigns WHERE company_id = $1 AND campaign_id = $2`,
        [ctx.companyId, campaignId]
      );
      if (!r.rows.length) {
        throw new Mod03ApiError(404, 'CRM_CAMPAIGN_NOT_FOUND', 'Campaña no encontrada.');
      }
      return r.rows[0];
    });

    if (preCamp.target_group_id) {
      await this.evaluateTargetGroup(ctx, Number(preCamp.target_group_id));
    }

    const stats = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const cRes = await client.query(
        `SELECT * FROM crm_campaigns WHERE company_id = $1 AND campaign_id = $2 FOR UPDATE`,
        [ctx.companyId, campaignId]
      );
      const camp = cRes.rows[0];

      // Cargar destinatarios desde Target Group si aplica
      if (camp.target_group_id) {
        const tgMems = await client.query(
          `SELECT m.bp_id, m.contact_person_id, m.is_opted_out, bp.bp_name, bp.consent_marketing, bp.email
           FROM crm_target_group_members m
           JOIN bp_master bp ON bp.bp_id = m.bp_id AND bp.company_id = m.company_id
           WHERE m.company_id = $1 AND m.target_group_id = $2
           ORDER BY m.line_num ASC`,
          [ctx.companyId, Number(camp.target_group_id)]
        );

        await client.query(
          `DELETE FROM crm_campaign_bps WHERE company_id = $1 AND campaign_id = $2`,
          [ctx.companyId, campaignId]
        );

        let sentCount = 0;
        let optedOutCount = 0;

        for (let i = 0; i < tgMems.rows.length; i += 1) {
          const m = tgMems.rows[i];
          const optOut = Boolean(m.is_opted_out) || m.consent_marketing === false;
          let genActId: number | null = null;

          if (optOut) {
            optedOutCount += 1;
            await client.query(
              `INSERT INTO crm_campaign_bps
                 (campaign_id, line_num, company_id, bp_id, contact_person_id, delivery_status)
               VALUES ($1,$2,$3,$4,$5,'OPTED_OUT')`,
              [campaignId, i, ctx.companyId, Number(m.bp_id), m.contact_person_id ?? null]
            );
          } else {
            sentCount += 1;
            if (options?.generateActivities || camp.campaign_type === 'PHONE_CALL') {
              const nowIso = new Date().toISOString();
              const endIso = new Date(Date.now() + 1800000).toISOString();
              const act = await client.query(
                `INSERT INTO crm_activities (
                   company_id, action_type, handled_by_user_id, assigned_user_id, bp_id,
                   linked_obj_type, linked_doc_entry, start_datetime, end_datetime, duration_minutes,
                   notes, created_by, updated_by
                 ) VALUES ($1,'CAMPAIGN',$2,$2,$3,1100,$4,$5,$6,30,$7,$2,$2)
                 RETURNING activity_id`,
                [
                  ctx.companyId,
                  ctx.userId,
                  Number(m.bp_id),
                  campaignId,
                  nowIso,
                  endIso,
                  `Campaña: ${camp.name}`,
                ]
              );
              genActId = Number(act.rows[0].activity_id);
            }

            await client.query(
              `INSERT INTO demo_outbox_events
                 (company_id, flow_id, topic, target_role, kanban_column, payload_json, status)
               VALUES ($1,$2,'crm.campaign.dispatch','COMERCIAL','ENVIADO',$3::jsonb,'DELIVERED')`,
              [
                ctx.companyId,
                campaignId,
                JSON.stringify({
                  campaignId,
                  campaignType: camp.campaign_type,
                  bpId: Number(m.bp_id),
                  bpName: String(m.bp_name),
                  email: m.email ?? null,
                }),
              ]
            );

            await client.query(
              `INSERT INTO crm_campaign_bps
                 (campaign_id, line_num, company_id, bp_id, contact_person_id, delivery_status, sent_at, generated_activity_id)
               VALUES ($1,$2,$3,$4,$5,'SENT',NOW(),$6)`,
              [campaignId, i, ctx.companyId, Number(m.bp_id), m.contact_person_id ?? null, genActId]
            );
          }
        }

        await client.query(
          `UPDATE crm_campaigns SET status = 'EXECUTED', updated_at = NOW(), updated_by = $3
           WHERE company_id = $1 AND campaign_id = $2`,
          [ctx.companyId, campaignId, ctx.userId]
        );
        return { sentCount, optedOutCount };
      }

      await client.query(
        `UPDATE crm_campaigns SET status = 'EXECUTED', updated_at = NOW(), updated_by = $3
         WHERE company_id = $1 AND campaign_id = $2`,
        [ctx.companyId, campaignId, ctx.userId]
      );
      return { sentCount: 0, optedOutCount: 0 };
    });

    const list = await this.listCampaigns(ctx);
    return {
      campaign: list.find((c) => c.campaignId === campaignId)!,
      sentCount: stats.sentCount,
      optedOutCount: stats.optedOutCount,
    };
  }

  async recordCampaignResponse(
    ctx: Mod02Context,
    campaignId: number,
    input: {
      bpId: number;
      responseType?: string;
      responseDate?: string;
      responseNotes?: string;
      generatedObjType?: number | null;
      generatedDocEntry?: number | null;
      createOpportunity?: {
        name: string;
        potentialAmtDoc: string | number;
        currencyCode?: string;
        wonImmediately?: boolean;
      };
    }
  ): Promise<CrmCampaignDto> {
    await this.ensureCompanyCrmBootstrapped(ctx);

    let genObjType = input.generatedObjType ?? null;
    let genDocEntry = input.generatedDocEntry ?? null;

    if (input.createOpportunity) {
      const opp = await this.createOpportunity(ctx, {
        oppType: 'SALES',
        name: input.createOpportunity.name,
        bpId: input.bpId,
        campaignId,
        currencyCode: input.createOpportunity.currencyCode,
        potentialAmtDoc: input.createOpportunity.potentialAmtDoc,
      });
      if (input.createOpportunity.wonImmediately) {
        await this.closeOpportunity(ctx, opp.oppId, { status: 'WON' });
      }
      genObjType = 97;
      genDocEntry = opp.oppId;
    }

    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const upd = await client.query(
        `UPDATE crm_campaign_bps
         SET has_responded = TRUE,
             response_type = $4,
             response_date = $5,
             response_notes = $6,
             generated_obj_type = COALESCE($7, generated_obj_type),
             generated_doc_entry = COALESCE($8, generated_doc_entry)
         WHERE company_id = $1 AND campaign_id = $2 AND bp_id = $3`,
        [
          ctx.companyId,
          campaignId,
          input.bpId,
          input.responseType ?? 'INTERESTED',
          (input.responseDate ?? isoDate(new Date())).slice(0, 10),
          input.responseNotes ?? null,
          genObjType,
          genDocEntry,
        ]
      );
      if (upd.rowCount === 0) {
        throw new Mod03ApiError(
          404,
          'CRM_CAMPAIGN_TARGET_NOT_FOUND',
          'El socio de negocio no figura entre los destinatarios de la campaña.'
        );
      }
    });

    const list = await this.listCampaigns(ctx);
    return list.find((c) => c.campaignId === campaignId)!;
  }

  // --------------------------------------------------------------------------
  // 5. INFORMES Y ANALÍTICA CRM / OPORTUNIDADES (§3.6 / §5.1)
  // --------------------------------------------------------------------------

  async runCrmReport(
    ctx: Mod02Context,
    input: {
      reportType:
        | 'campaign-roi'
        | 'forecast'
        | 'forecast-over-time'
        | 'stage-analysis'
        | 'statistics'
        | 'won-lost'
        | 'activities-summary'
        | 'my-open-activities'
        | 'PIPELINE';
      rateMode?: 'HISTORICAL' | 'CURRENT';
      campaignId?: number;
      viewerUserId?: number;
      oppType?: 'SALES' | 'PURCHASING';
      salespersonId?: number;
      dateFrom?: string;
      dateTo?: string;
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyCrmBootstrapped(ctx);

    if (input.reportType === 'campaign-roi') {
      const rows = await withMod02CompanyTx(this.pool, ctx, async (client) => {
        const camps = await client.query(
          `SELECT * FROM crm_campaigns
           WHERE company_id = $1 AND ($2::BIGINT IS NULL OR campaign_id = $2)
           ORDER BY campaign_id DESC`,
          [ctx.companyId, input.campaignId ?? null]
        );

        const results: CrmCampaignRoiResultDto[] = [];
        for (const c of camps.rows) {
          const cid = Number(c.campaign_id);
          const bps = await client.query(
            `SELECT delivery_status, has_responded, generated_obj_type, generated_doc_entry
             FROM crm_campaign_bps WHERE company_id = $1 AND campaign_id = $2`,
            [ctx.companyId, cid]
          );

          const totalTargets = bps.rows.length;
          const totalSent = bps.rows.filter((b) =>
            ['SENT', 'DELIVERED'].includes(String(b.delivery_status))
          ).length;
          const totalOptedOut = bps.rows.filter((b) => b.delivery_status === 'OPTED_OUT').length;
          const totalResponses = bps.rows.filter((b) => Boolean(b.has_responded)).length;

          const sentDec = ErpDecimal.from(String(totalSent), 2);
          const respDec = ErpDecimal.from(String(totalResponses), 2);
          const responseRatePct = totalSent > 0
            ? respDec.div(sentDec, 4).mul(100, 2).toFixed(2)
            : '0.00';

          // Sumar oportunidades atribuídas y deduplicar ingresos ganados (Edge Case #7)
          const rptScope = ctx.dataScope ?? 'COMPANY';
          const rptBranches = ctx.allowedBranchIds ?? [];
          const opps = await client.query(
            `SELECT opp_id, status, potential_amt_lc, linked_final_obj_type, linked_final_doc_entry
             FROM crm_opportunities
             WHERE company_id = $1 AND campaign_id = $2
               AND (
                 $3::VARCHAR = 'COMPANY'
                 OR ($3::VARCHAR = 'OWN' AND (created_by = $4 OR salesperson_id = $4 OR owner_employee_id = $4))
                 OR ($3::VARCHAR = 'BRANCH' AND cardinality($5::BIGINT[]) > 0 AND (branch_id = ANY($5::BIGINT[]) OR (branch_id IS NULL AND created_by = $4)))
               )`,
            [ctx.companyId, cid, rptScope, ctx.userId, rptBranches]
          );

          let oppValueDec = ErpDecimal.zero(4);
          let wonRevDec = ErpDecimal.zero(4);
          const countedDocs = new Set<string>();
          const countedOpps = new Set<number>();

          for (const o of opps.rows) {
            const oid = Number(o.opp_id);
            countedOpps.add(oid);
            oppValueDec = oppValueDec.add(ErpDecimal.from(String(o.potential_amt_lc), 4));
            if (o.status === 'WON') {
              if (o.linked_final_obj_type && o.linked_final_doc_entry) {
                const docKey = `${o.linked_final_obj_type}:${o.linked_final_doc_entry}`;
                if (countedDocs.has(docKey)) continue;
                countedDocs.add(docKey);
              }
              wonRevDec = wonRevDec.add(ErpDecimal.from(String(o.potential_amt_lc), 4));
            }
          }

          // Revisar respuestas que apuntaron a factura/oportunidad no duplicadas
          for (const b of bps.rows) {
            if (!b.generated_doc_entry || !b.generated_obj_type) continue;
            const gType = Number(b.generated_obj_type);
            const gEntry = Number(b.generated_doc_entry);
            if (gType === 97 && !countedOpps.has(gEntry)) {
              const extraOpp = await client.query(
                `SELECT status, potential_amt_lc FROM crm_opportunities
                  WHERE company_id = $1 AND opp_id = $2
                    AND (
                      $3::VARCHAR = 'COMPANY'
                      OR ($3::VARCHAR = 'OWN' AND (created_by = $4 OR salesperson_id = $4 OR owner_employee_id = $4))
                      OR ($3::VARCHAR = 'BRANCH' AND cardinality($5::BIGINT[]) > 0 AND (branch_id = ANY($5::BIGINT[]) OR (branch_id IS NULL AND created_by = $4)))
                    )`,
                [ctx.companyId, gEntry, rptScope, ctx.userId, rptBranches]
              );
              if (extraOpp.rows[0]?.status === 'WON') {
                wonRevDec = wonRevDec.add(ErpDecimal.from(String(extraOpp.rows[0].potential_amt_lc), 4));
              }
            } else if (gType === 13) {
              const docKey = `13:${gEntry}`;
              if (!countedDocs.has(docKey)) {
                countedDocs.add(docKey);
                const inv = await client.query(
                  `SELECT subtotal_lc FROM demo_sales_invoices WHERE company_id = $1 AND invoice_id = $2`,
                  [ctx.companyId, gEntry]
                );
                if (inv.rows.length) {
                  wonRevDec = wonRevDec.add(ErpDecimal.from(String(inv.rows[0].subtotal_lc), 4));
                }
              }
            }
          }

          const costDec = ErpDecimal.from(String(c.actual_cost_lc ?? '0'), 4);
          const roiPct = !costDec.isZero()
            ? wonRevDec.sub(costDec).div(costDec, 4).mul(100, 2).toFixed(2)
            : '0.00';

          results.push({
            campaignId: cid,
            campaignNum: Number(c.campaign_num),
            name: String(c.name),
            status: String(c.status),
            totalTargets,
            totalSent,
            totalOptedOut,
            totalResponses,
            responseRatePct,
            actualCostLc: costDec.toFixed(2),
            attributedOpportunitiesValueLc: oppValueDec.toFixed(2),
            attributedWonRevenueLc: wonRevDec.toFixed(2),
            roiPct,
          });
        }

        return results;
      });

      return { reportType: 'campaign-roi', campaigns: rows };
    }

    if (input.reportType === 'activities-summary' || input.reportType === 'my-open-activities') {
      const viewer = input.viewerUserId ?? ctx.userId;
      const activities = await this.listActivities(ctx, {
        assignedUserId: input.reportType === 'my-open-activities' ? viewer : undefined,
        onlyOpen: input.reportType === 'my-open-activities',
        viewerUserId: viewer,
      });
      const byType = new Map<string, { open: number; closed: number }>();
      for (const a of activities) {
        const cur = byType.get(a.actionType) ?? { open: 0, closed: 0 };
        if (a.isClosed) cur.closed += 1;
        else cur.open += 1;
        byType.set(a.actionType, cur);
      }
      return {
        reportType: input.reportType,
        total: activities.length,
        summaryByActionType: Array.from(byType.entries()).map(([actionType, cnt]) => ({
          actionType,
          ...cnt,
        })),
        rows: activities,
      };
    }

    // Forecast / Stage Analysis / Statistics / Won-Lost / PIPELINE con soporte de tasa Histórica vs Vigente
    const effReportSalespersonId = this.resolveEffectiveUserFilter(
      ctx,
      input.salespersonId,
      'consultar reportes por vendedor'
    );
    const teamMembers = await this.listTeamMembers(ctx);
    const teamNameById = new Map<number, string>(teamMembers.map((m) => [m.userId, m.fullName]));

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const cfg = await this.getCompanyCfg(client, ctx.companyId);
      const todayIso = isoDate(new Date());
      const useCurrentRate = input.rateMode === 'CURRENT';

      const rptScope = ctx.dataScope ?? 'COMPANY';
      const rptBranches = ctx.allowedBranchIds ?? [];
      const oppsRes = await client.query(
        `SELECT o.*, sd.name AS stage_name, sd.stage_num, inf.name AS info_source_name,
                (SELECT string_agg(rr.name, ', ')
                 FROM crm_opportunity_reasons_log rlog
                 JOIN crm_opportunity_reasons rr ON rr.reason_id = rlog.reason_id
                 WHERE rlog.company_id = o.company_id AND rlog.opp_id = o.opp_id) AS won_lost_reason,
                (SELECT cmp.name
                 FROM crm_opportunity_competitors oc
                 JOIN crm_competitors cmp ON cmp.competitor_id = oc.competitor_id
                 WHERE oc.company_id = o.company_id AND oc.opp_id = o.opp_id AND oc.is_winner = TRUE
                 LIMIT 1) AS winner_comp_name
         FROM crm_opportunities o
         LEFT JOIN crm_stage_definitions sd ON sd.stage_def_id = o.current_stage_def_id
         LEFT JOIN crm_info_sources inf ON inf.source_id = o.info_source_id
         WHERE o.company_id = $1
           AND (
             $2::VARCHAR = 'COMPANY'
             OR ($2::VARCHAR = 'OWN' AND (o.created_by = $3 OR o.salesperson_id = $3 OR o.owner_employee_id = $3))
             OR ($2::VARCHAR = 'BRANCH' AND cardinality($4::BIGINT[]) > 0 AND (o.branch_id = ANY($4::BIGINT[]) OR (o.branch_id IS NULL AND o.created_by = $3)))
           )
           AND ($5::VARCHAR IS NULL OR o.opp_type = $5)
           AND ($6::BIGINT IS NULL OR o.salesperson_id = $6)
           AND ($7::DATE IS NULL OR o.start_date >= $7::DATE)
           AND ($8::DATE IS NULL OR o.start_date <= $8::DATE)
         ORDER BY o.predicted_closing_date ASC, o.opp_id ASC`,
        [
          ctx.companyId,
          rptScope,
          ctx.userId,
          rptBranches,
          input.oppType ?? null,
          effReportSalespersonId,
          input.dateFrom ?? null,
          input.dateTo ?? null,
        ]
      );

      let totalPotentialLc = ErpDecimal.zero(4);
      let totalWeightedLc = ErpDecimal.zero(4);
      let totalAllPotentialLc = ErpDecimal.zero(4);
      let wonPotentialLc = ErpDecimal.zero(4);
      let wonCount = 0;
      let lostCount = 0;
      let openCount = 0;
      let salesCount = 0;
      let purchasingCount = 0;
      let totalClosingDays = 0;

      const stageBuckets = new Map<
        string,
        { stageNum: number; count: number; potentialLc: ErpDecimal; weightedLc: ErpDecimal }
      >();
      const monthlyBuckets = new Map<
        string,
        { month: string; count: number; potentialLc: ErpDecimal; weightedLc: ErpDecimal }
      >();
      const sourceBuckets = new Map<string, { count: number; wonCount: number }>();
      const reasonBuckets = new Map<string, { status: string; count: number; potentialLc: ErpDecimal }>();
      const winnerCompBuckets = new Map<string, { count: number; lostPotentialLc: ErpDecimal }>();
      const salespersonBuckets = new Map<
        number,
        {
          totalCount: number;
          openCount: number;
          wonCount: number;
          lostCount: number;
          potentialLc: ErpDecimal;
          weightedLc: ErpDecimal;
        }
      >();

      const items: Array<Record<string, unknown>> = [];
      for (const o of oppsRes.rows) {
        let weightedLc = ErpDecimal.from(String(o.weighted_amt_lc), 4);
        let potLc = ErpDecimal.from(String(o.potential_amt_lc), 4);

        if (useCurrentRate && String(o.currency_code).trim() !== cfg.localCurrency) {
          const curRate = await this.resolveRate(
            client,
            ctx.companyId,
            String(o.currency_code),
            cfg.localCurrency,
            todayIso
          );
          const recalc = computeOpportunityAmounts({
            potentialAmtDoc: String(o.potential_amt_doc),
            closingPct: String(o.closing_pct),
            grossProfitPct: String(o.gross_profit_pct),
            currencyCode: String(o.currency_code),
            localCurrency: cfg.localCurrency,
            systemCurrency: cfg.systemCurrency,
            exchangeRate: curRate,
            sysExchangeRate: curRate,
            rateDisplayMode: cfg.rateDisplayMode,
            decimalsAmounts: cfg.decimalsAmounts,
          });
          potLc = ErpDecimal.from(recalc.potentialAmtLc, 4);
          weightedLc = ErpDecimal.from(recalc.weightedAmtLc, 4);
        }

        totalAllPotentialLc = totalAllPotentialLc.add(potLc);
        totalClosingDays += Number(
          o.predicted_closing_days ??
            computeDaysDiff(isoDate(o.start_date), isoDate(o.predicted_closing_date))
        );
        if (o.opp_type === 'SALES') salesCount += 1;
        else purchasingCount += 1;

        if (o.status === 'OPEN') {
          openCount += 1;
          totalPotentialLc = totalPotentialLc.add(potLc);
          totalWeightedLc = totalWeightedLc.add(weightedLc);

          const mKey = isoDate(o.predicted_closing_date).slice(0, 7);
          const mb = monthlyBuckets.get(mKey) ?? {
            month: mKey,
            count: 0,
            potentialLc: ErpDecimal.zero(4),
            weightedLc: ErpDecimal.zero(4),
          };
          mb.count += 1;
          mb.potentialLc = mb.potentialLc.add(potLc);
          mb.weightedLc = mb.weightedLc.add(weightedLc);
          monthlyBuckets.set(mKey, mb);
        } else if (o.status === 'WON') {
          wonCount += 1;
          wonPotentialLc = wonPotentialLc.add(potLc);
        } else {
          lostCount += 1;
        }

        const spId = o.salesperson_id !== null && o.salesperson_id !== undefined ? Number(o.salesperson_id) : 0;
        const spb = salespersonBuckets.get(spId) ?? {
          totalCount: 0,
          openCount: 0,
          wonCount: 0,
          lostCount: 0,
          potentialLc: ErpDecimal.zero(4),
          weightedLc: ErpDecimal.zero(4),
        };
        spb.totalCount += 1;
        if (o.status === 'OPEN') {
          spb.openCount += 1;
          spb.potentialLc = spb.potentialLc.add(potLc);
          spb.weightedLc = spb.weightedLc.add(weightedLc);
        } else if (o.status === 'WON') {
          spb.wonCount += 1;
        } else {
          spb.lostCount += 1;
        }
        salespersonBuckets.set(spId, spb);

        const srcName = String(o.info_source_name ?? 'Sin Fuente');
        const sb = sourceBuckets.get(srcName) ?? { count: 0, wonCount: 0 };
        sb.count += 1;
        if (o.status === 'WON') sb.wonCount += 1;
        sourceBuckets.set(srcName, sb);

        if (o.won_lost_reason) {
          const rk = String(o.won_lost_reason);
          const rb = reasonBuckets.get(rk) ?? {
            status: String(o.status),
            count: 0,
            potentialLc: ErpDecimal.zero(4),
          };
          rb.count += 1;
          rb.potentialLc = rb.potentialLc.add(potLc);
          reasonBuckets.set(rk, rb);
        }

        if (o.winner_comp_name) {
          const wk = String(o.winner_comp_name);
          const wb = winnerCompBuckets.get(wk) ?? {
            count: 0,
            lostPotentialLc: ErpDecimal.zero(4),
          };
          wb.count += 1;
          wb.lostPotentialLc = wb.lostPotentialLc.add(potLc);
          winnerCompBuckets.set(wk, wb);
        }

        const stName = String(o.stage_name ?? 'Sin Etapa');
        const b = stageBuckets.get(stName) ?? {
          stageNum: Number(o.stage_num ?? 999),
          count: 0,
          potentialLc: ErpDecimal.zero(4),
          weightedLc: ErpDecimal.zero(4),
        };
        b.count += 1;
        b.potentialLc = b.potentialLc.add(potLc);
        b.weightedLc = b.weightedLc.add(weightedLc);
        stageBuckets.set(stName, b);

        items.push({
          oppId: Number(o.opp_id),
          oppNum: Number(o.opp_num),
          oppType: String(o.opp_type),
          name: String(o.name),
          bpName: String(o.bp_name),
          status: String(o.status),
          stageName: stName,
          currencyCode: String(o.currency_code).trim(),
          closingPct: String(o.closing_pct),
          potentialLc: potLc.toFixed(2),
          weightedLc: weightedLc.toFixed(2),
          predictedClosingDate: isoDate(o.predicted_closing_date),
          wonLostReason: o.won_lost_reason ? String(o.won_lost_reason) : null,
          winnerCompetitor: o.winner_comp_name ? String(o.winner_comp_name) : null,
        });
      }

      const totalCount = oppsRes.rows.length;
      const decided = wonCount + lostCount;
      const winRatePct = decided > 0
        ? ErpDecimal.from(String(wonCount), 2).div(ErpDecimal.from(String(decided), 2), 4).mul(100, 2).toFixed(2)
        : '0.00';
      const avgTicketLc = totalCount > 0
        ? totalAllPotentialLc.div(ErpDecimal.from(String(totalCount), 2), 2).toFixed(2)
        : '0.00';
      const avgClosingDays = totalCount > 0 ? Math.round(totalClosingDays / totalCount) : 0;

      const sortedStages = Array.from(stageBuckets.entries())
        .map(([stageName, b]) => ({
          stageName,
          stageNum: b.stageNum,
          count: b.count,
          potentialLc: b.potentialLc.toFixed(2),
          weightedLc: b.weightedLc.toFixed(2),
          sharePct: totalAllPotentialLc.isZero()
            ? '0.00'
            : b.potentialLc.div(totalAllPotentialLc, 4).mul(100, 2).toFixed(2),
        }))
        .sort((a, b) => a.stageNum - b.stageNum);

      return {
        reportType: input.reportType,
        rateMode: useCurrentRate ? 'CURRENT' : 'HISTORICAL',
        summary: {
          totalCount,
          openCount,
          wonCount,
          lostCount,
          salesCount,
          purchasingCount,
          winRatePct,
          avgTicketLc,
          avgClosingDays,
          wonPotentialLc: wonPotentialLc.toFixed(2),
          totalOpenPotentialLc: totalPotentialLc.toFixed(2),
          totalOpenWeightedLc: totalWeightedLc.toFixed(2),
        },
        stages: sortedStages,
        monthlyForecast: Array.from(monthlyBuckets.values())
          .sort((a, b) => a.month.localeCompare(b.month))
          .map((m) => ({
            month: m.month,
            count: m.count,
            potentialLc: m.potentialLc.toFixed(2),
            weightedLc: m.weightedLc.toFixed(2),
          })),
        byInfoSource: Array.from(sourceBuckets.entries()).map(([sourceName, s]) => ({
          sourceName,
          count: s.count,
          wonCount: s.wonCount,
        })),
        bySalesperson: Array.from(salespersonBuckets.entries())
          .map(([salespersonId, sp]) => {
            const spDecided = sp.wonCount + sp.lostCount;
            const spWinRatePct =
              spDecided > 0
                ? ErpDecimal.from(String(sp.wonCount), 2)
                    .div(ErpDecimal.from(String(spDecided), 2), 4)
                    .mul(100, 2)
                    .toFixed(2)
                : '0.00';
            return {
              salespersonId: salespersonId > 0 ? salespersonId : null,
              salespersonName:
                salespersonId > 0
                  ? teamNameById.get(salespersonId) ?? `Vendedor #${salespersonId}`
                  : 'Sin asignar',
              totalCount: sp.totalCount,
              openCount: sp.openCount,
              wonCount: sp.wonCount,
              lostCount: sp.lostCount,
              potentialLc: sp.potentialLc.toFixed(2),
              weightedLc: sp.weightedLc.toFixed(2),
              winRatePct: spWinRatePct,
            };
          })
          .sort((a, b) => Number(b.potentialLc) - Number(a.potentialLc)),
        wonLostAnalysis: {
          byReason: Array.from(reasonBuckets.entries()).map(([reasonName, r]) => ({
            reasonName,
            status: r.status,
            count: r.count,
            potentialLc: r.potentialLc.toFixed(2),
          })),
          byWinnerCompetitor: Array.from(winnerCompBuckets.entries()).map(([competitorName, w]) => ({
            competitorName,
            count: w.count,
            lostPotentialLc: w.lostPotentialLc.toFixed(2),
          })),
        },
        rows: items,
      };
    });
  }

  async listLeads(
    ctx: Mod02Context,
    filters?: {
      page?: number;
      pageSize?: number;
      search?: string;
      salespersonId?: number;
    }
  ): Promise<{
    leads: CrmBusinessPartnerSummaryDto[];
    opportunities: CrmOpportunityDto[];
    totalCount: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }> {
    await this.ensureCompanyCrmBootstrapped(ctx);
    const effSalespersonId = this.resolveEffectiveUserFilter(
      ctx,
      filters?.salespersonId,
      'filtrar prospectos'
    );
    const rawPageSize = Number(filters?.pageSize ?? 50);
    const rawPage = Number(filters?.page ?? 1);
    const pageSize = Math.min(Math.max(1, Number.isFinite(rawPageSize) ? Math.trunc(rawPageSize) : 50), 100);
    const page = Math.max(1, Number.isFinite(rawPage) ? Math.trunc(rawPage) : 1);
    const searchTerm = filters?.search?.trim() ? `%${filters.search.trim()}%` : null;

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const scope = ctx.dataScope ?? 'COMPANY';
      const allowedBranches = ctx.allowedBranchIds ?? [];
      const baseParams = [
        ctx.companyId,
        scope,
        ctx.userId,
        allowedBranches,
        effSalespersonId,
        searchTerm,
      ];
      const whereClause = `
           FROM bp_master bp
          WHERE bp.company_id = $1
            AND UPPER(bp.bp_type) = 'LEAD'
            AND (
              $2::VARCHAR = 'COMPANY'
              OR ($2::VARCHAR = 'OWN' AND (
                bp.created_by = $3
                OR EXISTS (
                  SELECT 1 FROM crm_opportunities o
                   WHERE o.company_id = bp.company_id AND o.bp_id = bp.bp_id
                     AND (o.salesperson_id = $3 OR o.owner_employee_id = $3 OR o.created_by = $3)
                )
              ))
              OR ($2::VARCHAR = 'BRANCH' AND cardinality($4::BIGINT[]) > 0 AND (
                EXISTS (
                  SELECT 1 FROM crm_opportunities o
                   WHERE o.company_id = bp.company_id AND o.bp_id = bp.bp_id
                     AND (o.branch_id = ANY($4::BIGINT[]) OR (o.branch_id IS NULL AND o.created_by = $3))
                )
                OR (
                  bp.created_by = $3 AND NOT EXISTS (
                    SELECT 1 FROM crm_opportunities o
                     WHERE o.company_id = bp.company_id AND o.bp_id = bp.bp_id
                  )
                )
              ))
            )
            AND (
              $5::BIGINT IS NULL
              OR bp.created_by = $5
              OR EXISTS (
                SELECT 1 FROM crm_opportunities o
                 WHERE o.company_id = bp.company_id AND o.bp_id = bp.bp_id AND o.salesperson_id = $5
              )
            )
            AND (
              $6::TEXT IS NULL
              OR bp.bp_name ILIKE $6
              OR bp.bp_code ILIKE $6
              OR COALESCE(NULLIF(bp.phone, ''), NULLIF(to_jsonb(bp)->>'phone1', ''), NULLIF(to_jsonb(bp)->>'mobile_phone', ''), '') ILIKE $6
              OR COALESCE(bp.email, '') ILIKE $6
              OR COALESCE(bp.py_city_name, '') ILIKE $6
            )`;

      const countRes = await client.query(`SELECT COUNT(*)::INT AS cnt ${whereClause}`, baseParams);
      const totalCount = Number(countRes.rows[0]?.cnt ?? 0);
      const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
      const safePage = Math.min(page, totalPages);
      const safeOffset = (safePage - 1) * pageSize;

      const res = await client.query(
        `SELECT bp.bp_id, bp.bp_code, bp.bp_name, bp.bp_type, bp.tax_id, bp.consent_marketing,
                bp.email,
                COALESCE(NULLIF(bp.phone, ''), NULLIF(to_jsonb(bp)->>'phone1', ''), NULLIF(to_jsonb(bp)->>'mobile_phone', '')) AS phone,
                bp.py_city_name, bp.py_department_code, bp.remarks
           ${whereClause}
          ORDER BY bp.bp_id DESC
          LIMIT $7 OFFSET $8`,
        [...baseParams, pageSize, safeOffset]
      );
      const leads = res.rows.map((b) => this.mapBpSummaryRow(b));
      const leadIds = leads.map((l) => l.bpId);
      let opportunities: CrmOpportunityDto[] = [];
      if (leadIds.length > 0) {
        const oppRes = await client.query(
          `SELECT * FROM crm_opportunities
           WHERE company_id = $1
             AND opp_type = 'SALES'
             AND bp_id = ANY($2::BIGINT[])
             AND (
               $3::VARCHAR = 'COMPANY'
               OR ($3::VARCHAR = 'OWN' AND (created_by = $4 OR salesperson_id = $4 OR owner_employee_id = $4))
               OR ($3::VARCHAR = 'BRANCH' AND cardinality($5::BIGINT[]) > 0 AND (branch_id = ANY($5::BIGINT[]) OR (branch_id IS NULL AND created_by = $4)))
             )
             AND ($6::BIGINT IS NULL OR salesperson_id = $6)
           ORDER BY opp_id DESC
           LIMIT 200`,
          [ctx.companyId, leadIds, scope, ctx.userId, allowedBranches, effSalespersonId]
        );
        opportunities = await this.hydrateOpportunitiesBatchInTx(client, ctx.companyId, oppRes.rows);
      }

      return {
        leads,
        opportunities,
        totalCount,
        page: safePage,
        pageSize,
        totalPages,
      };
    });
  }

  async listScopedBusinessPartners(
    ctx: Mod02Context,
    options?: {
      limit?: number;
      includeVendors?: boolean;
      bpType?: 'LEAD' | 'CUSTOMER' | 'ALL';
      salespersonId?: number;
      search?: string;
    }
  ): Promise<CrmBusinessPartnerSummaryDto[]> {
    const paged = await this.listScopedBusinessPartnersPaged(ctx, {
      page: 1,
      pageSize: options?.limit ?? 100,
      includeVendors: options?.includeVendors ?? false,
      bpType: options?.bpType,
      salespersonId: options?.salespersonId,
      search: options?.search,
    });
    return paged.contacts;
  }

  async listScopedBusinessPartnersPaged(
    ctx: Mod02Context,
    options?: {
      page?: number;
      pageSize?: number;
      includeVendors?: boolean;
      bpType?: 'LEAD' | 'CUSTOMER' | 'ALL';
      salespersonId?: number;
      search?: string;
    }
  ): Promise<{
    contacts: CrmBusinessPartnerSummaryDto[];
    totalCount: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }> {
    await this.ensureCompanyCrmBootstrapped(ctx);
    const effSalespersonId = this.resolveEffectiveUserFilter(
      ctx,
      options?.salespersonId,
      'filtrar contactos'
    );
    const rawPageSize = Number(options?.pageSize ?? 50);
    const rawPage = Number(options?.page ?? 1);
    const pageSize = Math.min(Math.max(1, Number.isFinite(rawPageSize) ? Math.trunc(rawPageSize) : 50), 100);
    const page = Math.max(1, Number.isFinite(rawPage) ? Math.trunc(rawPage) : 1);
    const scope = ctx.dataScope ?? 'COMPANY';
    const allowedBranches = ctx.allowedBranchIds ?? [];
    const includeVendors = Boolean(options?.includeVendors);
    const bpTypeFilter = options?.bpType && options.bpType !== 'ALL' ? options.bpType : null;
    const searchTerm = options?.search?.trim() ? `%${options.search.trim()}%` : null;

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const baseParams = [
        ctx.companyId,
        scope,
        ctx.userId,
        allowedBranches,
        includeVendors,
        bpTypeFilter,
        effSalespersonId,
        searchTerm,
      ];
      const whereClause = `
           FROM bp_master bp
          WHERE bp.company_id = $1
            AND ($5::BOOLEAN = TRUE OR UPPER(bp.bp_type) IN ('LEAD', 'CUSTOMER'))
            AND ($6::VARCHAR IS NULL OR UPPER(bp.bp_type) = $6)
            AND (
              $2::VARCHAR = 'COMPANY'
              OR ($2::VARCHAR = 'OWN' AND (
                bp.created_by = $3
                OR EXISTS (
                  SELECT 1 FROM crm_opportunities o
                   WHERE o.company_id = bp.company_id AND o.bp_id = bp.bp_id
                     AND (o.salesperson_id = $3 OR o.owner_employee_id = $3 OR o.created_by = $3)
                )
              ))
              OR ($2::VARCHAR = 'BRANCH' AND cardinality($4::BIGINT[]) > 0 AND (
                EXISTS (
                  SELECT 1 FROM crm_opportunities o
                   WHERE o.company_id = bp.company_id AND o.bp_id = bp.bp_id
                     AND (o.branch_id = ANY($4::BIGINT[]) OR (o.branch_id IS NULL AND o.created_by = $3))
                )
                OR (
                  bp.created_by = $3 AND NOT EXISTS (
                    SELECT 1 FROM crm_opportunities o
                     WHERE o.company_id = bp.company_id AND o.bp_id = bp.bp_id
                  )
                )
              ))
            )
            AND (
              $7::BIGINT IS NULL
              OR bp.created_by = $7
              OR EXISTS (
                SELECT 1 FROM crm_opportunities o
                 WHERE o.company_id = bp.company_id AND o.bp_id = bp.bp_id AND o.salesperson_id = $7
              )
            )
            AND (
              $8::TEXT IS NULL
              OR bp.bp_name ILIKE $8
              OR bp.bp_code ILIKE $8
              OR COALESCE(bp.tax_id, '') ILIKE $8
              OR COALESCE(NULLIF(bp.phone, ''), NULLIF(to_jsonb(bp)->>'phone1', ''), NULLIF(to_jsonb(bp)->>'mobile_phone', ''), '') ILIKE $8
              OR COALESCE(bp.email, '') ILIKE $8
              OR COALESCE(bp.py_city_name, '') ILIKE $8
            )`;

      const countRes = await client.query(`SELECT COUNT(*)::INT AS cnt ${whereClause}`, baseParams);
      const totalCount = Number(countRes.rows[0]?.cnt ?? 0);
      const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
      const safePage = Math.min(page, totalPages);
      const safeOffset = (safePage - 1) * pageSize;

      const r = await client.query(
        `SELECT bp.bp_id, bp.bp_code, bp.bp_name, bp.bp_type, bp.tax_id, bp.consent_marketing,
                bp.email,
                COALESCE(NULLIF(bp.phone, ''), NULLIF(to_jsonb(bp)->>'phone1', ''), NULLIF(to_jsonb(bp)->>'mobile_phone', '')) AS phone,
                bp.py_city_name, bp.py_department_code, bp.remarks
           ${whereClause}
          ORDER BY bp.bp_id DESC
          LIMIT $9 OFFSET $10`,
        [...baseParams, pageSize, safeOffset]
      );
      return {
        contacts: r.rows.map((b) => this.mapBpSummaryRow(b)),
        totalCount,
        page: safePage,
        pageSize,
        totalPages,
      };
    });
  }

  private async findDuplicatePartnersInTx(
    client: PoolClient,
    companyId: number,
    input: {
      taxId?: string | null;
      phone?: string | null;
      email?: string | null;
      excludeBpId?: number | null;
    }
  ): Promise<CrmDuplicateMatchDto[]> {
    const keys = normalizeLeadDuplicateKeys(input);
    if (!keys.normalizedTaxId && !keys.normalizedPhoneTail && !keys.normalizedEmail) {
      return [];
    }
    const bpCols = await this.getBpMasterColumnsInTx(client);
    const phoneExpr = bpCols.has('phone1')
      ? `COALESCE(NULLIF(phone, ''), phone1, '')`
      : `COALESCE(phone, '')`;

    const res = await client.query<{
      bp_id: number | string;
      bp_code: string;
      bp_name: string;
      bp_type: string;
      tax_id: string | null;
      email: string | null;
      phone_val: string | null;
    }>(
      `SELECT bp_id, bp_code, bp_name, bp_type, tax_id, email, ${phoneExpr} AS phone_val
         FROM bp_master
        WHERE company_id = $1
          AND ($5::BIGINT IS NULL OR bp_id <> $5)
          AND (
            ($2::TEXT IS NOT NULL AND UPPER(REGEXP_REPLACE(COALESCE(tax_id, ''), '[\\s.]', '', 'g')) = $2)
            OR ($3::TEXT IS NOT NULL AND LOWER(TRIM(COALESCE(email, ''))) = $3)
            OR ($4::TEXT IS NOT NULL AND LENGTH(REGEXP_REPLACE(${phoneExpr}, '[^0-9]', '', 'g')) >= 8
                AND RIGHT(REGEXP_REPLACE(${phoneExpr}, '[^0-9]', '', 'g'), 8) = $4)
          )
        ORDER BY bp_id DESC
        LIMIT 5`,
      [
        companyId,
        keys.normalizedTaxId,
        keys.normalizedEmail,
        keys.normalizedPhoneTail,
        input.excludeBpId ?? null,
      ]
    );

    const matches: CrmDuplicateMatchDto[] = [];
    for (const r of res.rows) {
      const rowKeys = normalizeLeadDuplicateKeys({
        taxId: r.tax_id,
        phone: r.phone_val,
        email: r.email,
      });
      if (keys.normalizedTaxId && rowKeys.normalizedTaxId === keys.normalizedTaxId) {
        matches.push({
          bpId: Number(r.bp_id),
          bpCode: String(r.bp_code),
          bpName: String(r.bp_name),
          bpType: String(r.bp_type),
          matchField: 'taxId',
          matchedValue: String(r.tax_id ?? keys.normalizedTaxId),
        });
      } else if (keys.normalizedEmail && rowKeys.normalizedEmail === keys.normalizedEmail) {
        matches.push({
          bpId: Number(r.bp_id),
          bpCode: String(r.bp_code),
          bpName: String(r.bp_name),
          bpType: String(r.bp_type),
          matchField: 'email',
          matchedValue: String(r.email ?? keys.normalizedEmail),
        });
      } else if (
        keys.normalizedPhoneTail &&
        rowKeys.normalizedPhoneTail === keys.normalizedPhoneTail
      ) {
        matches.push({
          bpId: Number(r.bp_id),
          bpCode: String(r.bp_code),
          bpName: String(r.bp_name),
          bpType: String(r.bp_type),
          matchField: 'phone',
          matchedValue: String(r.phone_val ?? keys.normalizedPhoneTail),
        });
      }
    }
    return matches;
  }

  private async getBpMasterColumnsInTx(client: PoolClient): Promise<Set<string>> {
    const res = await client.query<{ column_name: string }>(
      `SELECT column_name
         FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'bp_master'`
    );
    return new Set(res.rows.map((r) => String(r.column_name).toLowerCase()));
  }

  private async resolveLeadControlAccountIdInTx(
    client: PoolClient,
    companyId: number
  ): Promise<number | null> {
    const bpAcctRes = await client.query<{ control_account_id: number | string | null }>(
      `SELECT control_account_id
         FROM bp_master
        WHERE company_id = $1 AND control_account_id IS NOT NULL
        ORDER BY (CASE WHEN bp_code = 'CF-0001' THEN 0 ELSE 1 END), bp_id ASC
        LIMIT 1`,
      [companyId]
    );
    const existingAcct = bpAcctRes.rows[0]?.control_account_id;
    if (existingAcct !== null && existingAcct !== undefined) {
      return Number(existingAcct);
    }

    const coaRes = await client.query<{ account_id: number | string }>(
      `SELECT account_id
         FROM fin_chart_of_accounts
        WHERE company_id = $1
        ORDER BY (CASE WHEN is_control_account THEN 0 ELSE 1 END), account_id ASC
        LIMIT 1`,
      [companyId]
    );
    return coaRes.rows[0]?.account_id !== undefined
      ? Number(coaRes.rows[0].account_id)
      : null;
  }

  private mapBpSummaryRow(b: Record<string, unknown>): CrmBusinessPartnerSummaryDto {
    const cleanText = (val: unknown): string | null => {
      if (val === null || val === undefined) return null;
      const trimmed = String(val).trim();
      return trimmed.length > 0 ? trimmed : null;
    };
    return {
      bpId: Number(b.bp_id),
      bpCode: String(b.bp_code),
      bpName: String(b.bp_name),
      bpType: String(b.bp_type),
      taxId: cleanText(b.tax_id),
      consentMarketing: b.consent_marketing !== false,
      email: cleanText(b.email),
      phone: cleanText(b.phone) ?? cleanText(b.phone1) ?? cleanText(b.mobile_phone),
      pyCityName: cleanText(b.py_city_name),
      pyDepartmentCode:
        b.py_department_code !== null && b.py_department_code !== undefined
          ? Number(b.py_department_code)
          : null,
      remarks: cleanText(b.remarks),
    };
  }

  async createQuickLead(
    ctx: Mod02Context,
    input: CrmQuickLeadInput
  ): Promise<{
    leadBp: CrmBusinessPartnerSummaryDto;
    opportunity: CrmOpportunityDto | null;
  }> {
    const validated = validateQuickLeadInput(input);
    if (!validated.ok || !validated.data) {
      throw new Mod03ApiError(
        422,
        'CRM_QUICK_LEAD_INVALID',
        validated.error ?? 'Datos inválidos para crear el prospecto.'
      );
    }

    await this.ensureCompanyCrmBootstrapped(ctx);
    const effSalespersonId =
      this.resolveEffectiveUserFilter(ctx, input.salespersonId, 'asignar prospectos') ??
      ctx.userId;
    const data = validated.data;

    const leadBp = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      if (!input.allowDuplicate) {
        const duplicates = await this.findDuplicatePartnersInTx(client, ctx.companyId, {
          taxId: input.taxId,
          phone: data.phone,
          email: data.email,
        });
        if (duplicates.length > 0) {
          throw new Mod03ApiError(
            409,
            'CRM_DUPLICATE_LEAD',
            `Ya existe un contacto registrado (${duplicates[0].bpName}).`,
            { duplicates }
          );
        }
      }

      const suffix = `${Date.now().toString(36).toUpperCase().slice(-5)}${Math.floor(
        Math.random() * 90 + 10
      )}`;
      const bpCode = `LD-${suffix}`;
      const bpCols = await this.getBpMasterColumnsInTx(client);

      const cols: string[] = ['company_id', 'bp_code', 'bp_name', 'bp_type'];
      const vals: unknown[] = [ctx.companyId, bpCode, data.contactOrCompanyName, 'LEAD'];

      if (bpCols.has('control_account_id')) {
        const controlAccountId = await this.resolveLeadControlAccountIdInTx(
          client,
          ctx.companyId
        );
        if (controlAccountId !== null) {
          cols.push('control_account_id');
          vals.push(controlAccountId);
        }
      }
      if (bpCols.has('currency_code')) {
        cols.push('currency_code');
        vals.push(data.currencyCode);
      }
      if (bpCols.has('tax_id')) {
        cols.push('tax_id');
        vals.push((input.taxId ?? '').trim());
      }
      if (bpCols.has('phone')) {
        cols.push('phone');
        vals.push(data.phone ?? '');
      }
      if (bpCols.has('phone1')) {
        cols.push('phone1');
        vals.push(data.phone ?? '');
      }
      if (bpCols.has('email')) {
        cols.push('email');
        vals.push(data.email ?? '');
      }
      if (bpCols.has('address_street')) {
        cols.push('address_street');
        vals.push('');
      }
      if (bpCols.has('py_city_name')) {
        cols.push('py_city_name');
        vals.push(data.city);
      }
      if (bpCols.has('py_department_code')) {
        cols.push('py_department_code');
        vals.push(data.departmentCode);
      }
      if (bpCols.has('remarks')) {
        cols.push('remarks');
        vals.push(data.notes);
      }
      if (bpCols.has('created_by')) {
        cols.push('created_by');
        vals.push(ctx.userId);
      }
      if (bpCols.has('updated_by')) {
        cols.push('updated_by');
        vals.push(ctx.userId);
      }

      const placeholders = vals.map((_, idx) => `$${idx + 1}`).join(', ');
      const ins = await client.query(
        `INSERT INTO bp_master (${cols.join(', ')})
         VALUES (${placeholders})
         RETURNING *`,
        vals
      );
      return this.mapBpSummaryRow(ins.rows[0]);
    });

    let opportunity: CrmOpportunityDto | null = null;
    if (data.createOpportunity) {
      opportunity = await this.createOpportunity(ctx, {
        oppType: 'SALES',
        name: data.opportunityName,
        bpId: leadBp.bpId,
        currencyCode: data.currencyCode,
        potentialAmtDoc: data.estimatedAmount,
        infoSourceId: input.infoSourceId ?? null,
        salespersonId: effSalespersonId,
        remarks: data.notes,
      });
    }

    return { leadBp, opportunity };
  }

  async bulkImportLeads(
    ctx: Mod02Context,
    rows: readonly CrmBulkImportLeadRow[],
    options?: { createOpportunity?: boolean; skipDuplicates?: boolean }
  ): Promise<{
    importedCount: number;
    skippedDuplicates: number;
    errors: Array<{ rowNumber: number; message: string }>;
  }> {
    if (!Array.isArray(rows) || rows.length === 0) {
      throw new Mod03ApiError(
        422,
        'CRM_IMPORT_EMPTY',
        'No se encontraron filas válidas para importar.'
      );
    }
    if (rows.length > 100) {
      throw new Mod03ApiError(
        422,
        'CRM_IMPORT_LIMIT_EXCEEDED',
        'El límite por lote es de 100 prospectos.'
      );
    }

    const skipDuplicates = options?.skipDuplicates !== false;
    const createOpportunity = options?.createOpportunity !== false;
    let importedCount = 0;
    let skippedDuplicates = 0;
    const errors: Array<{ rowNumber: number; message: string }> = [];

    for (const row of rows) {
      try {
        await this.createQuickLead(ctx, {
          contactOrCompanyName: row.contactOrCompanyName,
          phone: row.phone,
          email: row.email,
          city: row.city,
          taxId: row.taxId,
          estimatedAmount: row.estimatedAmount,
          currencyCode: row.currencyCode,
          notes: row.notes,
          createOpportunity,
          allowDuplicate: !skipDuplicates,
        });
        importedCount += 1;
      } catch (err) {
        if (err instanceof Mod03ApiError && err.code === 'CRM_DUPLICATE_LEAD') {
          skippedDuplicates += 1;
          continue;
        }
        errors.push({
          rowNumber: row.rowNumber,
          message: err instanceof Error ? err.message : 'Error al importar fila.',
        });
      }
    }

    return { importedCount, skippedDuplicates, errors };
  }

  async qualifyLead(
    ctx: Mod02Context,
    bpId: number,
    input: CrmQualifyLeadInput
  ): Promise<{
    bp: CrmBusinessPartnerSummaryDto;
    opportunity: CrmOpportunityDto;
  }> {
    if (!Number.isInteger(bpId) || bpId <= 0) {
      throw new Mod03ApiError(400, 'CRM_INVALID_BP_ID', 'Identificador de prospecto inválido.');
    }

    const validated = validateLeadQualificationInput(input);
    if (!validated.ok || !validated.data) {
      throw new Mod03ApiError(
        422,
        'CRM_LEAD_QUALIFY_INVALID',
        validated.error ?? 'Datos inválidos para calificar el prospecto.'
      );
    }

    await this.ensureCompanyCrmBootstrapped(ctx);
    const data = validated.data;

    const updatedMeta = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const bpRes = await client.query(
        `SELECT *
           FROM bp_master
          WHERE company_id = $1 AND bp_id = $2
          FOR UPDATE`,
        [ctx.companyId, bpId]
      );
      if (!bpRes.rows.length) {
        throw new Mod03ApiError(404, 'CRM_BP_NOT_FOUND', 'Prospecto no encontrado.');
      }

      const current = bpRes.rows[0];
      if (String(current.bp_type ?? '').toUpperCase() === 'VENDOR') {
        throw new Mod03ApiError(
          422,
          'CRM_INVALID_BP_TYPE',
          'Los Proveedores ERP no pueden calificarse ni operarse desde el CRM Comercial.'
        );
      }
      await this.assertBpVisibleInScopeInTx(client, ctx, bpId, current.created_by);
      const bpCols = await this.getBpMasterColumnsInTx(client);
      const curType = String(current.bp_type);
      if (data.promoteToCustomer && curType !== 'LEAD' && curType !== 'CUSTOMER') {
        throw new Mod03ApiError(
          409,
          'BP_IMMUTABLE_TYPE',
          `No se puede convertir un socio de tipo '${curType}' a Cliente.`
        );
      }
      const nextBpType = data.promoteToCustomer ? 'CUSTOMER' : curType;
      const nextTaxId = data.normalizedTaxId ?? (current.tax_id ? String(current.tax_id) : '');
      if (data.fiscalDocType !== 'INNOMINADO' && nextTaxId.trim().length > 0) {
        const dupTax = await client.query(
          `SELECT bp_code FROM bp_master
           WHERE company_id = $1 AND bp_id <> $2 AND tax_id IS NOT NULL AND LOWER(TRIM(tax_id)) = LOWER($3)
           LIMIT 1`,
          [ctx.companyId, bpId, nextTaxId.trim()]
        );
        if (dupTax.rows.length) {
          throw new Mod03ApiError(
            409,
            'BP_DUPLICATE_TAX_ID',
            `Ya existe otro socio ('${String(dupTax.rows[0].bp_code)}') con el documento '${nextTaxId.trim()}'.`
          );
        }
      }

      const setClauses: string[] = ['bp_type = $3', 'tax_id = $4'];
      const vals: unknown[] = [ctx.companyId, bpId, nextBpType, nextTaxId];

      if (bpCols.has('tax_doc_type') && data.normalizedTaxId) {
        vals.push(data.fiscalDocType);
        setClauses.push(`tax_doc_type = $${vals.length}`);
      }
      if (bpCols.has('remarks') && data.notes !== null && data.notes !== undefined) {
        vals.push(data.notes);
        setClauses.push(`remarks = $${vals.length}`);
      }
      if (bpCols.has('updated_by')) {
        vals.push(ctx.userId);
        setClauses.push(`updated_by = $${vals.length}`);
      }

      const upd = await client.query(
        `UPDATE bp_master
            SET ${setClauses.join(', ')}
          WHERE company_id = $1 AND bp_id = $2
          RETURNING *`,
        vals
      );

      const existingOppRes = await client.query(
        `SELECT opp_id
           FROM crm_opportunities
          WHERE company_id = $1
            AND bp_id = $2
            AND status = 'OPEN'
            AND ($3::BIGINT IS NULL OR opp_id = $3)
          ORDER BY opp_id DESC
          LIMIT 1`,
        [ctx.companyId, bpId, input.opportunityId ?? null]
      );

      return {
        existingOppId: existingOppRes.rows.length ? Number(existingOppRes.rows[0].opp_id) : null,
        bp: this.mapBpSummaryRow(upd.rows[0]),
      };
    });

    let opportunity: CrmOpportunityDto;
    if (updatedMeta.existingOppId) {
      opportunity = await this.updateOpportunity(ctx, updatedMeta.existingOppId, {
        ...(data.opportunityName ? { name: data.opportunityName } : {}),
        predictedClosingDate: data.predictedClosingDate,
        currencyCode: data.currencyCode,
        ...(data.estimatedAmount !== null ? { potentialAmtDoc: data.estimatedAmount } : {}),
        ...(data.notes ? { remarks: data.notes } : {}),
      });
      if (data.stageDefId && opportunity.currentStageDefId !== data.stageDefId) {
        opportunity = await this.advanceOpportunityStage(ctx, updatedMeta.existingOppId, {
          stageDefId: data.stageDefId,
          closingDate: data.predictedClosingDate,
          potentialAmtDoc: data.estimatedAmount ?? opportunity.potentialAmtDoc,
        });
      }
    } else {
      opportunity = await this.createOpportunity(ctx, {
        oppType: 'SALES',
        name: data.opportunityName ?? updatedMeta.bp.bpName,
        bpId: updatedMeta.bp.bpId,
        currencyCode: data.currencyCode,
        predictedClosingDate: data.predictedClosingDate,
        potentialAmtDoc: data.estimatedAmount ?? 0,
        remarks: data.notes ?? updatedMeta.bp.remarks,
        ...(data.stageDefId ? { initialStage: { stageDefId: data.stageDefId } } : {}),
      });
    }

    return { bp: updatedMeta.bp, opportunity };
  }

  private async assertBpVisibleInScopeInTx(
    client: PoolClient,
    ctx: Mod02Context,
    bpId: number,
    bpCreatedBy: unknown
  ): Promise<void> {
    const scope = ctx.dataScope ?? 'COMPANY';
    if (scope === 'COMPANY') return;

    const allowedBranches = ctx.allowedBranchIds ?? [];
    if (scope === 'BRANCH' && allowedBranches.length === 0) {
      throw new Mod03ApiError(
        403,
        'CRM_SCOPE_FORBIDDEN',
        'No tenés sucursales asignadas para acceder a este contacto.'
      );
    }

    if (scope === 'OWN') {
      if (Number(bpCreatedBy) === ctx.userId) return;
      const oppRes = await client.query(
        `SELECT 1 FROM crm_opportunities
          WHERE company_id = $1 AND bp_id = $2
            AND (salesperson_id = $3 OR owner_employee_id = $3 OR created_by = $3)
          LIMIT 1`,
        [ctx.companyId, bpId, ctx.userId]
      );
      if (oppRes.rows.length > 0) return;
      throw new Mod03ApiError(
        403,
        'CRM_SCOPE_FORBIDDEN',
        'No tenés permiso para operar este contacto fuera de tu alcance asignado.'
      );
    }

    if (scope === 'BRANCH') {
      const oppRes = await client.query(
        `SELECT branch_id, created_by FROM crm_opportunities
          WHERE company_id = $1 AND bp_id = $2
          LIMIT 25`,
        [ctx.companyId, bpId]
      );
      if (oppRes.rows.length === 0 && Number(bpCreatedBy) === ctx.userId) {
        return;
      }
      const allowed = oppRes.rows.some(
        (r) =>
          (r.branch_id !== null && allowedBranches.includes(Number(r.branch_id))) ||
          (r.branch_id === null && Number(r.created_by) === ctx.userId)
      );
      if (!allowed) {
        throw new Mod03ApiError(
          403,
          'CRM_SCOPE_FORBIDDEN',
          'No tenés permiso para operar este contacto fuera de tus sucursales asignadas.'
        );
      }
    }
  }

  async updateBusinessPartner(
    ctx: Mod02Context,
    bpId: number,
    input: {
      bpName?: string;
      phone?: string | null;
      email?: string | null;
      city?: string | null;
      taxDocType?: CrmLeadFiscalMode;
      taxId?: string | null;
      bpType?: 'LEAD' | 'CUSTOMER';
      remarks?: string | null;
    }
  ): Promise<CrmBusinessPartnerSummaryDto> {
    if (!Number.isInteger(bpId) || bpId <= 0) {
      throw new Mod03ApiError(400, 'CRM_INVALID_BP_ID', 'Identificador de contacto inválido.');
    }
    await this.ensureCompanyCrmBootstrapped(ctx);

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const curRes = await client.query(
        `SELECT * FROM bp_master WHERE company_id = $1 AND bp_id = $2 FOR UPDATE`,
        [ctx.companyId, bpId]
      );
      if (!curRes.rows.length) {
        throw new Mod03ApiError(404, 'CRM_BP_NOT_FOUND', 'Contacto no encontrado.');
      }
      const current = curRes.rows[0];
      if (String(current.bp_type ?? '').toUpperCase() === 'VENDOR') {
        throw new Mod03ApiError(
          422,
          'CRM_INVALID_BP_TYPE',
          'Los Proveedores ERP solo pueden editarse desde Finanzas / Socios de Negocio.'
        );
      }
      await this.assertBpVisibleInScopeInTx(client, ctx, bpId, current.created_by);

      const bpCols = await this.getBpMasterColumnsInTx(client);
      const setClauses: string[] = [];
      const vals: unknown[] = [ctx.companyId, bpId];

      if (input.bpName !== undefined) {
        const cleanName = input.bpName.trim();
        if (cleanName.length < 2) {
          throw new Mod03ApiError(422, 'CRM_BP_NAME_INVALID', 'El nombre debe tener al menos 2 caracteres.');
        }
        vals.push(cleanName);
        setClauses.push(`bp_name = $${vals.length}`);
      }

      if (input.bpType !== undefined) {
        const currentType = String(current.bp_type ?? '').toUpperCase();
        const rawNextType = String(input.bpType).toUpperCase().trim();
        if (rawNextType !== 'LEAD' && rawNextType !== 'CUSTOMER') {
          throw new Mod03ApiError(
            422,
            'CRM_BP_TYPE_INVALID',
            `Tipo de socio '${rawNextType}' inválido en CRM (use LEAD o CUSTOMER).`
          );
        }
        const nextType = rawNextType;
        if (currentType !== nextType && !(currentType === 'LEAD' && nextType === 'CUSTOMER')) {
          throw new Mod03ApiError(
            409,
            'BP_IMMUTABLE_TYPE',
            'No se puede cambiar el tipo de socio una vez creado (solo se permite convertir LEAD a CUSTOMER).'
          );
        }
        vals.push(nextType);
        setClauses.push(`bp_type = $${vals.length}`);
      }

      if (input.phone !== undefined) {
        const cleanPhone = (input.phone ?? '').trim();
        if (bpCols.has('phone')) {
          vals.push(cleanPhone);
          setClauses.push(`phone = $${vals.length}`);
        }
        if (bpCols.has('phone1')) {
          vals.push(cleanPhone);
          setClauses.push(`phone1 = $${vals.length}`);
        }
      }

      if (input.email !== undefined) {
        const cleanEmail = (input.email ?? '').trim();
        if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          throw new Mod03ApiError(422, 'CRM_BP_EMAIL_INVALID', 'El formato de correo electrónico no es válido.');
        }
        if (bpCols.has('email')) {
          vals.push(cleanEmail);
          setClauses.push(`email = $${vals.length}`);
        }
      }

      if (input.city !== undefined && bpCols.has('py_city_name')) {
        vals.push((input.city ?? '').trim() || null);
        setClauses.push(`py_city_name = $${vals.length}`);
      }

      if (input.remarks !== undefined && bpCols.has('remarks')) {
        vals.push((input.remarks ?? '').trim() || null);
        setClauses.push(`remarks = $${vals.length}`);
      }

      if (input.taxId !== undefined || input.taxDocType !== undefined) {
        const curDocType = String(current.tax_doc_type ?? 'INNOMINADO').toUpperCase();
        const fallbackMode: CrmLeadFiscalMode =
          curDocType === 'RUC' || curDocType === 'CI' ? curDocType : 'INNOMINADO';
        const mode: CrmLeadFiscalMode = input.taxDocType ?? fallbackMode;
        const rawTax = (input.taxId !== undefined ? (input.taxId ?? '') : String(current.tax_id ?? '')).trim();
        let nextTax = rawTax;
        if ((mode === 'RUC' || mode === 'CI') && !rawTax) {
          throw new Mod03ApiError(
            422,
            'CRM_INVALID_PY_TAX_ID',
            'Ingresá el número de documento o seleccioná "Sin documento".'
          );
        }
        if (mode === 'RUC' && rawTax) {
          const check = validateParaguayPartnerIdentity('RUC', rawTax);
          if (!check.valid) {
            throw new Mod03ApiError(422, 'CRM_INVALID_PY_TAX_ID', check.error ?? 'RUC inválido.');
          }
          nextTax = check.formatted;
        } else if (mode === 'CI' && rawTax) {
          const check = validateParaguayPartnerIdentity('CI', rawTax);
          if (!check.valid) {
            throw new Mod03ApiError(422, 'CRM_INVALID_PY_TAX_ID', check.error ?? 'Cédula inválida.');
          }
          nextTax = check.formatted;
        } else if (mode === 'INNOMINADO') {
          nextTax = '';
        }
        if (mode !== 'INNOMINADO' && nextTax.trim().length > 0) {
          const dupTax = await client.query(
            `SELECT bp_code FROM bp_master
             WHERE company_id = $1 AND bp_id <> $2 AND tax_id IS NOT NULL AND LOWER(TRIM(tax_id)) = LOWER($3)
             LIMIT 1`,
            [ctx.companyId, bpId, nextTax.trim()]
          );
          if (dupTax.rows.length) {
            throw new Mod03ApiError(
              409,
              'BP_DUPLICATE_TAX_ID',
              `Ya existe otro socio ('${String(dupTax.rows[0].bp_code)}') con el documento '${nextTax.trim()}'.`
            );
          }
        }
        if (bpCols.has('tax_id')) {
          vals.push(nextTax);
          setClauses.push(`tax_id = $${vals.length}`);
        }
        if (bpCols.has('tax_doc_type') && input.taxDocType) {
          vals.push(input.taxDocType);
          setClauses.push(`tax_doc_type = $${vals.length}`);
        }
      }

      if (setClauses.length === 0) {
        return this.mapBpSummaryRow(current);
      }

      if (bpCols.has('updated_by')) {
        vals.push(ctx.userId);
        setClauses.push(`updated_by = $${vals.length}`);
      }
      if (bpCols.has('updated_at')) {
        setClauses.push('updated_at = NOW()');
      }

      const upd = await client.query(
        `UPDATE bp_master
            SET ${setClauses.join(', ')}
          WHERE company_id = $1 AND bp_id = $2
          RETURNING *`,
        vals
      );
      return this.mapBpSummaryRow(upd.rows[0]);
    });
  }

  private mapContactPersonRow(r: Record<string, unknown>): CrmContactPersonDto {
    const first = r.first_name ? String(r.first_name).trim() : '';
    const last = r.last_name ? String(r.last_name).trim() : null;
    const fullName = [first, last].filter(Boolean).join(' ').trim() || String(r.contact_code);
    return {
      contactId: Number(r.contact_id),
      bpId: Number(r.bp_id),
      contactCode: String(r.contact_code),
      fullName,
      firstName: first || fullName,
      lastName: last,
      position: r.position ? String(r.position) : null,
      phone: r.phone1 ? String(r.phone1) : null,
      mobilePhone: r.mobile_phone ? String(r.mobile_phone) : null,
      email: r.email ? String(r.email) : null,
      isDefault: Boolean(r.is_default),
      remarks: r.remarks ? String(r.remarks) : null,
    };
  }

  async listContactPersons(ctx: Mod02Context, bpId: number): Promise<CrmContactPersonDto[]> {
    if (!Number.isInteger(bpId) || bpId <= 0) {
      throw new Mod03ApiError(400, 'CRM_INVALID_BP_ID', 'Identificador de contacto inválido.');
    }
    await this.ensureCompanyCrmBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const bpRes = await client.query(
        `SELECT bp_id, created_by FROM bp_master WHERE company_id = $1 AND bp_id = $2`,
        [ctx.companyId, bpId]
      );
      if (!bpRes.rows.length) {
        throw new Mod03ApiError(404, 'CRM_BP_NOT_FOUND', 'Contacto no encontrado.');
      }
      await this.assertBpVisibleInScopeInTx(client, ctx, bpId, bpRes.rows[0].created_by);

      const res = await client.query(
        `SELECT contact_id, bp_id, contact_code, first_name, last_name, position,
                phone1, mobile_phone, email, is_default, remarks
           FROM bp_contacts
          WHERE company_id = $1 AND bp_id = $2 AND is_active = TRUE
          ORDER BY is_default DESC, contact_id ASC
          LIMIT 100`,
        [ctx.companyId, bpId]
      );
      return res.rows.map((r) => this.mapContactPersonRow(r));
    });
  }

  async createContactPerson(
    ctx: Mod02Context,
    bpId: number,
    input: {
      fullName: string;
      position?: string | null;
      phone?: string | null;
      email?: string | null;
      isDefault?: boolean;
      remarks?: string | null;
    }
  ): Promise<CrmContactPersonDto> {
    if (!Number.isInteger(bpId) || bpId <= 0) {
      throw new Mod03ApiError(400, 'CRM_INVALID_BP_ID', 'Identificador de contacto inválido.');
    }
    const cleanName = (input.fullName ?? '').trim();
    if (cleanName.length < 2) {
      throw new Mod03ApiError(422, 'CRM_CONTACT_NAME_REQUIRED', 'Ingresá el nombre de la persona de contacto.');
    }
    const cleanEmail = (input.email ?? '').trim() || null;
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new Mod03ApiError(422, 'CRM_BP_EMAIL_INVALID', 'El formato del correo no es válido.');
    }

    await this.ensureCompanyCrmBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const bpRes = await client.query(
        `SELECT bp_id, created_by FROM bp_master WHERE company_id = $1 AND bp_id = $2 FOR UPDATE`,
        [ctx.companyId, bpId]
      );
      if (!bpRes.rows.length) {
        throw new Mod03ApiError(404, 'CRM_BP_NOT_FOUND', 'Empresa/contacto no encontrado.');
      }
      await this.assertBpVisibleInScopeInTx(client, ctx, bpId, bpRes.rows[0].created_by);

      if (input.isDefault) {
        await client.query(
          `UPDATE bp_contacts SET is_default = FALSE WHERE company_id = $1 AND bp_id = $2`,
          [ctx.companyId, bpId]
        );
      }

      const parts = cleanName.split(/\s+/);
      const firstName = parts[0].slice(0, 80);
      const lastName = parts.length > 1 ? parts.slice(1).join(' ').slice(0, 80) : null;
      const contactCode = `CP-${Date.now().toString(36).toUpperCase().slice(-6)}${Math.floor(
        Math.random() * 90 + 10
      )}`;
      const cleanPhone = (input.phone ?? '').trim() || null;

      const ins = await client.query(
        `INSERT INTO bp_contacts
           (company_id, bp_id, contact_code, first_name, last_name, position,
            phone1, mobile_phone, email, is_default, is_active, remarks)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,TRUE,$11)
         RETURNING contact_id, bp_id, contact_code, first_name, last_name, position,
                   phone1, mobile_phone, email, is_default, remarks`,
        [
          ctx.companyId,
          bpId,
          contactCode,
          firstName,
          lastName,
          (input.position ?? '').trim() || null,
          cleanPhone,
          cleanPhone,
          cleanEmail,
          Boolean(input.isDefault),
          (input.remarks ?? '').trim() || null,
        ]
      );
      return this.mapContactPersonRow(ins.rows[0]);
    });
  }

  async deleteContactPerson(
    ctx: Mod02Context,
    bpId: number,
    contactId: number
  ): Promise<{ deleted: boolean }> {
    if (!Number.isInteger(bpId) || bpId <= 0 || !Number.isInteger(contactId) || contactId <= 0) {
      throw new Mod03ApiError(400, 'CRM_INVALID_CONTACT_ID', 'Identificador inválido.');
    }
    await this.ensureCompanyCrmBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const bpRes = await client.query(
        `SELECT bp_id, created_by FROM bp_master WHERE company_id = $1 AND bp_id = $2`,
        [ctx.companyId, bpId]
      );
      if (!bpRes.rows.length) {
        throw new Mod03ApiError(404, 'CRM_BP_NOT_FOUND', 'Contacto no encontrado.');
      }
      await this.assertBpVisibleInScopeInTx(client, ctx, bpId, bpRes.rows[0].created_by);

      const upd = await client.query(
        `UPDATE bp_contacts
            SET is_active = FALSE, is_default = FALSE
          WHERE company_id = $1 AND bp_id = $2 AND contact_id = $3 AND is_active = TRUE
          RETURNING contact_id`,
        [ctx.companyId, bpId, contactId]
      );
      if (!upd.rows.length) {
        throw new Mod03ApiError(404, 'CRM_CONTACT_PERSON_NOT_FOUND', 'Persona de contacto no encontrada.');
      }
      return { deleted: true };
    });
  }
}
