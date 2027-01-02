import type { Pool, PoolClient } from 'pg';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import { readBootstrapSqlOrThrow } from '@/modules/shared/runtime-schema-guard';
import {
  getMod02Pool,
  isoDate,
  lookupExchangeRateInTx,
  withMod02CompanyTx,
  type Mod02Context,
} from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import {
  ensureInvWarehouseInTx,
  mirrorStockDeltaToMod09InTx,
  mirrorWarehouseTransferToMod09InTx,
  resolveDefaultWarehouseCodeInTx,
  syncMod09CatalogToOperationalInTx,
} from '@/modules/inventory/mod09-operational-sync';
import { Mod12MrpPgService } from '@/modules/mrp/mod12-postgres.service';
import { Mod05SalesPgService } from '@/modules/sales/mod05-postgres.service';
import { nextAtomicDocNumInTx } from '@/modules/shared/erp-doc-sequence';
import type { SalesDocHeaderSummaryDto, SalesLineInput } from '@/modules/sales/mod05-shared';
import {
  addBusinessDuration,
  addMonthsToIsoDate,
  computeContractExpenseCoverage,
  countBusinessSeconds,
  DEFAULT_WEEKDAY_COVERAGE,
  Mod13ApiError,
  slaDurationToSeconds,
  type ContractCoveragePolicy,
  type SvcCallCategory,
  type SvcCallPriority,
  type SvcCardType,
  type SvcContractClass,
  type SvcContractStatus,
  type SvcContractType,
  type SvcCoverageWindow,
  type SvcEquipmentStatus,
  type SvcExpenseCategory,
  type SvcSlaTimeUnit,
  type SvcSolutionStatus,
  type SvcTransferDirection,
} from './mod13-shared';

let mod13SchemaInitPromise: Promise<void> | null = null;

const SVC_DATE_COLUMNS = [
  'start_date',
  'end_date',
  'termination_date',
  'delivery_date',
  'warranty_start_date',
  'warranty_end_date',
  'contract_end_date_snap',
  'doc_posting_date',
  'line_start_date',
  'line_end_date',
] as const;

const SVC_TS_COLUMNS = [
  'opened_at',
  'response_due_at',
  'responded_at',
  'resolution_due_at',
  'closed_at',
  'sla_paused_since',
  'paused_at',
  'resumed_at',
  'scheduled_start',
  'scheduled_end',
  'actual_checkin_at',
  'actual_checkout_at',
  'created_at',
  'updated_at',
  'linked_at',
] as const;

function normalizeSvcRowDates<T extends Record<string, unknown>>(row: T): T {
  const copy: Record<string, unknown> = { ...row };
  for (const col of SVC_DATE_COLUMNS) {
    if (copy[col] instanceof Date || (typeof copy[col] === 'string' && copy[col])) {
      copy[col] = isoDate(copy[col]);
    }
  }
  for (const col of SVC_TS_COLUMNS) {
    if (copy[col] instanceof Date) {
      copy[col] = (copy[col] as Date).toISOString();
    }
  }
  return copy as T;
}

export class Mod13ServicePgService {
  private readonly pool: Pool;
  private readonly finance: Mod02FinancePgService;
  private readonly mrp: Mod12MrpPgService;
  private readonly bootstrappedCompanies = new Set<number>();

  constructor(pool?: Pool) {
    this.pool = pool ?? getMod02Pool();
    this.finance = new Mod02FinancePgService(this.pool);
    this.mrp = new Mod12MrpPgService(this.pool);
  }

  getPool(): Pool {
    return this.pool;
  }

  async ensureMod13SchemaInitialized(): Promise<void> {
    if (!mod13SchemaInitPromise) {
      mod13SchemaInitPromise = (async () => {
        const [chkTbl, chkCol] = await Promise.all([
          this.pool.query(
            `SELECT 1 FROM information_schema.tables
             WHERE table_schema = 'public' AND table_name = 'svc_monitor_outbox'
             LIMIT 1`
          ),
          this.pool.query(
            `SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'demo_items' AND column_name = 'tracking_method'
             LIMIT 1`
          ),
        ]);
        if (chkTbl.rows.length > 0 && chkCol.rows.length > 0) return;

        await this.mrp.ensureMod12SchemaInitialized();
        const ddl = readBootstrapSqlOrThrow(
          'prisma/erp_mod13_service.sql',
          'tablas Servicio Postventa (Mod 13)'
        );
        await this.pool.query(ddl);
      })().catch((err) => {
        mod13SchemaInitPromise = null;
        throw err;
      });
    }
    return mod13SchemaInitPromise;
  }

  async ensureCompanyServiceBootstrapped(ctx: Mod02Context): Promise<void> {
    if (this.bootstrappedCompanies.has(ctx.companyId)) return;
    await this.ensureMod13SchemaInitialized();
    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const ex = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM svc_call_statuses WHERE company_id = $1`,
        [ctx.companyId]
      );
      if (Number(ex.rows[0]?.cnt ?? 0) >= 5) return;

      // Colas por defecto
      const queues = [
        { code: 'COLA-NIVEL-1', desc: 'Mesa de Ayuda y Soporte Nivel 1', email: 'soporte-n1@sitto.local' },
        { code: 'COLA-CAMPO-IND', desc: 'Ingeniería y Soporte en Campo', email: 'campo@sitto.local' },
      ];
      for (const q of queues) {
        const insQ = await client.query(
          `INSERT INTO svc_queues (company_id, queue_code, description, manager_user_id, email)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (company_id, queue_code) DO NOTHING
           RETURNING queue_id`,
          [ctx.companyId, q.code, q.desc, ctx.userId, q.email]
        );
        if (insQ.rows.length > 0) {
          await client.query(
            `INSERT INTO svc_queue_members (company_id, queue_id, user_id)
             VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
            [ctx.companyId, Number(insQ.rows[0].queue_id), ctx.userId]
          );
        }
      }

      // Orígenes y Tipos de Llamada por lotes
      await client.query(
        `INSERT INTO svc_origins (company_id, name, description)
         SELECT $1, o, 'Canal ' || o FROM unnest($2::text[]) AS o
         ON CONFLICT (company_id, name) DO NOTHING`,
        [ctx.companyId, ['Teléfono', 'Email', 'Portal Web', 'WhatsApp', 'Presencial']]
      );
      await client.query(
        `INSERT INTO svc_call_types (company_id, name, description)
         SELECT $1, c, c FROM unnest($2::text[]) AS c
         ON CONFLICT (company_id, name) DO NOTHING`,
        [ctx.companyId, ['Garantía', 'Mantenimiento Preventivo', 'Avería', 'Instalación', 'Reclamo Proveedor']]
      );

      // Tipos y Subtipos de Problema
      const ptDefs = [
        { name: 'Eléctrico', subs: ['Sobrecarga / Cortocircuito', 'Variador de Frecuencia / PLC'] },
        { name: 'Mecánico', subs: ['Desgaste Rodamiento / Sello', 'Compresor / Bomba'] },
        { name: 'Software / Telemetría', subs: ['Calibración Sensor', 'Firmware / Red'] },
      ];
      for (const pt of ptDefs) {
        const ptRes = await client.query(
          `INSERT INTO svc_problem_types (company_id, name, description)
           VALUES ($1, $2, $3)
           ON CONFLICT (company_id, name) DO UPDATE SET name = EXCLUDED.name
           RETURNING problem_type_id`,
          [ctx.companyId, pt.name, `Incidencia categoría ${pt.name}`]
        );
        const ptId = Number(ptRes.rows[0].problem_type_id);
        await client.query(
          `INSERT INTO svc_problem_subtypes (company_id, problem_type_id, name, description)
           SELECT $1, $2, s, s FROM unnest($3::text[]) AS s
           ON CONFLICT DO NOTHING`,
          [ctx.companyId, ptId, pt.subs]
        );
      }

      // Estados de Llamada (con pausa SLA y cierre obligatorio)
      await client.query(
        `INSERT INTO svc_call_statuses (
           company_id, status_code, name, is_system_status, is_closed_status,
           pauses_sla_clock, requires_resolution_txt, sort_order
         )
         SELECT $1, code, name, TRUE, is_closed, pauses, req_res, sort_ord
         FROM unnest($2::text[], $3::text[], $4::boolean[], $5::boolean[], $6::boolean[], $7::int[])
           AS t(code, name, is_closed, pauses, req_res, sort_ord)
         ON CONFLICT (company_id, status_code) DO NOTHING`,
        [
          ctx.companyId,
          ['OPEN', 'IN_PROGRESS', 'PENDING_CUSTOMER', 'PENDING_PARTS', 'CLOSED'],
          ['Abierta', 'En Proceso', 'Esperando Cliente', 'Pendiente Repuesto', 'Cerrada'],
          [false, false, false, false, true],
          [false, false, true, true, false],
          [false, false, false, false, true],
          [10, 20, 30, 40, 90],
        ]
      );

      // Plantillas de Contrato SLA
      const defaultHours = {
        '1': { enabled: true, from: '08:00:00', to: '18:00:00' },
        '2': { enabled: true, from: '08:00:00', to: '18:00:00' },
        '3': { enabled: true, from: '08:00:00', to: '18:00:00' },
        '4': { enabled: true, from: '08:00:00', to: '18:00:00' },
        '5': { enabled: true, from: '08:00:00', to: '18:00:00' },
        '6': { enabled: false, from: '08:00:00', to: '12:00:00' },
        '7': { enabled: false, from: '08:00:00', to: '12:00:00' },
      };
      const vipHours = {
        '1': { enabled: true, from: '00:00:00', to: '23:59:59' },
        '2': { enabled: true, from: '00:00:00', to: '23:59:59' },
        '3': { enabled: true, from: '00:00:00', to: '23:59:59' },
        '4': { enabled: true, from: '00:00:00', to: '23:59:59' },
        '5': { enabled: true, from: '00:00:00', to: '23:59:59' },
        '6': { enabled: true, from: '00:00:00', to: '23:59:59' },
        '7': { enabled: true, from: '00:00:00', to: '23:59:59' },
      };

      const templates = [
        {
          code: 'GARANTIA-12M',
          name: 'Garantía Estándar Fabricante 12 Meses',
          cls: 'WARRANTY',
          dur: 12,
          resp: 4,
          res: 24,
          pPct: 100,
          lPct: 100,
          tPct: 0,
          incParts: true,
          incLabor: true,
          incTravel: false,
          hol: false,
          hrs: defaultHours,
        },
        {
          code: 'SLA-ESTANDAR-8X5',
          name: 'Contrato SLA Estándar Lunes a Viernes 8x5',
          cls: 'REGULAR',
          dur: 12,
          resp: 4,
          res: 12,
          pPct: 50,
          lPct: 100,
          tPct: 0,
          incParts: true,
          incLabor: true,
          incTravel: false,
          hol: false,
          hrs: defaultHours,
        },
        {
          code: 'SLA-VIP-24X7',
          name: 'Contrato VIP Crítico 24/7 + Feriados',
          cls: 'VIP',
          dur: 24,
          resp: 2,
          res: 6,
          pPct: 100,
          lPct: 100,
          tPct: 100,
          incParts: true,
          incLabor: true,
          incTravel: true,
          hol: true,
          hrs: vipHours,
        },
      ];
      for (const t of templates) {
        await client.query(
          `INSERT INTO svc_contract_templates (
             company_id, template_code, name, contract_class, duration_months,
             response_time_val, response_time_unit, resolution_time_val, resolution_time_unit,
             include_parts, include_labor, include_travel,
             parts_discount_pct, labor_discount_pct, travel_discount_pct,
             include_holidays, default_hours_json
           ) VALUES ($1, $2, $3, $4, $5, $6, 'HOURS', $7, 'HOURS', $8, $9, $10, $11, $12, $13, $14, $15::jsonb)
           ON CONFLICT (company_id, template_code) DO NOTHING`,
          [
            ctx.companyId,
            t.code,
            t.name,
            t.cls,
            t.dur,
            t.resp,
            t.res,
            t.incParts,
            t.incLabor,
            t.incTravel,
            t.pPct,
            t.lPct,
            t.tPct,
            t.hol,
            JSON.stringify(t.hrs),
          ]
        );
      }

      // Almacenes base para Van Stock en mrp_warehouses + inv_warehouses
      await client.query(
        `INSERT INTO mrp_warehouses (company_id, warehouse_code, name, is_nettable)
         SELECT $1, wc::erp_code, wn, TRUE
         FROM unnest($2::text[], $3::text[]) AS w(wc, wn)
         ON CONFLICT (company_id, warehouse_code) DO NOTHING`,
        [ctx.companyId, ['ALM-CENTRAL', 'ALM-VAN-TEC18'], ['Almacén Central Repuestos', 'Furgoneta Móvil Técnico #18']]
      );
      await ensureInvWarehouseInTx(client, ctx.companyId, 'ALM-CENTRAL', 'Almacén Central Repuestos');
      await ensureInvWarehouseInTx(client, ctx.companyId, 'ALM-VAN-TEC18', 'Furgoneta Móvil Técnico #18');
    });
    this.bootstrappedCompanies.add(ctx.companyId);
  }

  // --------------------------------------------------------------------------
  // 1. Overview & Setup Catalogs
  // --------------------------------------------------------------------------

  async getOverview(ctx: Mod02Context) {
    await this.ensureCompanyServiceBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const queues = await client.query(`SELECT * FROM svc_queues WHERE company_id = $1 ORDER BY queue_id ASC`, [ctx.companyId]);
      const origins = await client.query(`SELECT * FROM svc_origins WHERE company_id = $1 ORDER BY origin_id ASC`, [ctx.companyId]);
      const problemTypes = await client.query(`SELECT * FROM svc_problem_types WHERE company_id = $1 ORDER BY problem_type_id ASC`, [ctx.companyId]);
      const problemSubtypes = await client.query(`SELECT * FROM svc_problem_subtypes WHERE company_id = $1 ORDER BY problem_subtype_id ASC`, [ctx.companyId]);
      const callTypes = await client.query(`SELECT * FROM svc_call_types WHERE company_id = $1 ORDER BY call_type_id ASC`, [ctx.companyId]);
      const statuses = await client.query(`SELECT * FROM svc_call_statuses WHERE company_id = $1 ORDER BY sort_order ASC, status_id ASC`, [ctx.companyId]);
      const contractTemplates = await client.query(`SELECT * FROM svc_contract_templates WHERE company_id = $1 ORDER BY template_id ASC`, [ctx.companyId]);
      const callsSummary = await client.query(
        `SELECT COUNT(*)::INT AS total_calls,
                COUNT(*) FILTER (WHERE st.is_closed_status = FALSE)::INT AS open_calls,
                COUNT(*) FILTER (WHERE st.is_closed_status = FALSE AND c.sla_paused_since IS NOT NULL)::INT AS paused_calls,
                COUNT(*) FILTER (WHERE st.is_closed_status = FALSE AND c.resolution_due_at IS NOT NULL AND c.resolution_due_at < NOW() AND c.sla_paused_since IS NULL)::INT AS breached_calls
         FROM svc_calls c
         JOIN svc_call_statuses st ON st.status_id = c.status_id
         WHERE c.company_id = $1`,
        [ctx.companyId]
      );
      const equipCount = await client.query(`SELECT COUNT(*)::INT AS cnt FROM svc_equipment_cards WHERE company_id = $1 AND status = 'ACTIVE'`, [ctx.companyId]);
      const contractCount = await client.query(`SELECT COUNT(*)::INT AS cnt FROM svc_contracts WHERE company_id = $1 AND status = 'APPROVED'`, [ctx.companyId]);
      const solutionsCount = await client.query(`SELECT COUNT(*)::INT AS cnt FROM svc_solutions WHERE company_id = $1`, [ctx.companyId]);
      const bps = await client.query(`SELECT bp_id, bp_code, bp_name, bp_type FROM bp_master WHERE company_id = $1 ORDER BY bp_code ASC LIMIT 100`, [ctx.companyId]);
      const items = await client.query(`SELECT item_id, item_code, name, tracking_method, item_group_id, item_group_code, unit_price_pyg, avg_cost_pyg FROM demo_items WHERE company_id = $1 AND is_active = TRUE ORDER BY item_code ASC LIMIT 100`, [ctx.companyId]);
      const warehouses = await client.query(`SELECT warehouse_id, warehouse_code, name, is_nettable FROM mrp_warehouses WHERE company_id = $1 ORDER BY warehouse_code ASC`, [ctx.companyId]);
      const invChk = await client.query<{ has_inv_items: boolean; has_inv_wh: boolean }>(
        `SELECT
           to_regclass('public.inv_items') IS NOT NULL AS has_inv_items,
           to_regclass('public.inv_warehouses') IS NOT NULL AS has_inv_wh`
      );
      let mergedItems = items.rows;
      if (invChk.rows[0]?.has_inv_items) {
        const invItRes = await client.query(
          `SELECT item_id, item_code, item_name AS name, tracking_method,
                  1 AS item_group_id, 'GRP-GENERAL' AS item_group_code,
                  0 AS unit_price_pyg, 0 AS avg_cost_pyg
           FROM inv_items WHERE company_id = $1 AND is_active = TRUE ORDER BY item_code ASC LIMIT 100`,
          [ctx.companyId]
        );
        const byCode = new Map<string, Record<string, unknown>>();
        for (const r of items.rows) byCode.set(String(r.item_code), r);
        for (const r of invItRes.rows) {
          if (!byCode.has(String(r.item_code))) byCode.set(String(r.item_code), r);
        }
        mergedItems = Array.from(byCode.values()).sort((a, b) =>
          String(a.item_code).localeCompare(String(b.item_code))
        );
      }
      let mergedWarehouses = warehouses.rows;
      if (invChk.rows[0]?.has_inv_wh) {
        const invWhRes = await client.query(
          `SELECT warehouse_id, warehouse_code, name, is_nettable FROM inv_warehouses
           WHERE company_id = $1 AND is_active = TRUE ORDER BY warehouse_code ASC`,
          [ctx.companyId]
        );
        const byWh = new Map<string, Record<string, unknown>>();
        for (const w of warehouses.rows) byWh.set(String(w.warehouse_code), w);
        for (const w of invWhRes.rows) {
          if (!byWh.has(String(w.warehouse_code))) byWh.set(String(w.warehouse_code), w);
        }
        mergedWarehouses = Array.from(byWh.values()).sort((a, b) =>
          String(a.warehouse_code).localeCompare(String(b.warehouse_code))
        );
      }
      const outbox = await client.query(`SELECT * FROM svc_monitor_outbox WHERE company_id = $1 ORDER BY outbox_id DESC LIMIT 20`, [ctx.companyId]);

      const cs = callsSummary.rows[0] ?? {};
      return {
        kpis: {
          totalCalls: Number(cs.total_calls ?? 0),
          openCalls: Number(cs.open_calls ?? 0),
          pausedCalls: Number(cs.paused_calls ?? 0),
          breachedCalls: Number(cs.breached_calls ?? 0),
          activeEquipmentCount: Number(equipCount.rows[0]?.cnt ?? 0),
          approvedContractsCount: Number(contractCount.rows[0]?.cnt ?? 0),
          solutionsCount: Number(solutionsCount.rows[0]?.cnt ?? 0),
          queuesCount: queues.rows.length,
        },
        queues: queues.rows,
        origins: origins.rows,
        problemTypes: problemTypes.rows,
        problemSubtypes: problemSubtypes.rows,
        callTypes: callTypes.rows,
        statuses: statuses.rows,
        contractTemplates: contractTemplates.rows,
        businessPartners: bps.rows,
        items: mergedItems,
        warehouses: mergedWarehouses,
        recentAlerts: outbox.rows,
      };
    });
  }

  async manageSetupCatalog(
    ctx: Mod02Context,
    catalog: string,
    method: 'LIST' | 'CREATE' | 'UPDATE' | 'DELETE',
    payload: Record<string, unknown> = {}
  ): Promise<unknown> {
    await this.ensureCompanyServiceBootstrapped(ctx);
    const key = catalog.trim().toLowerCase();

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      if (key === 'queues') {
        if (method === 'LIST') {
          const r = await client.query(`SELECT * FROM svc_queues WHERE company_id = $1 ORDER BY queue_id ASC`, [ctx.companyId]);
          return r.rows;
        }
        if (method === 'CREATE') {
          const code = String(payload.queueCode || '').trim().toUpperCase();
          const desc = String(payload.description || '').trim();
          if (!code || !desc) throw new Mod13ApiError(400, 'SVC_INVALID_QUEUE', 'Código y descripción de cola son obligatorios.');
          const managerId = Number(payload.managerUserId ?? ctx.userId);
          const ins = await client.query(
            `INSERT INTO svc_queues (company_id, queue_code, description, manager_user_id, email, is_active)
             VALUES ($1, $2, $3, $4, $5, TRUE)
             ON CONFLICT (company_id, queue_code) DO UPDATE SET
               description = EXCLUDED.description,
               manager_user_id = EXCLUDED.manager_user_id,
               email = EXCLUDED.email
             RETURNING *`,
            [ctx.companyId, code, desc, managerId, payload.email ? String(payload.email) : null]
          );
          const qId = Number(ins.rows[0].queue_id);
          const members = Array.isArray(payload.memberUserIds) ? payload.memberUserIds.map(Number) : [managerId];
          for (const uid of members) {
            await client.query(
              `INSERT INTO svc_queue_members (company_id, queue_id, user_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
              [ctx.companyId, qId, uid]
            );
          }
          return ins.rows[0];
        }
        const qId = Number(payload.queueId ?? 0);
        if (!qId) throw new Mod13ApiError(400, 'SVC_QUEUE_ID_REQUIRED', 'Se requiere queueId.');
        if (method === 'DELETE' || payload.isActive === false) {
          const openChk = await client.query(
            `SELECT COUNT(*)::INT AS cnt
             FROM svc_calls c
             JOIN svc_call_statuses st ON st.status_id = c.status_id
             WHERE c.company_id = $1 AND c.queue_id = $2 AND st.is_closed_status = FALSE`,
            [ctx.companyId, qId]
          );
          if (Number(openChk.rows[0]?.cnt ?? 0) > 0) {
            throw new Mod13ApiError(
              409,
              'SVC_QUEUE_HAS_OPEN_CALLS',
              'No se puede eliminar ni desactivar una cola que posee llamadas de servicio abiertas.'
            );
          }
        }
        if (method === 'DELETE') {
          const d = await client.query(
            `DELETE FROM svc_queues WHERE company_id = $1 AND queue_id = $2 RETURNING queue_id`,
            [ctx.companyId, qId]
          );
          return { deleted: d.rows.length > 0 };
        }
        const u = await client.query(
          `UPDATE svc_queues
           SET description = COALESCE($3, description),
               manager_user_id = COALESCE($4, manager_user_id),
               email = COALESCE($5, email),
               is_active = COALESCE($6, is_active)
           WHERE company_id = $1 AND queue_id = $2
           RETURNING *`,
          [
            ctx.companyId,
            qId,
            payload.description !== undefined ? String(payload.description) : null,
            payload.managerUserId !== undefined ? Number(payload.managerUserId) : null,
            payload.email !== undefined ? String(payload.email) : null,
            payload.isActive !== undefined ? Boolean(payload.isActive) : null,
          ]
        );
        return u.rows[0];
      }

      if (key === 'origins') {
        if (method === 'LIST') {
          return (await client.query(`SELECT * FROM svc_origins WHERE company_id = $1 ORDER BY origin_id ASC`, [ctx.companyId])).rows;
        }
        if (method === 'CREATE') {
          const r = await client.query(
            `INSERT INTO svc_origins (company_id, name, description)
             VALUES ($1, $2, $3)
             ON CONFLICT (company_id, name) DO UPDATE SET description = EXCLUDED.description RETURNING *`,
            [ctx.companyId, String(payload.name || '').trim(), payload.description ? String(payload.description) : null]
          );
          return r.rows[0];
        }
      }

      if (key === 'problem-types') {
        if (method === 'LIST') {
          return (await client.query(`SELECT * FROM svc_problem_types WHERE company_id = $1 ORDER BY problem_type_id ASC`, [ctx.companyId])).rows;
        }
        if (method === 'CREATE') {
          const r = await client.query(
            `INSERT INTO svc_problem_types (company_id, name, description)
             VALUES ($1, $2, $3)
             ON CONFLICT (company_id, name) DO UPDATE SET description = EXCLUDED.description RETURNING *`,
            [ctx.companyId, String(payload.name || '').trim(), payload.description ? String(payload.description) : null]
          );
          return r.rows[0];
        }
      }

      if (key === 'problem-subtypes') {
        if (method === 'LIST') {
          return (await client.query(`SELECT * FROM svc_problem_subtypes WHERE company_id = $1 ORDER BY problem_subtype_id ASC`, [ctx.companyId])).rows;
        }
        if (method === 'CREATE') {
          const r = await client.query(
            `INSERT INTO svc_problem_subtypes (company_id, problem_type_id, name, description)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT DO NOTHING RETURNING *`,
            [
              ctx.companyId,
              payload.problemTypeId ? Number(payload.problemTypeId) : null,
              String(payload.name || '').trim(),
              payload.description ? String(payload.description) : null,
            ]
          );
          return r.rows[0] ?? { created: false };
        }
      }

      if (key === 'call-types') {
        if (method === 'LIST') {
          return (await client.query(`SELECT * FROM svc_call_types WHERE company_id = $1 ORDER BY call_type_id ASC`, [ctx.companyId])).rows;
        }
        if (method === 'CREATE') {
          const r = await client.query(
            `INSERT INTO svc_call_types (company_id, name, description)
             VALUES ($1, $2, $3)
             ON CONFLICT (company_id, name) DO UPDATE SET description = EXCLUDED.description RETURNING *`,
            [ctx.companyId, String(payload.name || '').trim(), payload.description ? String(payload.description) : null]
          );
          return r.rows[0];
        }
      }

      if (key === 'statuses') {
        if (method === 'LIST') {
          return (await client.query(`SELECT * FROM svc_call_statuses WHERE company_id = $1 ORDER BY sort_order ASC, status_id ASC`, [ctx.companyId])).rows;
        }
        if (method === 'CREATE') {
          const code = String(payload.statusCode || '').trim().toUpperCase();
          const r = await client.query(
            `INSERT INTO svc_call_statuses (
               company_id, status_code, name, is_closed_status, pauses_sla_clock, requires_resolution_txt, sort_order
             ) VALUES ($1, $2, $3, $4, $5, $6, $7)
             ON CONFLICT (company_id, status_code) DO UPDATE SET
               name = EXCLUDED.name,
               pauses_sla_clock = EXCLUDED.pauses_sla_clock,
               requires_resolution_txt = EXCLUDED.requires_resolution_txt
             RETURNING *`,
            [
              ctx.companyId,
              code,
              String(payload.name || code),
              Boolean(payload.isClosedStatus),
              Boolean(payload.pausesSlaClock),
              Boolean(payload.requiresResolutionTxt),
              Number(payload.sortOrder ?? 50),
            ]
          );
          return r.rows[0];
        }
      }

      if (key === 'contract-templates') {
        if (method === 'LIST') {
          return (await client.query(`SELECT * FROM svc_contract_templates WHERE company_id = $1 ORDER BY template_id ASC`, [ctx.companyId])).rows;
        }
        if (method === 'CREATE') {
          const code = String(payload.templateCode || '').trim().toUpperCase();
          const r = await client.query(
            `INSERT INTO svc_contract_templates (
               company_id, template_code, name, contract_class, duration_months,
               response_time_val, response_time_unit, resolution_time_val, resolution_time_unit,
               include_parts, include_labor, include_travel,
               parts_discount_pct, labor_discount_pct, travel_discount_pct,
               include_holidays, default_hours_json
             ) VALUES (
               $1, $2, $3, $4, $5,
               $6, $7, $8, $9,
               $10, $11, $12,
               $13, $14, $15,
               $16, $17::jsonb
             )
             ON CONFLICT (company_id, template_code) DO UPDATE SET
               name = EXCLUDED.name,
               duration_months = EXCLUDED.duration_months,
               response_time_val = EXCLUDED.response_time_val,
               resolution_time_val = EXCLUDED.resolution_time_val,
               parts_discount_pct = EXCLUDED.parts_discount_pct,
               labor_discount_pct = EXCLUDED.labor_discount_pct,
               travel_discount_pct = EXCLUDED.travel_discount_pct
             RETURNING *`,
            [
              ctx.companyId,
              code,
              String(payload.name || code),
              String(payload.contractClass || 'REGULAR'),
              Number(payload.durationMonths ?? 12),
              Number(payload.responseTimeVal ?? 4),
              String(payload.responseTimeUnit || 'HOURS'),
              Number(payload.resolutionTimeVal ?? 24),
              String(payload.resolutionTimeUnit || 'HOURS'),
              payload.includeParts !== false,
              payload.includeLabor !== false,
              Boolean(payload.includeTravel),
              Number(payload.partsDiscountPct ?? 100),
              Number(payload.laborDiscountPct ?? 100),
              Number(payload.travelDiscountPct ?? 0),
              Boolean(payload.includeHolidays),
              JSON.stringify(payload.defaultHoursJson ?? {}),
            ]
          );
          return r.rows[0];
        }
      }

      throw new Mod13ApiError(404, 'SVC_SETUP_CATALOG_NOT_FOUND', `Catálogo '${catalog}' no soportado.`);
    });
  }

  // --------------------------------------------------------------------------
  // 2. Tarjetas de Equipo (ObjType 176) + Generación Automática + Swap Garantía
  // --------------------------------------------------------------------------

  private async resolveBpInTx(
    client: PoolClient,
    companyId: number,
    bpCode?: string,
    bpId?: number
  ): Promise<{ bp_id: number; bp_code: string; bp_name: string; bp_type: string }> {
    const r = bpId
      ? await client.query(
          `SELECT bp_id, bp_code, bp_name, bp_type FROM bp_master WHERE company_id = $1 AND bp_id = $2`,
          [companyId, bpId]
        )
      : await client.query(
          `SELECT bp_id, bp_code, bp_name, bp_type FROM bp_master WHERE company_id = $1 AND bp_code = $2`,
          [companyId, String(bpCode || '').trim()]
        );
    if (!r.rows.length) {
      throw new Mod13ApiError(404, 'SVC_BP_NOT_FOUND', `Socio de negocios '${bpCode ?? bpId}' no encontrado.`);
    }
    return {
      bp_id: Number(r.rows[0].bp_id),
      bp_code: String(r.rows[0].bp_code),
      bp_name: String(r.rows[0].bp_name),
      bp_type: String(r.rows[0].bp_type),
    };
  }

  private async resolveItemInTx(
    client: PoolClient,
    companyId: number,
    itemCode?: string,
    itemId?: number
  ): Promise<{
    item_id: number;
    item_code: string;
    name: string;
    tracking_method: string;
    item_group_id: number;
    item_group_code: string;
    warranty_template_code: string | null;
    unit_price_pyg: string;
    avg_cost_pyg: string;
  }> {
    let r = itemId
      ? await client.query(
          `SELECT item_id, item_code, name, tracking_method, item_group_id, item_group_code, warranty_template_code, unit_price_pyg, avg_cost_pyg
           FROM demo_items WHERE company_id = $1 AND item_id = $2`,
          [companyId, itemId]
        )
      : await client.query(
          `SELECT item_id, item_code, name, tracking_method, item_group_id, item_group_code, warranty_template_code, unit_price_pyg, avg_cost_pyg
           FROM demo_items WHERE company_id = $1 AND item_code = $2`,
          [companyId, String(itemCode || '').trim()]
        );
    if (!r.rows.length) {
      await syncMod09CatalogToOperationalInTx(client, companyId);
      r = itemId
        ? await client.query(
            `SELECT item_id, item_code, name, tracking_method, item_group_id, item_group_code, warranty_template_code, unit_price_pyg, avg_cost_pyg
             FROM demo_items WHERE company_id = $1 AND item_id = $2`,
            [companyId, itemId]
          )
        : await client.query(
            `SELECT item_id, item_code, name, tracking_method, item_group_id, item_group_code, warranty_template_code, unit_price_pyg, avg_cost_pyg
             FROM demo_items WHERE company_id = $1 AND item_code = $2`,
            [companyId, String(itemCode || '').trim()]
          );
    }
    if (!r.rows.length) {
      throw new Mod13ApiError(404, 'SVC_ITEM_NOT_FOUND', `Artículo '${itemCode ?? itemId}' no encontrado.`);
    }
    const row = r.rows[0];
    return {
      item_id: Number(row.item_id),
      item_code: String(row.item_code),
      name: String(row.name),
      tracking_method: String(row.tracking_method || 'NONE'),
      item_group_id: Number(row.item_group_id ?? 1),
      item_group_code: String(row.item_group_code || 'GRP-GENERAL'),
      warranty_template_code: row.warranty_template_code ? String(row.warranty_template_code) : null,
      unit_price_pyg: String(row.unit_price_pyg ?? 0),
      avg_cost_pyg: String(row.avg_cost_pyg ?? 0),
    };
  }

  private async createWarrantyContractForEquipmentInTx(
    client: PoolClient,
    ctx: Mod02Context,
    params: {
      bp: { bp_id: number; bp_code: string; bp_name: string };
      equipmentId: number;
      itemId: number;
      internalSerialNum: string;
      mnfSerialNum?: string | null;
      startDate: string;
      templateCode: string;
    }
  ): Promise<{ contractId: number; endDate: string }> {
    const tplRes = await client.query(
      `SELECT * FROM svc_contract_templates WHERE company_id = $1 AND template_code = $2 LIMIT 1`,
      [ctx.companyId, params.templateCode]
    );
    const tpl = tplRes.rows[0];
    const durationMonths = tpl ? Number(tpl.duration_months) : 12;
    const endDate = addMonthsToIsoDate(params.startDate, durationMonths);

    const nextNumRes = await client.query(
      `SELECT COALESCE(MAX(contract_num), 0)::BIGINT + 1 AS next_num FROM svc_contracts WHERE company_id = $1 AND series_id = 1`,
      [ctx.companyId]
    );
    const contractNum = Number(nextNumRes.rows[0].next_num);

    const ins = await client.query(
      `INSERT INTO svc_contracts (
         company_id, series_id, contract_num, contract_type, contract_class, template_id, status,
         bp_id, bp_code, bp_name, description, start_date, end_date,
         service_type, response_time_val, response_time_unit, resolution_time_val, resolution_time_unit,
         include_parts, include_labor, include_travel,
         parts_discount_pct, labor_discount_pct, travel_discount_pct, include_holidays,
         created_by, updated_by
       ) VALUES (
         $1, 1, $2, 'SERIAL_NUMBER', 'WARRANTY', $3, 'APPROVED',
         $4, $5, $6, $7, $8::DATE, $9::DATE,
         'WARRANTY', $10, $11, $12, $13,
         $14, $15, $16,
         $17, $18, $19, $20,
         $21, $21
       ) RETURNING contract_id`,
      [
        ctx.companyId,
        contractNum,
        tpl ? Number(tpl.template_id) : null,
        params.bp.bp_id,
        params.bp.bp_code,
        params.bp.bp_name,
        `Garantía automática S/N ${params.internalSerialNum}`,
        params.startDate.slice(0, 10),
        endDate,
        tpl ? Number(tpl.response_time_val) : 4,
        tpl ? String(tpl.response_time_unit) : 'HOURS',
        tpl ? Number(tpl.resolution_time_val) : 24,
        tpl ? String(tpl.resolution_time_unit) : 'HOURS',
        tpl ? Boolean(tpl.include_parts) : true,
        tpl ? Boolean(tpl.include_labor) : true,
        tpl ? Boolean(tpl.include_travel) : false,
        tpl ? Number(tpl.parts_discount_pct) : 100,
        tpl ? Number(tpl.labor_discount_pct) : 100,
        tpl ? Number(tpl.travel_discount_pct) : 0,
        tpl ? Boolean(tpl.include_holidays) : false,
        ctx.userId,
      ]
    );
    const contractId = Number(ins.rows[0].contract_id);

    await client.query(
      `INSERT INTO svc_contract_lines (
         contract_id, line_num, company_id, equipment_id, item_id, internal_serial_num, mnf_serial_num,
         line_start_date, line_end_date
       ) VALUES ($1, 0, $2, $3, $4, $5, $6, $7::DATE, $8::DATE)`,
      [
        contractId,
        ctx.companyId,
        params.equipmentId,
        params.itemId,
        params.internalSerialNum,
        params.mnfSerialNum ?? null,
        params.startDate.slice(0, 10),
        endDate,
      ]
    );

    const hoursObj = (tpl?.default_hours_json ?? {}) as Record<string, { enabled?: boolean; from?: string; to?: string }>;
    for (const defW of DEFAULT_WEEKDAY_COVERAGE) {
      const cfg = hoursObj[String(defW.weekdayNum)];
      const isCovered = cfg ? Boolean(cfg.enabled) : defW.isCovered;
      const fromTime = cfg?.from ?? defW.startTime;
      const toTime = cfg?.to ?? defW.endTime;
      await client.query(
        `INSERT INTO svc_contract_coverage_hours (contract_id, weekday_num, company_id, is_covered, start_time, end_time)
         VALUES ($1, $2, $3, $4, $5::TIME, $6::TIME)`,
        [contractId, defW.weekdayNum, ctx.companyId, isCovered, fromTime, toTime]
      );
    }

    return { contractId, endDate };
  }

  async listEquipmentCards(
    ctx: Mod02Context,
    filters: { cardType?: SvcCardType; bpCode?: string; status?: SvcEquipmentStatus } = {}
  ): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyServiceBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const conds = ['company_id = $1'];
      const vals: unknown[] = [ctx.companyId];
      if (filters.cardType) {
        vals.push(filters.cardType);
        conds.push(`card_type = $${vals.length}`);
      }
      if (filters.bpCode) {
        vals.push(filters.bpCode.trim());
        conds.push(`bp_code = $${vals.length}`);
      }
      if (filters.status) {
        vals.push(filters.status);
        conds.push(`status = $${vals.length}`);
      }
      const r = await client.query(
        `SELECT * FROM svc_equipment_cards WHERE ${conds.join(' AND ')} ORDER BY equipment_id DESC`,
        vals
      );
      return r.rows.map(normalizeSvcRowDates);
    });
  }

  async createOrUpdateEquipmentCard(
    ctx: Mod02Context,
    input: {
      equipmentId?: number;
      cardType?: SvcCardType;
      itemCode: string;
      internalSerialNum: string;
      mnfSerialNum?: string | null;
      bpCode: string;
      directBpId?: number | null;
      status?: SvcEquipmentStatus;
      technicianEmpId?: number | null;
      installStreet?: string | null;
      installCity?: string | null;
      installState?: string | null;
      installCountry?: string | null;
      deliveryDate?: string | null;
      warrantyTemplateCode?: string | null;
      remarks?: string | null;
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyServiceBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const item = await this.resolveItemInTx(client, ctx.companyId, input.itemCode);
      const bp = await this.resolveBpInTx(client, ctx.companyId, input.bpCode);
      const cardType: SvcCardType = input.cardType ?? 'SALES';
      const sn = input.internalSerialNum.trim();
      if (!sn) {
        throw new Mod13ApiError(400, 'SVC_SERIAL_REQUIRED', 'El número de serie interno es obligatorio.');
      }

      const ins = await client.query(
        `INSERT INTO svc_equipment_cards (
           company_id, card_type, item_id, item_code, item_name, mnf_serial_num, internal_serial_num,
           bp_id, bp_code, bp_name, direct_bp_id, status, technician_emp_id,
           install_street, install_city, install_state, install_country,
           delivery_date, remarks, created_by, updated_by
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7,
           $8, $9, $10, $11, $12, $13,
           $14, $15, $16, $17,
           $18::DATE, $19, $20, $20
         )
         ON CONFLICT (company_id, card_type, item_id, internal_serial_num) DO UPDATE SET
           bp_id = EXCLUDED.bp_id,
           bp_code = EXCLUDED.bp_code,
           bp_name = EXCLUDED.bp_name,
           direct_bp_id = COALESCE(EXCLUDED.direct_bp_id, svc_equipment_cards.direct_bp_id),
           status = EXCLUDED.status,
           mnf_serial_num = COALESCE(EXCLUDED.mnf_serial_num, svc_equipment_cards.mnf_serial_num),
           technician_emp_id = COALESCE(EXCLUDED.technician_emp_id, svc_equipment_cards.technician_emp_id),
           install_street = COALESCE(EXCLUDED.install_street, svc_equipment_cards.install_street),
           install_city = COALESCE(EXCLUDED.install_city, svc_equipment_cards.install_city),
           remarks = COALESCE(EXCLUDED.remarks, svc_equipment_cards.remarks),
           updated_by = EXCLUDED.updated_by,
           updated_at = NOW(),
           version = svc_equipment_cards.version + 1
         RETURNING *`,
        [
          ctx.companyId,
          cardType,
          item.item_id,
          item.item_code,
          item.name,
          input.mnfSerialNum ?? null,
          sn,
          bp.bp_id,
          bp.bp_code,
          bp.bp_name,
          input.directBpId ?? null,
          input.status ?? 'ACTIVE',
          input.technicianEmpId ?? null,
          input.installStreet ?? null,
          input.installCity ?? null,
          input.installState ?? null,
          input.installCountry ? input.installCountry.slice(0, 2).toUpperCase() : 'PY',
          input.deliveryDate ? input.deliveryDate.slice(0, 10) : null,
          input.remarks ?? null,
          ctx.userId,
        ]
      );
      let eq = ins.rows[0];

      const tplCode = input.warrantyTemplateCode ?? item.warranty_template_code;
      if (cardType === 'SALES' && tplCode && !eq.warranty_contract_id) {
        const wStart = input.deliveryDate?.slice(0, 10) ?? new Date().toISOString().slice(0, 10);
        const w = await this.createWarrantyContractForEquipmentInTx(client, ctx, {
          bp,
          equipmentId: Number(eq.equipment_id),
          itemId: item.item_id,
          internalSerialNum: sn,
          mnfSerialNum: input.mnfSerialNum ?? null,
          startDate: wStart,
          templateCode: tplCode,
        });
        const updEq = await client.query(
          `UPDATE svc_equipment_cards
           SET warranty_start_date = $3::DATE,
               warranty_end_date = $4::DATE,
               warranty_contract_id = $5
           WHERE company_id = $1 AND equipment_id = $2
           RETURNING *`,
          [ctx.companyId, Number(eq.equipment_id), wStart, w.endDate, w.contractId]
        );
        eq = updEq.rows[0];
      }

      return normalizeSvcRowDates(eq);
    });
  }

  /**
   * Integración síncrona Ventas / Compras (§3.1):
   * - Entrega (15) / Factura directa (13) / GRPO (20) serializada -> crea Tarjeta de Equipo y Garantía.
   * - Devolución (16) / NC Stock (14) -> marca RETURNED y termina contrato de garantía exclusivo.
   */
  async processSerializedDeliveryOrReturn(
    ctx: Mod02Context,
    input: {
      docObjType: 15 | 13 | 20 | 16 | 14 | 21;
      docEntry: number;
      docNum?: number;
      postingDate: string;
      bpCode: string;
      itemCode: string;
      serialNumbers: string[];
      warrantyTemplateCode?: string | null;
      installStreet?: string | null;
      installCity?: string | null;
    }
  ): Promise<{
    equipmentCards: Array<Record<string, unknown>>;
    contractsAffected: Array<{ contractId: number; status: string; endDate?: string }>;
  }> {
    await this.ensureCompanyServiceBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const bp = await this.resolveBpInTx(client, ctx.companyId, input.bpCode);
      const item = await this.resolveItemInTx(client, ctx.companyId, input.itemCode);
      const postDate = input.postingDate.slice(0, 10);

      const settingsRes = await client.query(
        `SELECT auto_create_equipment_card FROM adm_company_settings WHERE company_id = $1`,
        [ctx.companyId]
      );
      const autoCreate = settingsRes.rows.length ? Boolean(settingsRes.rows[0].auto_create_equipment_card) : true;

      const equipmentCards: Array<Record<string, unknown>> = [];
      const contractsAffected: Array<{ contractId: number; status: string; endDate?: string }> = [];

      if (input.docObjType === 15 || input.docObjType === 13 || input.docObjType === 20) {
        if (!autoCreate) {
          return { equipmentCards, contractsAffected };
        }
        const cardType: SvcCardType = input.docObjType === 20 ? 'PURCHASING' : 'SALES';
        const tplCode = input.warrantyTemplateCode ?? item.warranty_template_code;

        for (const snRaw of input.serialNumbers) {
          const sn = snRaw.trim();
          const ins = await client.query(
            `INSERT INTO svc_equipment_cards (
               company_id, card_type, item_id, item_code, item_name, mnf_serial_num, internal_serial_num,
               bp_id, bp_code, bp_name, status,
               install_street, install_city,
               source_deliv_obj_type, source_deliv_entry, source_inv_entry, delivery_date,
               created_by, updated_by
             ) VALUES (
               $1, $2, $3, $4, $5, $6, $6,
               $7, $8, $9, 'ACTIVE',
               $10, $11,
               $12, $13, $14, $15::DATE,
               $16, $16
             )
             ON CONFLICT (company_id, card_type, item_id, internal_serial_num) DO UPDATE SET
               bp_id = EXCLUDED.bp_id,
               bp_code = EXCLUDED.bp_code,
               bp_name = EXCLUDED.bp_name,
               status = 'ACTIVE',
               source_deliv_obj_type = EXCLUDED.source_deliv_obj_type,
               source_deliv_entry = EXCLUDED.source_deliv_entry,
               delivery_date = EXCLUDED.delivery_date,
               updated_by = EXCLUDED.updated_by,
               updated_at = NOW(),
               version = svc_equipment_cards.version + 1
             RETURNING *`,
            [
              ctx.companyId,
              cardType,
              item.item_id,
              item.item_code,
              item.name,
              sn,
              bp.bp_id,
              bp.bp_code,
              bp.bp_name,
              input.installStreet ?? null,
              input.installCity ?? null,
              input.docObjType,
              input.docEntry,
              input.docObjType === 13 ? input.docEntry : null,
              postDate,
              ctx.userId,
            ]
          );
          let eq = ins.rows[0];

          if (cardType === 'SALES' && tplCode) {
            const w = await this.createWarrantyContractForEquipmentInTx(client, ctx, {
              bp,
              equipmentId: Number(eq.equipment_id),
              itemId: item.item_id,
              internalSerialNum: sn,
              mnfSerialNum: sn,
              startDate: postDate,
              templateCode: tplCode,
            });
            const updEq = await client.query(
              `UPDATE svc_equipment_cards
               SET warranty_start_date = $3::DATE,
                   warranty_end_date = $4::DATE,
                   warranty_contract_id = $5
               WHERE company_id = $1 AND equipment_id = $2
               RETURNING *`,
              [ctx.companyId, Number(eq.equipment_id), postDate, w.endDate, w.contractId]
            );
            eq = updEq.rows[0];
            contractsAffected.push({ contractId: w.contractId, status: 'APPROVED', endDate: w.endDate });
          }

          equipmentCards.push(normalizeSvcRowDates(eq));
        }
      } else {
        // Devolución (16 / 21) o NC con Stock (14)
        const cardType: SvcCardType = input.docObjType === 21 ? 'PURCHASING' : 'SALES';
        for (const snRaw of input.serialNumbers) {
          const sn = snRaw.trim();
          const upd = await client.query(
            `UPDATE svc_equipment_cards
             SET status = 'RETURNED',
                 updated_by = $4,
                 updated_at = NOW(),
                 version = version + 1
             WHERE company_id = $1 AND card_type = $2 AND item_id = $3 AND internal_serial_num = $5
             RETURNING *`,
            [ctx.companyId, cardType, item.item_id, ctx.userId, sn]
          );
          for (const eq of upd.rows) {
            equipmentCards.push(normalizeSvcRowDates(eq));
            if (eq.warranty_contract_id) {
              const cid = Number(eq.warranty_contract_id);
              const linesCnt = await client.query(
                `SELECT COUNT(*)::INT AS cnt
                 FROM svc_contract_lines
                 WHERE company_id = $1 AND contract_id = $2 AND equipment_id <> $3 AND termination_date IS NULL`,
                [ctx.companyId, cid, Number(eq.equipment_id)]
              );
              await client.query(
                `UPDATE svc_contract_lines
                 SET termination_date = $3::DATE
                 WHERE company_id = $1 AND contract_id = $2 AND equipment_id = $4`,
                [ctx.companyId, cid, postDate, Number(eq.equipment_id)]
              );
              if (Number(linesCnt.rows[0]?.cnt ?? 0) === 0) {
                await client.query(
                  `UPDATE svc_contracts
                   SET status = 'TERMINATED',
                       termination_date = $3::DATE,
                       updated_by = $4,
                       updated_at = NOW(),
                       version = version + 1
                   WHERE company_id = $1 AND contract_id = $2 AND contract_class = 'WARRANTY'`,
                  [ctx.companyId, cid, postDate, ctx.userId]
                );
                contractsAffected.push({ contractId: cid, status: 'TERMINATED', endDate: postDate });
              }
            }
          }
        }
      }

      return { equipmentCards, contractsAffected };
    });
  }

  /**
   * Sustitución física bajo garantía (Swap Edge Case #6):
   * Transfiere cobertura del equipo S-OLD al reemplazo S-NEW manteniendo intacta la fecha `end_date` original.
   */
  async transferWarrantyCoverage(
    ctx: Mod02Context,
    input: {
      contractId: number;
      oldEquipmentId: number;
      newEquipmentId: number;
      swapDate: string;
    }
  ): Promise<{ contract: Record<string, unknown>; oldEquipment: Record<string, unknown>; newEquipment: Record<string, unknown> }> {
    await this.ensureCompanyServiceBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const cRes = await client.query(
        `SELECT * FROM svc_contracts WHERE company_id = $1 AND contract_id = $2 FOR UPDATE`,
        [ctx.companyId, input.contractId]
      );
      if (!cRes.rows.length) {
        throw new Mod13ApiError(404, 'SVC_CONTRACT_NOT_FOUND', `Contrato #${input.contractId} no encontrado.`);
      }
      const contract = cRes.rows[0];
      const origEndDate = isoDate(contract.end_date);
      const swapDate = input.swapDate.slice(0, 10);

      const oldRes = await client.query(`SELECT * FROM svc_equipment_cards WHERE company_id = $1 AND equipment_id = $2 FOR UPDATE`, [ctx.companyId, input.oldEquipmentId]);
      const newRes = await client.query(`SELECT * FROM svc_equipment_cards WHERE company_id = $1 AND equipment_id = $2 FOR UPDATE`, [ctx.companyId, input.newEquipmentId]);
      if (!oldRes.rows.length || !newRes.rows.length) {
        throw new Mod13ApiError(404, 'SVC_EQUIPMENT_NOT_FOUND', 'Tarjeta de equipo origen o reemplazo no encontrada.');
      }
      const newEq = newRes.rows[0];

      await client.query(
        `UPDATE svc_contract_lines
         SET termination_date = $3::DATE
         WHERE company_id = $1 AND contract_id = $2 AND equipment_id = $4`,
        [ctx.companyId, input.contractId, swapDate, input.oldEquipmentId]
      );

      const maxLineRes = await client.query(
        `SELECT COALESCE(MAX(line_num), 0)::INT + 1 AS next_line FROM svc_contract_lines WHERE contract_id = $1`,
        [input.contractId]
      );
      const nextLine = Number(maxLineRes.rows[0].next_line);

      await client.query(
        `INSERT INTO svc_contract_lines (
           contract_id, line_num, company_id, equipment_id, item_id,
           internal_serial_num, mnf_serial_num, line_start_date, line_end_date
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::DATE, $9::DATE)`,
        [
          input.contractId,
          nextLine,
          ctx.companyId,
          input.newEquipmentId,
          Number(newEq.item_id),
          String(newEq.internal_serial_num),
          newEq.mnf_serial_num ? String(newEq.mnf_serial_num) : null,
          swapDate,
          origEndDate,
        ]
      );

      const updOld = await client.query(
        `UPDATE svc_equipment_cards SET status = 'RETURNED', updated_by = $3, updated_at = NOW() WHERE company_id = $1 AND equipment_id = $2 RETURNING *`,
        [ctx.companyId, input.oldEquipmentId, ctx.userId]
      );
      const updNew = await client.query(
        `UPDATE svc_equipment_cards
         SET status = 'ACTIVE',
             warranty_start_date = $3::DATE,
             warranty_end_date = $4::DATE,
             warranty_contract_id = $5,
             updated_by = $6,
             updated_at = NOW()
         WHERE company_id = $1 AND equipment_id = $2
         RETURNING *`,
        [ctx.companyId, input.newEquipmentId, swapDate, origEndDate, input.contractId, ctx.userId]
      );

      return {
        contract: normalizeSvcRowDates(contract),
        oldEquipment: normalizeSvcRowDates(updOld.rows[0]),
        newEquipment: normalizeSvcRowDates(updNew.rows[0]),
      };
    });
  }

  async getEquipmentHistory(ctx: Mod02Context, equipmentId: number) {
    await this.ensureCompanyServiceBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const eqRes = await client.query(
        `SELECT * FROM svc_equipment_cards WHERE company_id = $1 AND equipment_id = $2`,
        [ctx.companyId, equipmentId]
      );
      if (!eqRes.rows.length) {
        throw new Mod13ApiError(404, 'SVC_EQUIPMENT_NOT_FOUND', `Tarjeta de equipo #${equipmentId} no encontrada.`);
      }
      const contractsRes = await client.query(
        `SELECT DISTINCT c.*
         FROM svc_contracts c
         JOIN svc_contract_lines cl ON cl.contract_id = c.contract_id
         WHERE c.company_id = $1 AND cl.equipment_id = $2
         ORDER BY c.contract_id DESC`,
        [ctx.companyId, equipmentId]
      );
      const callsRes = await client.query(
        `SELECT c.*, st.status_code, st.name AS status_name, st.is_closed_status
         FROM svc_calls c
         JOIN svc_call_statuses st ON st.status_id = c.status_id
         WHERE c.company_id = $1 AND c.equipment_id = $2
         ORDER BY c.call_id DESC`,
        [ctx.companyId, equipmentId]
      );

      const callIds = callsRes.rows.map((c) => Number(c.call_id));
      const expRes = callIds.length
        ? await client.query(
            `SELECT * FROM svc_call_expenses
             WHERE company_id = $1 AND call_id = ANY($2::bigint[])
             ORDER BY call_id DESC, line_num ASC`,
            [ctx.companyId, callIds]
          )
        : { rows: [] };

      return {
        equipment: normalizeSvcRowDates(eqRes.rows[0]),
        contracts: contractsRes.rows.map(normalizeSvcRowDates),
        calls: callsRes.rows.map(normalizeSvcRowDates),
        expenses: expRes.rows.map(normalizeSvcRowDates),
      };
    });
  }

  // --------------------------------------------------------------------------
  // 3. Contratos de Servicio (ObjType 190) y Resolución Automática (§3.2)
  // --------------------------------------------------------------------------

  async listContracts(
    ctx: Mod02Context,
    filters: { status?: SvcContractStatus; bpCode?: string } = {}
  ): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyServiceBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const conds = ['company_id = $1'];
      const vals: unknown[] = [ctx.companyId];
      if (filters.status) {
        vals.push(filters.status);
        conds.push(`status = $${vals.length}`);
      }
      if (filters.bpCode) {
        vals.push(filters.bpCode.trim());
        conds.push(`bp_code = $${vals.length}`);
      }
      const hdrs = await client.query(
        `SELECT * FROM svc_contracts WHERE ${conds.join(' AND ')} ORDER BY contract_id DESC`,
        vals
      );
      if (hdrs.rows.length === 0) return [];
      const ids = hdrs.rows.map((r) => Number(r.contract_id));
      const linesRes = await client.query(`SELECT * FROM svc_contract_lines WHERE company_id = $1 AND contract_id = ANY($2::bigint[]) ORDER BY line_num ASC`, [ctx.companyId, ids]);
      const hoursRes = await client.query(`SELECT * FROM svc_contract_coverage_hours WHERE company_id = $1 AND contract_id = ANY($2::bigint[]) ORDER BY weekday_num ASC`, [ctx.companyId, ids]);
      const linesByCid = new Map<number, Array<Record<string, unknown>>>();
      for (const l of linesRes.rows) {
        const cid = Number(l.contract_id);
        const arr = linesByCid.get(cid) ?? [];
        arr.push(normalizeSvcRowDates(l));
        linesByCid.set(cid, arr);
      }
      const hoursByCid = new Map<number, Array<Record<string, unknown>>>();
      for (const h of hoursRes.rows) {
        const cid = Number(h.contract_id);
        const arr = hoursByCid.get(cid) ?? [];
        arr.push(h);
        hoursByCid.set(cid, arr);
      }
      return hdrs.rows.map((h) => ({
        ...normalizeSvcRowDates(h),
        lines: linesByCid.get(Number(h.contract_id)) ?? [],
        coverageHours: hoursByCid.get(Number(h.contract_id)) ?? [],
      }));
    });
  }

  async createOrUpdateContract(
    ctx: Mod02Context,
    input: {
      contractId?: number;
      contractType: SvcContractType;
      contractClass?: SvcContractClass;
      templateCode?: string | null;
      status?: SvcContractStatus;
      bpCode: string;
      description?: string | null;
      startDate: string;
      endDate: string;
      isRenewalEnabled?: boolean;
      remindBeforeQty?: number;
      remindBeforeUnit?: 'DAYS' | 'WEEKS' | 'MONTHS';
      serviceType?: 'REGULAR' | 'WARRANTY';
      responseTimeVal?: number;
      responseTimeUnit?: SvcSlaTimeUnit;
      resolutionTimeVal?: number;
      resolutionTimeUnit?: SvcSlaTimeUnit;
      includeParts?: boolean;
      includeLabor?: boolean;
      includeTravel?: boolean;
      partsDiscountPct?: string | number;
      laborDiscountPct?: string | number;
      travelDiscountPct?: string | number;
      includeHolidays?: boolean;
      timezoneIana?: string;
      annualContractValLc?: string | number;
      lines?: Array<{
        equipmentId?: number;
        itemCode?: string;
        itemGroupId?: number;
        itemGroupCode?: string;
        internalSerialNum?: string;
      }>;
      coverageHours?: SvcCoverageWindow[];
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyServiceBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const bp = await this.resolveBpInTx(client, ctx.companyId, input.bpCode);
      const startD = input.startDate.slice(0, 10);
      const endD = input.endDate.slice(0, 10);
      if (startD > endD) {
        throw new Mod13ApiError(422, 'SVC_INVALID_CONTRACT_DATES', 'La fecha de inicio del contrato no puede superar la fecha de fin.');
      }

      let tplId: number | null = null;
      if (input.templateCode) {
        const tr = await client.query(
          `SELECT template_id FROM svc_contract_templates WHERE company_id = $1 AND template_code = $2`,
          [ctx.companyId, input.templateCode.trim()]
        );
        tplId = tr.rows[0]?.template_id ? Number(tr.rows[0].template_id) : null;
      }

      let contractId = input.contractId ?? 0;
      if (contractId > 0) {
        await client.query(
          `UPDATE svc_contracts
           SET contract_type = $3,
               contract_class = $4,
               status = COALESCE($5, status),
               description = $6,
               start_date = $7::DATE,
               end_date = $8::DATE,
               is_renewal_enabled = $9,
               response_time_val = $10,
               response_time_unit = $11,
               resolution_time_val = $12,
               resolution_time_unit = $13,
               include_parts = $14,
               include_labor = $15,
               include_travel = $16,
               parts_discount_pct = $17,
               labor_discount_pct = $18,
               travel_discount_pct = $19,
               include_holidays = $20,
               annual_contract_val_lc = $21,
               updated_by = $22,
               updated_at = NOW(),
               version = version + 1
           WHERE company_id = $1 AND contract_id = $2`,
          [
            ctx.companyId,
            contractId,
            input.contractType,
            input.contractClass ?? 'REGULAR',
            input.status ?? null,
            input.description ?? null,
            startD,
            endD,
            Boolean(input.isRenewalEnabled),
            input.responseTimeVal ?? 4,
            input.responseTimeUnit ?? 'HOURS',
            input.resolutionTimeVal ?? 24,
            input.resolutionTimeUnit ?? 'HOURS',
            input.includeParts !== false,
            input.includeLabor !== false,
            Boolean(input.includeTravel),
            Number(input.partsDiscountPct ?? 100),
            Number(input.laborDiscountPct ?? 100),
            Number(input.travelDiscountPct ?? 0),
            Boolean(input.includeHolidays),
            ErpDecimal.from(input.annualContractValLc ?? 0, 4).toFixed(4),
            ctx.userId,
          ]
        );
      } else {
        const nextNumRes = await client.query(
          `SELECT COALESCE(MAX(contract_num), 0)::BIGINT + 1 AS next_num FROM svc_contracts WHERE company_id = $1 AND series_id = 1`,
          [ctx.companyId]
        );
        const contractNum = Number(nextNumRes.rows[0].next_num);

        const ins = await client.query(
          `INSERT INTO svc_contracts (
             company_id, series_id, contract_num, contract_type, contract_class, template_id, status,
             bp_id, bp_code, bp_name, description, start_date, end_date,
             is_renewal_enabled, remind_before_qty, remind_before_unit,
             service_type, response_time_val, response_time_unit, resolution_time_val, resolution_time_unit,
             include_parts, include_labor, include_travel,
             parts_discount_pct, labor_discount_pct, travel_discount_pct,
             include_holidays, timezone_iana, annual_contract_val_lc, created_by, updated_by
           ) VALUES (
             $1, 1, $2, $3, $4, $5, $6,
             $7, $8, $9, $10, $11::DATE, $12::DATE,
             $13, $14, $15,
             $16, $17, $18, $19, $20,
             $21, $22, $23,
             $24, $25, $26,
             $27, $28, $29, $30, $30
           ) RETURNING contract_id`,
          [
            ctx.companyId,
            contractNum,
            input.contractType,
            input.contractClass ?? 'REGULAR',
            tplId,
            input.status ?? 'DRAFT',
            bp.bp_id,
            bp.bp_code,
            bp.bp_name,
            input.description ?? null,
            startD,
            endD,
            Boolean(input.isRenewalEnabled),
            input.remindBeforeQty ?? 30,
            input.remindBeforeUnit ?? 'DAYS',
            input.serviceType ?? (input.contractClass === 'WARRANTY' ? 'WARRANTY' : 'REGULAR'),
            input.responseTimeVal ?? 4,
            input.responseTimeUnit ?? 'HOURS',
            input.resolutionTimeVal ?? 24,
            input.resolutionTimeUnit ?? 'HOURS',
            input.includeParts !== false,
            input.includeLabor !== false,
            Boolean(input.includeTravel),
            Number(input.partsDiscountPct ?? 100),
            Number(input.laborDiscountPct ?? 100),
            Number(input.travelDiscountPct ?? 0),
            Boolean(input.includeHolidays),
            input.timezoneIana ?? 'America/Asuncion',
            ErpDecimal.from(input.annualContractValLc ?? 0, 4).toFixed(4),
            ctx.userId,
          ]
        );
        contractId = Number(ins.rows[0].contract_id);
      }

      if (input.lines !== undefined) {
        await client.query(`DELETE FROM svc_contract_lines WHERE contract_id = $1`, [contractId]);
        for (let i = 0; i < input.lines.length; i++) {
          const l = input.lines[i];
          let resolvedEqId = l.equipmentId ?? null;
          let resolvedItemId: number | null = null;
          let resolvedSn = l.internalSerialNum ?? null;
          if (resolvedEqId) {
            const eqr = await client.query(
              `SELECT equipment_id, item_id, internal_serial_num FROM svc_equipment_cards WHERE company_id = $1 AND equipment_id = $2`,
              [ctx.companyId, resolvedEqId]
            );
            if (eqr.rows.length) {
              resolvedItemId = Number(eqr.rows[0].item_id);
              resolvedSn = String(eqr.rows[0].internal_serial_num);
            }
          } else if (l.internalSerialNum) {
            const eqr = await client.query(
              `SELECT equipment_id, item_id FROM svc_equipment_cards WHERE company_id = $1 AND internal_serial_num = $2 LIMIT 1`,
              [ctx.companyId, l.internalSerialNum.trim()]
            );
            if (eqr.rows.length) {
              resolvedEqId = Number(eqr.rows[0].equipment_id);
              resolvedItemId = Number(eqr.rows[0].item_id);
            }
          }
          if (!resolvedItemId && l.itemCode) {
            const it = await this.resolveItemInTx(client, ctx.companyId, l.itemCode);
            resolvedItemId = it.item_id;
          }
          await client.query(
            `INSERT INTO svc_contract_lines (
               contract_id, line_num, company_id, equipment_id, item_id,
               item_group_id, item_group_code, internal_serial_num, line_start_date, line_end_date
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::DATE, $10::DATE)`,
            [
              contractId,
              i,
              ctx.companyId,
              resolvedEqId,
              resolvedItemId,
              l.itemGroupId ?? null,
              l.itemGroupCode ?? null,
              resolvedSn,
              startD,
              endD,
            ]
          );
        }
      }

      const hours = input.coverageHours && input.coverageHours.length > 0 ? input.coverageHours : DEFAULT_WEEKDAY_COVERAGE;
      if (input.coverageHours !== undefined || !input.contractId) {
        await client.query(`DELETE FROM svc_contract_coverage_hours WHERE contract_id = $1`, [contractId]);
        for (const h of hours) {
          await client.query(
            `INSERT INTO svc_contract_coverage_hours (contract_id, weekday_num, company_id, is_covered, start_time, end_time)
             VALUES ($1, $2, $3, $4, $5::TIME, $6::TIME)`,
            [contractId, h.weekdayNum, ctx.companyId, Boolean(h.isCovered), h.startTime, h.endTime]
          );
        }
      }

      const finalC = await client.query(`SELECT * FROM svc_contracts WHERE company_id = $1 AND contract_id = $2`, [ctx.companyId, contractId]);
      const finalLines = await client.query(`SELECT * FROM svc_contract_lines WHERE contract_id = $1 ORDER BY line_num ASC`, [contractId]);
      const finalHours = await client.query(`SELECT * FROM svc_contract_coverage_hours WHERE contract_id = $1 ORDER BY weekday_num ASC`, [contractId]);
      return {
        ...normalizeSvcRowDates(finalC.rows[0]),
        lines: finalLines.rows.map(normalizeSvcRowDates),
        coverageHours: finalHours.rows,
      };
    });
  }

  async transitionContractStatus(
    ctx: Mod02Context,
    contractId: number,
    action: 'approve' | 'hold' | 'terminate' | 'renew',
    options: { terminationDate?: string; renewMonths?: number } = {}
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyServiceBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM svc_contracts WHERE company_id = $1 AND contract_id = $2 FOR UPDATE`,
        [ctx.companyId, contractId]
      );
      if (!res.rows.length) {
        throw new Mod13ApiError(404, 'SVC_CONTRACT_NOT_FOUND', `Contrato #${contractId} no encontrado.`);
      }
      const c = res.rows[0];

      if (action === 'renew') {
        const oldEnd = isoDate(c.end_date);
        const startDt = new Date(`${oldEnd}T12:00:00Z`);
        startDt.setUTCDate(startDt.getUTCDate() + 1);
        const newStart = startDt.toISOString().slice(0, 10);
        const newEnd = addMonthsToIsoDate(newStart, options.renewMonths ?? 12);

        const nextNumRes = await client.query(
          `SELECT COALESCE(MAX(contract_num), 0)::BIGINT + 1 AS next_num FROM svc_contracts WHERE company_id = $1 AND series_id = 1`,
          [ctx.companyId]
        );
        const nextNum = Number(nextNumRes.rows[0].next_num);

        const ins = await client.query(
          `INSERT INTO svc_contracts (
             company_id, series_id, contract_num, contract_type, contract_class, template_id, status,
             bp_id, bp_code, bp_name, description, start_date, end_date,
             is_renewal_enabled, remind_before_qty, remind_before_unit, renewed_from_id,
             service_type, response_time_val, response_time_unit, resolution_time_val, resolution_time_unit,
             include_parts, include_labor, include_travel,
             parts_discount_pct, labor_discount_pct, travel_discount_pct,
             include_holidays, timezone_iana, annual_contract_val_lc, created_by, updated_by
           ) VALUES (
             $1, 1, $2, $3, $4, $5, 'APPROVED',
             $6, $7, $8, $9, $10::DATE, $11::DATE,
             $12, $13, $14, $15,
             $16, $17, $18, $19, $20,
             $21, $22, $23,
             $24, $25, $26,
             $27, $28, $29, $30, $30
           ) RETURNING *`,
          [
            ctx.companyId,
            nextNum,
            String(c.contract_type),
            String(c.contract_class),
            c.template_id ?? null,
            Number(c.bp_id),
            String(c.bp_code),
            String(c.bp_name),
            `Renovación ${c.description ?? `#${c.contract_num}`}`,
            newStart,
            newEnd,
            Boolean(c.is_renewal_enabled),
            c.remind_before_qty ?? 30,
            c.remind_before_unit ?? 'DAYS',
            contractId,
            String(c.service_type),
            Number(c.response_time_val),
            String(c.response_time_unit),
            Number(c.resolution_time_val),
            String(c.resolution_time_unit),
            Boolean(c.include_parts),
            Boolean(c.include_labor),
            Boolean(c.include_travel),
            Number(c.parts_discount_pct),
            Number(c.labor_discount_pct),
            Number(c.travel_discount_pct),
            Boolean(c.include_holidays),
            String(c.timezone_iana),
            String(c.annual_contract_val_lc),
            ctx.userId,
          ]
        );
        const newCid = Number(ins.rows[0].contract_id);
        await client.query(
          `INSERT INTO svc_contract_lines (
             contract_id, line_num, company_id, equipment_id, item_id, item_group_id, item_group_code,
             internal_serial_num, mnf_serial_num, line_start_date, line_end_date
           )
           SELECT $1, line_num, company_id, equipment_id, item_id, item_group_id, item_group_code,
                  internal_serial_num, mnf_serial_num, $2::DATE, $3::DATE
           FROM svc_contract_lines WHERE contract_id = $4 AND termination_date IS NULL`,
          [newCid, newStart, newEnd, contractId]
        );
        await client.query(
          `INSERT INTO svc_contract_coverage_hours (contract_id, weekday_num, company_id, is_covered, start_time, end_time)
           SELECT $1, weekday_num, company_id, is_covered, start_time, end_time
           FROM svc_contract_coverage_hours WHERE contract_id = $2`,
          [newCid, contractId]
        );
        return normalizeSvcRowDates(ins.rows[0]);
      }

      const nextStatus: SvcContractStatus =
        action === 'approve' ? 'APPROVED' : action === 'hold' ? 'ON_HOLD' : 'TERMINATED';
      const termDate =
        action === 'terminate'
          ? (options.terminationDate?.slice(0, 10) ?? new Date().toISOString().slice(0, 10))
          : null;
      const upd = await client.query(
        `UPDATE svc_contracts
         SET status = $3,
             termination_date = COALESCE($4::DATE, termination_date),
             updated_by = $5,
             updated_at = NOW(),
             version = version + 1
         WHERE company_id = $1 AND contract_id = $2
         RETURNING *`,
        [ctx.companyId, contractId, nextStatus, termDate, ctx.userId]
      );
      return normalizeSvcRowDates(upd.rows[0]);
    });
  }

  private async resolveServiceContractInTx(
    client: PoolClient,
    companyId: number,
    input: {
      bpId: number;
      equipmentId?: number | null;
      itemId?: number | null;
      itemGroupId?: number | null;
      internalSerialNum?: string | null;
      targetDate: string;
    }
  ): Promise<{
    contract: Record<string, unknown> | null;
    matchedScope: SvcContractType | null;
    coverageHours: SvcCoverageWindow[];
    contractHoldOrExpiredWarning: string | null;
  }> {
    const tDate = input.targetDate.slice(0, 10);

    // Determinar propietarios permitidos del equipo (incluyendo direct_bp_id para Reseller Edge Case #9)
    let allowedBpIds = [input.bpId];
    let resolvedItemGroupId = input.itemGroupId ?? null;
    let resolvedSerial = input.internalSerialNum ?? null;

    if (input.equipmentId) {
      const eqr = await client.query(
        `SELECT e.bp_id, e.direct_bp_id, e.item_id, e.internal_serial_num, it.item_group_id
         FROM svc_equipment_cards e
         LEFT JOIN demo_items it ON it.company_id = e.company_id AND it.item_id = e.item_id
         WHERE e.company_id = $1 AND e.equipment_id = $2`,
        [companyId, input.equipmentId]
      );
      if (eqr.rows.length) {
        const er = eqr.rows[0];
        allowedBpIds = Array.from(
          new Set(
            [input.bpId, Number(er.bp_id), er.direct_bp_id ? Number(er.direct_bp_id) : null].filter(
              (v): v is number => typeof v === 'number' && v > 0
            )
          )
        );
        if (!resolvedItemGroupId && er.item_group_id) resolvedItemGroupId = Number(er.item_group_id);
        if (!resolvedSerial && er.internal_serial_num) resolvedSerial = String(er.internal_serial_num);
      }
    } else if (input.itemId && !resolvedItemGroupId) {
      const itr = await client.query(
        `SELECT item_group_id FROM demo_items WHERE company_id = $1 AND item_id = $2`,
        [companyId, input.itemId]
      );
      if (itr.rows.length) resolvedItemGroupId = Number(itr.rows[0].item_group_id);
    }

    let matchedRow: Record<string, unknown> | null = null;
    let matchedScope: SvcContractType | null = null;

    // Prioridad 1: SERIAL_NUMBER
    if (input.equipmentId || resolvedSerial) {
      const r1 = await client.query(
        `SELECT c.*
         FROM svc_contracts c
         JOIN svc_contract_lines cl ON cl.contract_id = c.contract_id
         WHERE c.company_id = $1
           AND c.contract_type = 'SERIAL_NUMBER'
           AND c.status = 'APPROVED'
           AND c.bp_id = ANY($2::bigint[])
           AND $3::DATE BETWEEN c.start_date AND c.end_date
           AND (c.termination_date IS NULL OR c.termination_date > $3::DATE)
           AND (cl.termination_date IS NULL OR cl.termination_date > $3::DATE)
           AND (
             ($4::bigint IS NOT NULL AND cl.equipment_id = $4)
             OR ($5::varchar IS NOT NULL AND cl.internal_serial_num = $5)
           )
         ORDER BY CASE WHEN c.contract_class = 'VIP' THEN 0 ELSE 1 END, c.resolution_time_val ASC, c.contract_id DESC
         LIMIT 1`,
        [companyId, allowedBpIds, tDate, input.equipmentId ?? null, resolvedSerial ?? null]
      );
      if (r1.rows.length) {
        matchedRow = r1.rows[0];
        matchedScope = 'SERIAL_NUMBER';
      }
    }

    // Prioridad 2: ITEM_GROUP
    if (!matchedRow && resolvedItemGroupId) {
      const r2 = await client.query(
        `SELECT c.*
         FROM svc_contracts c
         JOIN svc_contract_lines cl ON cl.contract_id = c.contract_id
         WHERE c.company_id = $1
           AND c.contract_type = 'ITEM_GROUP'
           AND c.status = 'APPROVED'
           AND c.bp_id = $2
           AND $3::DATE BETWEEN c.start_date AND c.end_date
           AND (c.termination_date IS NULL OR c.termination_date > $3::DATE)
           AND (cl.termination_date IS NULL OR cl.termination_date > $3::DATE)
           AND cl.item_group_id = $4
         ORDER BY c.contract_id DESC
         LIMIT 1`,
        [companyId, input.bpId, tDate, resolvedItemGroupId]
      );
      if (r2.rows.length) {
        matchedRow = r2.rows[0];
        matchedScope = 'ITEM_GROUP';
      }
    }

    // Prioridad 3: CUSTOMER
    if (!matchedRow) {
      const r3 = await client.query(
        `SELECT c.*
         FROM svc_contracts c
         WHERE c.company_id = $1
           AND c.contract_type = 'CUSTOMER'
           AND c.status = 'APPROVED'
           AND c.bp_id = $2
           AND $3::DATE BETWEEN c.start_date AND c.end_date
           AND (c.termination_date IS NULL OR c.termination_date > $3::DATE)
         ORDER BY c.contract_id DESC
         LIMIT 1`,
        [companyId, input.bpId, tDate]
      );
      if (r3.rows.length) {
        matchedRow = r3.rows[0];
        matchedScope = 'CUSTOMER';
      }
    }

    let warning: string | null = null;
    let coverageHours = DEFAULT_WEEKDAY_COVERAGE;

    if (matchedRow) {
      const hRes = await client.query(
        `SELECT weekday_num, is_covered, start_time::TEXT AS start_time, end_time::TEXT AS end_time
         FROM svc_contract_coverage_hours
         WHERE company_id = $1 AND contract_id = $2
         ORDER BY weekday_num ASC`,
        [companyId, Number(matchedRow.contract_id)]
      );
      if (hRes.rows.length > 0) {
        coverageHours = hRes.rows.map((h) => ({
          weekdayNum: Number(h.weekday_num),
          isCovered: Boolean(h.is_covered),
          startTime: String(h.start_time),
          endTime: String(h.end_time),
        }));
      }
    } else {
      const warnRes = await client.query(
        `SELECT contract_num, status, end_date
         FROM svc_contracts
         WHERE company_id = $1 AND bp_id = ANY($2::bigint[])
           AND (status = 'ON_HOLD' OR (status = 'APPROVED' AND end_date < $3::DATE))
         ORDER BY contract_id DESC
         LIMIT 1`,
        [companyId, allowedBpIds, tDate]
      );
      if (warnRes.rows.length) {
        const w = warnRes.rows[0];
        warning =
          String(w.status) === 'ON_HOLD'
            ? `El contrato #${w.contract_num} del cliente se encuentra RETENIDO (ON_HOLD) y no otorga cobertura automática.`
            : `El contrato #${w.contract_num} venció el ${isoDate(w.end_date)} y no cubre el ticket actual.`;
      }
    }

    return {
      contract: matchedRow ? normalizeSvcRowDates(matchedRow) : null,
      matchedScope,
      coverageHours,
      contractHoldOrExpiredWarning: warning,
    };
  }

  async resolveServiceContract(
    ctx: Mod02Context,
    input: {
      bpCode: string;
      equipmentId?: number | null;
      itemCode?: string | null;
      itemGroupId?: number | null;
      internalSerialNum?: string | null;
      targetDate?: string;
    }
  ) {
    await this.ensureCompanyServiceBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const bp = await this.resolveBpInTx(client, ctx.companyId, input.bpCode);
      const item = input.itemCode ? await this.resolveItemInTx(client, ctx.companyId, input.itemCode) : null;
      return this.resolveServiceContractInTx(client, ctx.companyId, {
        bpId: bp.bp_id,
        equipmentId: input.equipmentId ?? null,
        itemId: item?.item_id ?? null,
        itemGroupId: input.itemGroupId ?? item?.item_group_id ?? null,
        internalSerialNum: input.internalSerialNum ?? null,
        targetDate: input.targetDate?.slice(0, 10) ?? new Date().toISOString().slice(0, 10),
      });
    });
  }

  // --------------------------------------------------------------------------
  // 4. Base de Conocimientos de Soluciones (ObjType 189 — FTS español)
  // --------------------------------------------------------------------------

  async listSolutions(
    ctx: Mod02Context,
    filters: { status?: SvcSolutionStatus } = {}
  ): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyServiceBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const conds = ['company_id = $1'];
      const vals: unknown[] = [ctx.companyId];
      if (filters.status) {
        vals.push(filters.status);
        conds.push(`status = $${vals.length}`);
      }
      const r = await client.query(
        `SELECT solution_id, company_id, solution_code, item_id, item_code, item_group_id, status,
                subject, symptom, cause, description, owner_user_id, usage_count, created_at, updated_at
         FROM svc_solutions
         WHERE ${conds.join(' AND ')}
         ORDER BY usage_count DESC, solution_id DESC`,
        vals
      );
      return r.rows.map(normalizeSvcRowDates);
    });
  }

  async createOrUpdateSolution(
    ctx: Mod02Context,
    input: {
      solutionId?: number;
      solutionCode: string;
      itemCode?: string | null;
      status?: SvcSolutionStatus;
      subject: string;
      symptom: string;
      cause?: string | null;
      description: string;
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyServiceBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const code = input.solutionCode.trim().toUpperCase();
      if (!code || !input.subject.trim() || !input.symptom.trim()) {
        throw new Mod13ApiError(400, 'SVC_INVALID_SOLUTION', 'Código, asunto y síntoma son obligatorios.');
      }
      const item = input.itemCode ? await this.resolveItemInTx(client, ctx.companyId, input.itemCode) : null;
      const ins = await client.query(
        `INSERT INTO svc_solutions (
           company_id, solution_code, item_id, item_code, item_group_id,
           status, subject, symptom, cause, description, owner_user_id, created_by, updated_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11, $11)
         ON CONFLICT (company_id, solution_code) DO UPDATE SET
           item_id = COALESCE(EXCLUDED.item_id, svc_solutions.item_id),
           item_code = COALESCE(EXCLUDED.item_code, svc_solutions.item_code),
           status = EXCLUDED.status,
           subject = EXCLUDED.subject,
           symptom = EXCLUDED.symptom,
           cause = EXCLUDED.cause,
           description = EXCLUDED.description,
           updated_by = EXCLUDED.updated_by,
           updated_at = NOW(),
           version = svc_solutions.version + 1
         RETURNING solution_id, company_id, solution_code, item_id, item_code, item_group_id, status,
                   subject, symptom, cause, description, owner_user_id, usage_count, created_at, updated_at`,
        [
          ctx.companyId,
          code,
          item?.item_id ?? null,
          item?.item_code ?? null,
          item?.item_group_id ?? null,
          input.status ?? 'PUBLISH',
          input.subject.trim(),
          input.symptom.trim(),
          input.cause ?? null,
          input.description.trim(),
          ctx.userId,
        ]
      );
      return normalizeSvcRowDates(ins.rows[0]);
    });
  }

  async searchSolutionsFullText(
    ctx: Mod02Context,
    params: { q: string; status?: SvcSolutionStatus | null; itemId?: number | null; limit?: number }
  ): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyServiceBootstrapped(ctx);
    const queryText = params.q.trim();
    if (!queryText) return this.listSolutions(ctx, params.status ? { status: params.status } : {});

    // Construir expresión OR segura sobre tokens + bonus por coincidencia exacta
    const tokens = queryText
      .replace(/[^a-zA-Z0-9áéíóúüñÁÉÍÓÚÜÑ-]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter((t) => t.length >= 2);
    const orQueryStr = tokens.length > 0 ? tokens.join(' OR ') : queryText;

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const conds = ['company_id = $1'];
      const vals: unknown[] = [ctx.companyId, queryText, orQueryStr];

      if (params.status) {
        vals.push(params.status);
        conds.push(`status = $${vals.length}`);
      }
      if (params.itemId) {
        vals.push(params.itemId);
        conds.push(`(item_id = $${vals.length} OR item_id IS NULL)`);
      }

      conds.push(`(
        search_vector @@ websearch_to_tsquery('spanish', $3)
        OR search_vector @@ plainto_tsquery('spanish', $2)
      )`);

      const r = await client.query(
        `SELECT solution_id, company_id, solution_code, item_id, item_code, status,
                subject, symptom, cause, description, owner_user_id, usage_count,
                (
                  ts_rank(search_vector, websearch_to_tsquery('spanish', $3))
                  + CASE WHEN search_vector @@ plainto_tsquery('spanish', $2) THEN 2.0 ELSE 0.0 END
                )::NUMERIC(10,4) AS rank_score
         FROM svc_solutions
         WHERE ${conds.join(' AND ')}
         ORDER BY rank_score DESC, usage_count DESC, solution_id ASC
         LIMIT ${Math.min(50, Math.max(1, params.limit ?? 20))}`,
        vals
      );
      return r.rows.map(normalizeSvcRowDates);
    });
  }

  // --------------------------------------------------------------------------
  // 5. Llamadas de Servicio (ObjType 191), Reloj SLA Hábil, Visitas y Gastos
  // --------------------------------------------------------------------------

  private async getHolidayDatesSetInTx(client: PoolClient, companyId: number): Promise<Set<string>> {
    const r = await client.query(
      `SELECT holiday_date FROM rsc_plant_holidays WHERE company_id = $1 AND capacity_multiplier = 0`,
      [companyId]
    );
    return new Set(r.rows.map((h) => isoDate(h.holiday_date)));
  }

  private async getCoverageForContractInTx(
    client: PoolClient,
    companyId: number,
    contractId: number | null
  ): Promise<{
    windows: SvcCoverageWindow[];
    includeHolidays: boolean;
    timezoneIana: string;
    responseSec: number;
    resolutionSec: number;
  }> {
    if (!contractId) {
      return {
        windows: DEFAULT_WEEKDAY_COVERAGE,
        includeHolidays: false,
        timezoneIana: 'America/Asuncion',
        responseSec: 4 * 3600,
        resolutionSec: 24 * 3600,
      };
    }
    const cRes = await client.query(`SELECT * FROM svc_contracts WHERE company_id = $1 AND contract_id = $2`, [companyId, contractId]);
    const hRes = await client.query(
      `SELECT weekday_num, is_covered, start_time::TEXT AS start_time, end_time::TEXT AS end_time
       FROM svc_contract_coverage_hours WHERE company_id = $1 AND contract_id = $2 ORDER BY weekday_num ASC`,
      [companyId, contractId]
    );
    const c = cRes.rows[0];
    const windows =
      hRes.rows.length > 0
        ? hRes.rows.map((h) => ({
            weekdayNum: Number(h.weekday_num),
            isCovered: Boolean(h.is_covered),
            startTime: String(h.start_time),
            endTime: String(h.end_time),
          }))
        : DEFAULT_WEEKDAY_COVERAGE;

    return {
      windows,
      includeHolidays: Boolean(c?.include_holidays),
      timezoneIana: String(c?.timezone_iana || 'America/Asuncion'),
      responseSec: slaDurationToSeconds(
        Number(c?.response_time_val ?? 4),
        String(c?.response_time_unit || 'HOURS') as SvcSlaTimeUnit
      ),
      resolutionSec: slaDurationToSeconds(
        Number(c?.resolution_time_val ?? 24),
        String(c?.resolution_time_unit || 'HOURS') as SvcSlaTimeUnit
      ),
    };
  }

  async listCalls(
    ctx: Mod02Context,
    filters: {
      callCategory?: SvcCallCategory;
      queueId?: number;
      priority?: SvcCallPriority;
      statusId?: number;
      technician?: string;
      q?: string;
    } = {}
  ): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyServiceBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const conds = ['c.company_id = $1'];
      const vals: unknown[] = [ctx.companyId];
      if (filters.callCategory) {
        vals.push(filters.callCategory);
        conds.push(`c.call_category = $${vals.length}`);
      }
      if (filters.queueId) {
        vals.push(filters.queueId);
        conds.push(`c.queue_id = $${vals.length}`);
      }
      if (filters.priority) {
        vals.push(filters.priority);
        conds.push(`c.priority = $${vals.length}`);
      }
      if (filters.statusId) {
        vals.push(filters.statusId);
        conds.push(`c.status_id = $${vals.length}`);
      }
      if (filters.technician?.trim()) {
        vals.push(`%${filters.technician.trim()}%`);
        conds.push(
          `(COALESCE(c.technician_emp_id::TEXT, '') ILIKE $${vals.length} OR COALESCE(c.assignee_user_id::TEXT, '') ILIKE $${vals.length})`
        );
      }
      if (filters.q?.trim()) {
        vals.push(`%${filters.q.trim()}%`);
        conds.push(
          `(c.subject ILIKE $${vals.length} OR c.bp_name ILIKE $${vals.length} OR c.bp_code ILIKE $${vals.length} OR c.call_num::TEXT ILIKE $${vals.length})`
        );
      }
      const callsRes = await client.query(
        `SELECT c.*, st.status_code, st.name AS status_name, st.is_closed_status, st.pauses_sla_clock,
                q.queue_code, q.description AS queue_name,
                ct.contract_num, ct.contract_type, ct.status AS contract_status
         FROM svc_calls c
         JOIN svc_call_statuses st ON st.status_id = c.status_id
         LEFT JOIN svc_queues q ON q.queue_id = c.queue_id
         LEFT JOIN svc_contracts ct ON ct.contract_id = c.contract_id
         WHERE ${conds.join(' AND ')}
         ORDER BY c.call_id DESC`,
        vals
      );
      if (callsRes.rows.length === 0) return [];
      const callIds = callsRes.rows.map((r) => Number(r.call_id));
      const schedRes = await client.query(`SELECT * FROM svc_call_schedules WHERE company_id = $1 AND call_id = ANY($2::bigint[]) ORDER BY scheduled_start ASC`, [ctx.companyId, callIds]);
      const solRes = await client.query(
        `SELECT cs.*, s.solution_code, s.subject, s.status AS solution_status
         FROM svc_call_solutions cs
         JOIN svc_solutions s ON s.solution_id = cs.solution_id
         WHERE cs.company_id = $1 AND cs.call_id = ANY($2::bigint[])`,
        [ctx.companyId, callIds]
      );
      const expRes = await client.query(`SELECT * FROM svc_call_expenses WHERE company_id = $1 AND call_id = ANY($2::bigint[]) ORDER BY line_num ASC`, [ctx.companyId, callIds]);
      const pauseRes = await client.query(`SELECT * FROM svc_call_sla_pauses WHERE company_id = $1 AND call_id = ANY($2::bigint[]) ORDER BY pause_id ASC`, [ctx.companyId, callIds]);

      const groupByCall = <T extends Record<string, unknown>>(rows: T[]) => {
        const m = new Map<number, T[]>();
        for (const r of rows) {
          const id = Number(r.call_id);
          const arr = m.get(id) ?? [];
          arr.push(normalizeSvcRowDates(r));
          m.set(id, arr);
        }
        return m;
      };
      const mSched = groupByCall(schedRes.rows);
      const mSol = groupByCall(solRes.rows);
      const mExp = groupByCall(expRes.rows);
      const mPause = groupByCall(pauseRes.rows);

      return callsRes.rows.map((c) => {
        const cid = Number(c.call_id);
        return {
          ...normalizeSvcRowDates(c),
          schedules: mSched.get(cid) ?? [],
          solutions: mSol.get(cid) ?? [],
          expenses: mExp.get(cid) ?? [],
          slaPauses: mPause.get(cid) ?? [],
        };
      });
    });
  }

  async createOrUpdateCall(
    ctx: Mod02Context,
    input: {
      callId?: number;
      callCategory?: SvcCallCategory;
      subject: string;
      bpCode: string;
      equipmentId?: number | null;
      itemCode?: string | null;
      internalSerialNum?: string | null;
      contractId?: number | null;
      autoResolveContract?: boolean;
      priority?: SvcCallPriority;
      originId?: number | null;
      problemTypeId?: number | null;
      problemSubtypeId?: number | null;
      callTypeId?: number | null;
      queueId?: number | null;
      queueCode?: string | null;
      assigneeUserId?: number | null;
      technicianEmpId?: number | null;
      description?: string | null;
      openedAt?: string | null;
      initialSchedule?: {
        technicianEmpId: number;
        scheduledStart: string;
        scheduledEnd: string;
        technicianNotes?: string | null;
      } | null;
    }
  ): Promise<{
    call: Record<string, unknown>;
    matchedContractScope: SvcContractType | null;
    contractHoldOrExpiredWarning: string | null;
  }> {
    await this.ensureCompanyServiceBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      if (input.callId) {
        const exRes = await client.query(
          `SELECT * FROM svc_calls WHERE company_id = $1 AND call_id = $2 FOR UPDATE`,
          [ctx.companyId, input.callId]
        );
        if (!exRes.rows.length) {
          throw new Mod13ApiError(404, 'SVC_CALL_NOT_FOUND', `Llamada de servicio #${input.callId} no encontrada.`);
        }
        const ex = exRes.rows[0];
        let nextContractId = ex.contract_id ? Number(ex.contract_id) : null;
        let contractEndSnap = ex.contract_end_date_snap ? isoDate(ex.contract_end_date_snap) : null;
        let nextResponseDue = ex.response_due_at ? (ex.response_due_at as Date).toISOString() : null;
        let nextResolutionDue = ex.resolution_due_at ? (ex.resolution_due_at as Date).toISOString() : null;
        let warning: string | null = null;
        let scope: SvcContractType | null = null;

        let newEqId = input.equipmentId !== undefined ? input.equipmentId : ex.equipment_id ? Number(ex.equipment_id) : null;
        let newItemId = ex.item_id ? Number(ex.item_id) : null;
        let newItemCode = ex.item_code ? String(ex.item_code) : null;
        let newItemName = ex.item_name ? String(ex.item_name) : null;
        let newSn = ex.internal_serial_num ? String(ex.internal_serial_num) : null;

        if (input.equipmentId !== undefined && input.equipmentId !== (ex.equipment_id ? Number(ex.equipment_id) : null)) {
          if (input.equipmentId) {
            const eqRes = await client.query(
              `SELECT * FROM svc_equipment_cards WHERE company_id = $1 AND equipment_id = $2`,
              [ctx.companyId, input.equipmentId]
            );
            if (!eqRes.rows.length) {
              throw new Mod13ApiError(404, 'SVC_EQUIPMENT_NOT_FOUND', `Equipo #${input.equipmentId} no encontrado.`);
            }
            const eq = eqRes.rows[0];
            newEqId = Number(eq.equipment_id);
            newItemId = Number(eq.item_id);
            newItemCode = String(eq.item_code);
            newItemName = String(eq.item_name);
            newSn = String(eq.internal_serial_num);
          }

          const openedIso = (ex.opened_at instanceof Date ? ex.opened_at.toISOString() : String(ex.opened_at));
          const resolved = await this.resolveServiceContractInTx(client, ctx.companyId, {
            bpId: Number(ex.bp_id),
            equipmentId: newEqId,
            itemId: newItemId,
            internalSerialNum: newSn,
            targetDate: openedIso.slice(0, 10),
          });
          nextContractId = resolved.contract ? Number(resolved.contract.contract_id) : null;
          contractEndSnap = resolved.contract ? isoDate(resolved.contract.end_date) : null;
          warning = resolved.contractHoldOrExpiredWarning;
          scope = resolved.matchedScope;

          const holidays = await this.getHolidayDatesSetInTx(client, ctx.companyId);
          const sla = await this.getCoverageForContractInTx(client, ctx.companyId, nextContractId);
          nextResponseDue = addBusinessDuration({
            startIso: openedIso,
            durationSeconds: sla.responseSec,
            windows: sla.windows,
            includeHolidays: sla.includeHolidays,
            holidayDates: holidays,
            timezoneIana: sla.timezoneIana,
          });
          nextResolutionDue = addBusinessDuration({
            startIso: openedIso,
            durationSeconds: sla.resolutionSec,
            windows: sla.windows,
            includeHolidays: sla.includeHolidays,
            holidayDates: holidays,
            timezoneIana: sla.timezoneIana,
          });
        }

        const upd = await client.query(
          `UPDATE svc_calls
           SET subject = COALESCE($3, subject),
               priority = COALESCE($4, priority),
               queue_id = COALESCE($5, queue_id),
               assignee_user_id = COALESCE($6, assignee_user_id),
               technician_emp_id = COALESCE($7, technician_emp_id),
               equipment_id = $8,
               item_id = $9,
               item_code = $10,
               item_name = $11,
               internal_serial_num = $12,
               contract_id = $13,
               contract_end_date_snap = $14::DATE,
               response_due_at = $15::TIMESTAMPTZ,
               resolution_due_at = $16::TIMESTAMPTZ,
               description = COALESCE($17, description),
               updated_by = $18,
               updated_at = NOW(),
               version = version + 1
           WHERE company_id = $1 AND call_id = $2
           RETURNING *`,
          [
            ctx.companyId,
            input.callId,
            input.subject ? input.subject.trim() : null,
            input.priority ?? null,
            input.queueId ?? null,
            input.assigneeUserId ?? null,
            input.technicianEmpId ?? null,
            newEqId,
            newItemId,
            newItemCode,
            newItemName,
            newSn,
            nextContractId,
            contractEndSnap,
            nextResponseDue,
            nextResolutionDue,
            input.description ?? null,
            ctx.userId,
          ]
        );
        return {
          call: normalizeSvcRowDates(upd.rows[0]),
          matchedContractScope: scope,
          contractHoldOrExpiredWarning: warning,
        };
      }

      // Creación nueva Llamada
      if (!input.subject.trim()) {
        throw new Mod13ApiError(400, 'SVC_SUBJECT_REQUIRED', 'El asunto de la llamada es obligatorio.');
      }
      const bp = await this.resolveBpInTx(client, ctx.companyId, input.bpCode);
      const callCategory: SvcCallCategory = input.callCategory ?? 'SALES';

      let eqId = input.equipmentId ?? null;
      let itemId: number | null = null;
      let itemCode: string | null = input.itemCode ?? null;
      let itemName: string | null = null;
      let itemGroupId: number | null = null;
      let sn: string | null = input.internalSerialNum ?? null;
      let mnfSn: string | null = null;

      if (eqId) {
        const eqRes = await client.query(
          `SELECT * FROM svc_equipment_cards WHERE company_id = $1 AND equipment_id = $2`,
          [ctx.companyId, eqId]
        );
        if (!eqRes.rows.length) {
          throw new Mod13ApiError(404, 'SVC_EQUIPMENT_NOT_FOUND', `Tarjeta de equipo #${eqId} no encontrada.`);
        }
        const eq = eqRes.rows[0];
        itemId = Number(eq.item_id);
        itemCode = String(eq.item_code);
        itemName = String(eq.item_name);
        sn = String(eq.internal_serial_num);
        mnfSn = eq.mnf_serial_num ? String(eq.mnf_serial_num) : null;
      } else if (sn) {
        const eqRes = await client.query(
          `SELECT * FROM svc_equipment_cards WHERE company_id = $1 AND internal_serial_num = $2 LIMIT 1`,
          [ctx.companyId, sn.trim()]
        );
        if (eqRes.rows.length) {
          const eq = eqRes.rows[0];
          eqId = Number(eq.equipment_id);
          itemId = Number(eq.item_id);
          itemCode = String(eq.item_code);
          itemName = String(eq.item_name);
          mnfSn = eq.mnf_serial_num ? String(eq.mnf_serial_num) : null;
        }
      }

      if (itemCode && !itemId) {
        const it = await this.resolveItemInTx(client, ctx.companyId, itemCode);
        itemId = it.item_id;
        itemCode = it.item_code;
        itemName = it.name;
        itemGroupId = it.item_group_id;
      } else if (itemId) {
        const it = await this.resolveItemInTx(client, ctx.companyId, undefined, itemId);
        itemGroupId = it.item_group_id;
      }

      const openedAtIso = input.openedAt ? new Date(input.openedAt).toISOString() : new Date().toISOString();
      const openedDateStr = openedAtIso.slice(0, 10);

      let resolvedContractId = input.contractId ?? null;
      let contractEndSnap: string | null = null;
      let matchedScope: SvcContractType | null = null;
      let warning: string | null = null;

      if (!resolvedContractId && input.autoResolveContract !== false && callCategory === 'SALES') {
        const resolved = await this.resolveServiceContractInTx(client, ctx.companyId, {
          bpId: bp.bp_id,
          equipmentId: eqId,
          itemId,
          itemGroupId,
          internalSerialNum: sn,
          targetDate: openedDateStr,
        });
        resolvedContractId = resolved.contract ? Number(resolved.contract.contract_id) : null;
        contractEndSnap = resolved.contract ? isoDate(resolved.contract.end_date) : null;
        matchedScope = resolved.matchedScope;
        warning = resolved.contractHoldOrExpiredWarning;
      } else if (resolvedContractId) {
        const cr = await client.query(
          `SELECT contract_type, end_date FROM svc_contracts WHERE company_id = $1 AND contract_id = $2`,
          [ctx.companyId, resolvedContractId]
        );
        if (cr.rows.length) {
          contractEndSnap = isoDate(cr.rows[0].end_date);
          matchedScope = String(cr.rows[0].contract_type) as SvcContractType;
        }
      }

      const holidays = await this.getHolidayDatesSetInTx(client, ctx.companyId);
      const sla = await this.getCoverageForContractInTx(client, ctx.companyId, resolvedContractId);
      const responseDueAt = addBusinessDuration({
        startIso: openedAtIso,
        durationSeconds: sla.responseSec,
        windows: sla.windows,
        includeHolidays: sla.includeHolidays,
        holidayDates: holidays,
        timezoneIana: sla.timezoneIana,
      });
      const resolutionDueAt = addBusinessDuration({
        startIso: openedAtIso,
        durationSeconds: sla.resolutionSec,
        windows: sla.windows,
        includeHolidays: sla.includeHolidays,
        holidayDates: holidays,
        timezoneIana: sla.timezoneIana,
      });

      const openStatusRes = await client.query(
        `SELECT status_id FROM svc_call_statuses WHERE company_id = $1 AND status_code = 'OPEN' LIMIT 1`,
        [ctx.companyId]
      );
      const openStatusId = Number(openStatusRes.rows[0].status_id);

      let queueId = input.queueId ?? null;
      if (!queueId && input.queueCode) {
        const qr = await client.query(
          `SELECT queue_id FROM svc_queues WHERE company_id = $1 AND queue_code = $2`,
          [ctx.companyId, input.queueCode.trim().toUpperCase()]
        );
        queueId = qr.rows[0]?.queue_id ? Number(qr.rows[0].queue_id) : null;
      }
      if (!queueId) {
        const qr = await client.query(
          `SELECT queue_id FROM svc_queues WHERE company_id = $1 AND is_active = TRUE ORDER BY queue_id ASC LIMIT 1`,
          [ctx.companyId]
        );
        queueId = qr.rows[0]?.queue_id ? Number(qr.rows[0].queue_id) : null;
      }

      const nextCallNumRes = await client.query(
        `SELECT COALESCE(MAX(call_num), 0)::BIGINT + 1 AS next_num FROM svc_calls WHERE company_id = $1 AND series_id = 1`,
        [ctx.companyId]
      );
      const callNum = Number(nextCallNumRes.rows[0].next_num);

      const ins = await client.query(
        `INSERT INTO svc_calls (
           company_id, series_id, call_num, call_category, subject,
           bp_id, bp_code, bp_name,
           equipment_id, item_id, item_code, item_name, internal_serial_num, mnf_serial_num,
           contract_id, contract_end_date_snap,
           status_id, priority, origin_id, problem_type_id, problem_subtype_id, call_type_id,
           queue_id, assignee_user_id, technician_emp_id,
           opened_at, response_due_at, resolution_due_at, description,
           created_by, updated_by
         ) VALUES (
           $1, 1, $2, $3, $4,
           $5, $6, $7,
           $8, $9, $10, $11, $12, $13,
           $14, $15::DATE,
           $16, $17, $18, $19, $20, $21,
           $22, $23, $24,
           $25::TIMESTAMPTZ, $26::TIMESTAMPTZ, $27::TIMESTAMPTZ, $28,
           $29, $29
         ) RETURNING *`,
        [
          ctx.companyId,
          callNum,
          callCategory,
          input.subject.trim(),
          bp.bp_id,
          bp.bp_code,
          bp.bp_name,
          eqId,
          itemId,
          itemCode,
          itemName,
          sn,
          mnfSn,
          resolvedContractId,
          contractEndSnap,
          openStatusId,
          input.priority ?? 'MEDIUM',
          input.originId ?? null,
          input.problemTypeId ?? null,
          input.problemSubtypeId ?? null,
          input.callTypeId ?? null,
          queueId,
          input.assigneeUserId ?? ctx.userId,
          input.technicianEmpId ?? null,
          openedAtIso,
          responseDueAt,
          resolutionDueAt,
          input.description ?? null,
          ctx.userId,
        ]
      );
      const createdCall = ins.rows[0];

      if (input.initialSchedule) {
        await client.query(
          `INSERT INTO svc_call_schedules (
             company_id, call_id, technician_emp_id, scheduled_start, scheduled_end, technician_notes
           ) VALUES ($1, $2, $3, $4::TIMESTAMPTZ, $5::TIMESTAMPTZ, $6)`,
          [
            ctx.companyId,
            Number(createdCall.call_id),
            input.initialSchedule.technicianEmpId,
            input.initialSchedule.scheduledStart,
            input.initialSchedule.scheduledEnd,
            input.initialSchedule.technicianNotes ?? null,
          ]
        );
      }

      return {
        call: normalizeSvcRowDates(createdCall),
        matchedContractScope: matchedScope,
        contractHoldOrExpiredWarning: warning,
      };
    });
  }

  async recordFirstResponse(
    ctx: Mod02Context,
    callId: number,
    respondedAtIso?: string
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyServiceBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT * FROM svc_calls WHERE company_id = $1 AND call_id = $2 FOR UPDATE`,
        [ctx.companyId, callId]
      );
      if (!r.rows.length) throw new Mod13ApiError(404, 'SVC_CALL_NOT_FOUND', `Llamada #${callId} no encontrada.`);
      const call = r.rows[0];
      const respIso = respondedAtIso ? new Date(respondedAtIso).toISOString() : new Date().toISOString();
      const met = call.response_due_at
        ? new Date(respIso).getTime() <= (call.response_due_at as Date).getTime()
        : true;

      const upd = await client.query(
        `UPDATE svc_calls
         SET responded_at = COALESCE(responded_at, $3::TIMESTAMPTZ),
             response_sla_met = COALESCE(response_sla_met, $4),
             updated_by = $5,
             updated_at = NOW()
         WHERE company_id = $1 AND call_id = $2
         RETURNING *`,
        [ctx.companyId, callId, respIso, met, ctx.userId]
      );
      return normalizeSvcRowDates(upd.rows[0]);
    });
  }

  async transitionCallStatus(
    ctx: Mod02Context,
    callId: number,
    input: {
      statusCode: string;
      resolutionText?: string | null;
      transitionAt?: string | null;
      forceCloseOpenSchedules?: boolean;
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyServiceBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      await syncMod09CatalogToOperationalInTx(client, ctx.companyId);
      const callRes = await client.query(
        `SELECT c.*, st.status_code AS old_status_code, st.is_closed_status AS old_closed, st.pauses_sla_clock AS old_pauses
         FROM svc_calls c
         JOIN svc_call_statuses st ON st.status_id = c.status_id
         WHERE c.company_id = $1 AND c.call_id = $2
         FOR UPDATE OF c`,
        [ctx.companyId, callId]
      );
      if (!callRes.rows.length) {
        throw new Mod13ApiError(404, 'SVC_CALL_NOT_FOUND', `Llamada #${callId} no encontrada.`);
      }
      const call = callRes.rows[0];

      const stRes = await client.query(
        `SELECT * FROM svc_call_statuses WHERE company_id = $1 AND status_code = $2`,
        [ctx.companyId, input.statusCode.trim().toUpperCase()]
      );
      if (!stRes.rows.length) {
        throw new Mod13ApiError(404, 'SVC_STATUS_NOT_FOUND', `Estado '${input.statusCode}' no encontrado.`);
      }
      const nextSt = stRes.rows[0];
      const nextStatusId = Number(nextSt.status_id);
      const nextClosed = Boolean(nextSt.is_closed_status);
      const nextPauses = Boolean(nextSt.pauses_sla_clock);
      const requiresRes = Boolean(nextSt.requires_resolution_txt);

      const finalResolutionText =
        input.resolutionText !== undefined
          ? input.resolutionText
          : call.resolution_text
            ? String(call.resolution_text)
            : '';

      if (nextClosed && requiresRes && String(finalResolutionText ?? '').trim() === '') {
        throw new Mod13ApiError(
          422,
          'SVC_RESOLUTION_REQUIRED',
          'Este estado de cierre exige registrar el detalle de resolución técnica.'
        );
      }

      if (nextClosed) {
        const openSched = await client.query(
          `SELECT COUNT(*)::INT AS cnt FROM svc_call_schedules WHERE company_id = $1 AND call_id = $2 AND is_closed = FALSE`,
          [ctx.companyId, callId]
        );
        if (Number(openSched.rows[0]?.cnt ?? 0) > 0) {
          if (input.forceCloseOpenSchedules) {
            await client.query(
              `UPDATE svc_call_schedules SET is_closed = TRUE WHERE company_id = $1 AND call_id = $2 AND is_closed = FALSE`,
              [ctx.companyId, callId]
            );
          } else {
            throw new Mod13ApiError(
              409,
              'SVC_OPEN_SCHEDULES_EXIST',
              'Existen visitas de técnico abiertas asociadas a la llamada; ciérrelas antes de cerrar el ticket.'
            );
          }
        }
      }

      const nowIso = input.transitionAt ? new Date(input.transitionAt).toISOString() : new Date().toISOString();
      let slaPausedSince: string | null = call.sla_paused_since
        ? (call.sla_paused_since as Date).toISOString()
        : null;
      let totalPausedSec = Number(call.total_paused_seconds ?? 0);
      let resolutionDueAt: string | null = call.resolution_due_at
        ? (call.resolution_due_at as Date).toISOString()
        : null;

      // Saliendo de pausa activa (o cerrando estando pausada)
      if (slaPausedSince && (!nextPauses || nextClosed)) {
        const holidays = await this.getHolidayDatesSetInTx(client, ctx.companyId);
        const sla = await this.getCoverageForContractInTx(
          client,
          ctx.companyId,
          call.contract_id ? Number(call.contract_id) : null
        );
        const pausedBizSec = countBusinessSeconds({
          startIso: slaPausedSince,
          endIso: nowIso,
          windows: sla.windows,
          includeHolidays: sla.includeHolidays,
          holidayDates: holidays,
          timezoneIana: sla.timezoneIana,
        });

        await client.query(
          `UPDATE svc_call_sla_pauses
           SET resumed_at = $3::TIMESTAMPTZ,
               effective_biz_seconds = $4
           WHERE company_id = $1 AND call_id = $2 AND resumed_at IS NULL`,
          [ctx.companyId, callId, nowIso, pausedBizSec]
        );

        if (resolutionDueAt && pausedBizSec > 0) {
          resolutionDueAt = addBusinessDuration({
            startIso: resolutionDueAt,
            durationSeconds: pausedBizSec,
            windows: sla.windows,
            includeHolidays: sla.includeHolidays,
            holidayDates: holidays,
            timezoneIana: sla.timezoneIana,
          });
        }
        totalPausedSec += pausedBizSec;
        slaPausedSince = null;
      } else if (!slaPausedSince && nextPauses && !nextClosed) {
        // Entrando a estado con pausa de reloj SLA
        slaPausedSince = nowIso;
        await client.query(
          `INSERT INTO svc_call_sla_pauses (company_id, call_id, status_id, paused_at)
           VALUES ($1, $2, $3, $4::TIMESTAMPTZ)`,
          [ctx.companyId, callId, nextStatusId, nowIso]
        );
      }

      const closedAtIso = nextClosed ? nowIso : null;
      const resolutionSlaMet =
        nextClosed && resolutionDueAt
          ? new Date(nowIso).getTime() <= new Date(resolutionDueAt).getTime()
          : nextClosed
            ? true
            : null;

      const upd = await client.query(
        `UPDATE svc_calls
         SET status_id = $3,
             sla_paused_since = $4::TIMESTAMPTZ,
             total_paused_seconds = $5,
             resolution_due_at = $6::TIMESTAMPTZ,
             closed_at = $7::TIMESTAMPTZ,
             resolution_sla_met = $8,
             resolution_text = $9,
             updated_by = $10,
             updated_at = NOW(),
             version = version + 1
         WHERE company_id = $1 AND call_id = $2
         RETURNING *`,
        [
          ctx.companyId,
          callId,
          nextStatusId,
          slaPausedSince,
          totalPausedSec,
          resolutionDueAt,
          closedAtIso,
          resolutionSlaMet,
          finalResolutionText || null,
          ctx.userId,
        ]
      );
      return normalizeSvcRowDates(upd.rows[0]);
    });
  }

  async linkOrCreateCallSolution(
    ctx: Mod02Context,
    callId: number,
    input: {
      solutionId?: number;
      solutionCode?: string;
      newSolution?: {
        solutionCode: string;
        status?: SvcSolutionStatus;
        subject: string;
        symptom: string;
        cause?: string;
        description: string;
      };
    }
  ): Promise<{ linked: boolean; solution: Record<string, unknown> }> {
    await this.ensureCompanyServiceBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const cChk = await client.query(
        `SELECT call_id, item_id, item_code FROM svc_calls WHERE company_id = $1 AND call_id = $2`,
        [ctx.companyId, callId]
      );
      if (!cChk.rows.length) {
        throw new Mod13ApiError(404, 'SVC_CALL_NOT_FOUND', `Llamada #${callId} no encontrada.`);
      }

      let solId = input.solutionId ?? 0;
      if (!solId && input.solutionCode) {
        const sr = await client.query(
          `SELECT solution_id FROM svc_solutions WHERE company_id = $1 AND solution_code = $2`,
          [ctx.companyId, input.solutionCode.trim().toUpperCase()]
        );
        solId = sr.rows[0]?.solution_id ? Number(sr.rows[0].solution_id) : 0;
      } else if (!solId && input.newSolution) {
        const ns = input.newSolution;
        const ins = await client.query(
          `INSERT INTO svc_solutions (
             company_id, solution_code, item_id, item_code, status, subject, symptom, cause, description,
             owner_user_id, created_by, updated_by
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10, $10)
           RETURNING solution_id`,
          [
            ctx.companyId,
            ns.solutionCode.trim().toUpperCase(),
            cChk.rows[0].item_id ?? null,
            cChk.rows[0].item_code ?? null,
            ns.status ?? 'PUBLISH',
            ns.subject.trim(),
            ns.symptom.trim(),
            ns.cause ?? null,
            ns.description.trim(),
            ctx.userId,
          ]
        );
        solId = Number(ins.rows[0].solution_id);
      }

      if (!solId) {
        throw new Mod13ApiError(404, 'SVC_SOLUTION_NOT_FOUND', 'Solución de conocimiento no encontrada.');
      }

      const linkIns = await client.query(
        `INSERT INTO svc_call_solutions (call_id, solution_id, company_id, linked_by)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (call_id, solution_id) DO NOTHING
         RETURNING solution_id`,
        [callId, solId, ctx.companyId, ctx.userId]
      );

      let solRowRes;
      if (linkIns.rows.length > 0) {
        solRowRes = await client.query(
          `UPDATE svc_solutions
           SET usage_count = usage_count + 1, updated_at = NOW()
           WHERE company_id = $1 AND solution_id = $2
           RETURNING solution_id, company_id, solution_code, item_id, item_code, status,
                     subject, symptom, cause, description, owner_user_id, usage_count`,
          [ctx.companyId, solId]
        );
      } else {
        solRowRes = await client.query(
          `SELECT solution_id, company_id, solution_code, item_id, item_code, status,
                  subject, symptom, cause, description, owner_user_id, usage_count
           FROM svc_solutions WHERE company_id = $1 AND solution_id = $2`,
          [ctx.companyId, solId]
        );
      }

      return { linked: true, solution: normalizeSvcRowDates(solRowRes.rows[0]) };
    });
  }

  async manageCallSchedules(
    ctx: Mod02Context,
    callId: number,
    action: 'LIST' | 'CREATE' | 'CHECKIN' | 'CHECKOUT',
    payload: Record<string, unknown> = {}
  ): Promise<unknown> {
    await this.ensureCompanyServiceBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const cChk = await client.query(
        `SELECT call_id FROM svc_calls WHERE company_id = $1 AND call_id = $2`,
        [ctx.companyId, callId]
      );
      if (!cChk.rows.length) throw new Mod13ApiError(404, 'SVC_CALL_NOT_FOUND', `Llamada #${callId} no encontrada.`);

      if (action === 'LIST') {
        const r = await client.query(
          `SELECT * FROM svc_call_schedules WHERE company_id = $1 AND call_id = $2 ORDER BY scheduled_start ASC`,
          [ctx.companyId, callId]
        );
        return r.rows.map(normalizeSvcRowDates);
      }

      if (action === 'CREATE') {
        const r = await client.query(
          `INSERT INTO svc_call_schedules (
             company_id, call_id, technician_emp_id, scheduled_start, scheduled_end, technician_notes
           ) VALUES ($1, $2, $3, $4::TIMESTAMPTZ, $5::TIMESTAMPTZ, $6) RETURNING *`,
          [
            ctx.companyId,
            callId,
            Number(payload.technicianEmpId ?? ctx.userId),
            String(payload.scheduledStart),
            String(payload.scheduledEnd),
            payload.technicianNotes ? String(payload.technicianNotes) : null,
          ]
        );
        return normalizeSvcRowDates(r.rows[0]);
      }

      const scheduleId = Number(payload.scheduleId ?? 0);
      if (action === 'CHECKIN') {
        const u = await client.query(
          `UPDATE svc_call_schedules
           SET actual_checkin_at = COALESCE($3::TIMESTAMPTZ, NOW()),
               checkin_lat = $4,
               checkin_lng = $5
           WHERE company_id = $1 AND schedule_id = $2 AND call_id = $6
           RETURNING *`,
          [
            ctx.companyId,
            scheduleId,
            payload.checkinAt ? String(payload.checkinAt) : null,
            payload.lat !== undefined ? Number(payload.lat) : null,
            payload.lng !== undefined ? Number(payload.lng) : null,
            callId,
          ]
        );
        return normalizeSvcRowDates(u.rows[0]);
      }

      // CHECKOUT
      const u = await client.query(
        `UPDATE svc_call_schedules
         SET actual_checkout_at = COALESCE($3::TIMESTAMPTZ, NOW()),
             work_minutes = COALESCE($4, work_minutes),
             signer_name = COALESCE($5, signer_name),
             customer_signature_key = COALESCE($6, customer_signature_key),
             technician_notes = COALESCE($7, technician_notes),
             is_closed = TRUE
         WHERE company_id = $1 AND schedule_id = $2 AND call_id = $8
         RETURNING *`,
        [
          ctx.companyId,
          scheduleId,
          payload.checkoutAt ? String(payload.checkoutAt) : null,
          payload.workMinutes !== undefined ? Number(payload.workMinutes) : null,
          payload.signerName ? String(payload.signerName) : null,
          payload.signatureKey ? String(payload.signatureKey) : null,
          payload.technicianNotes ? String(payload.technicianNotes) : null,
          callId,
        ]
      );
      return normalizeSvcRowDates(u.rows[0]);
    });
  }

  /**
   * Genera documentos de Gastos / Repuestos / Transferencia Van Stock desde Llamada (§3.4):
   * - targetObjType 67: Transferencia Stock (TO_TECHNICIAN / FROM_TECHNICIAN)
   * - targetObjType 15 / 13 / 17 / 60 / 16 / 21 / 19: Documentos con cobertura contractual
   */
  async generateCallExpenseDocument(
    ctx: Mod02Context,
    callId: number,
    input: {
      targetObjType: 67 | 15 | 17 | 13 | 60 | 16 | 21 | 19;
      postingDate: string;
      applyContractCoverage?: boolean;
      transferDirection?: SvcTransferDirection;
      warehouseFrom?: string | null;
      warehouseTo?: string | null;
      lines: Array<{
        itemCode: string;
        warehouseCode?: string | null;
        quantity: string | number;
        unitPriceLc?: string | number;
        expenseCategory: SvcExpenseCategory;
      }>;
    }
  ): Promise<{
    docObjType: number;
    docEntry: number;
    docNum: number;
    totalGrossLc: string;
    totalCoveredLc: string;
    totalNetBillableLc: string;
    journalTransId: number | null;
    expenses: Array<Record<string, unknown>>;
  }> {
    await this.ensureCompanyServiceBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      await syncMod09CatalogToOperationalInTx(client, ctx.companyId);
      const callRes = await client.query(
        `SELECT * FROM svc_calls WHERE company_id = $1 AND call_id = $2 FOR UPDATE`,
        [ctx.companyId, callId]
      );
      if (!callRes.rows.length) {
        throw new Mod13ApiError(404, 'SVC_CALL_NOT_FOUND', `Llamada #${callId} no encontrada.`);
      }
      const call = callRes.rows[0];
      const postDate = input.postingDate.slice(0, 10);

      let contractPolicy: ContractCoveragePolicy | null = null;
      if (call.contract_id) {
        const cr = await client.query(
          `SELECT * FROM svc_contracts WHERE company_id = $1 AND contract_id = $2`,
          [ctx.companyId, Number(call.contract_id)]
        );
        if (cr.rows.length) {
          const c = cr.rows[0];
          contractPolicy = {
            status: String(c.status) as SvcContractStatus,
            includeParts: Boolean(c.include_parts),
            includeLabor: Boolean(c.include_labor),
            includeTravel: Boolean(c.include_travel),
            partsDiscountPct: String(c.parts_discount_pct),
            laborDiscountPct: String(c.labor_discount_pct),
            travelDiscountPct: String(c.travel_discount_pct),
          };
        }
      }

      const resolvedItems: Array<{
        itemId: number;
        itemCode: string;
        unitPriceLc: string;
        avgCostLc: string;
        quantity: string;
        warehouseCode: string | null;
        expenseCategory: SvcExpenseCategory;
      }> = [];

      for (const l of input.lines) {
        const it = await this.resolveItemInTx(client, ctx.companyId, l.itemCode);
        const qty = ErpDecimal.from(l.quantity, 6);
        if (qty.lte(0)) throw new Mod13ApiError(422, 'SVC_INVALID_QTY', 'Cantidad debe ser > 0.');
        resolvedItems.push({
          itemId: it.item_id,
          itemCode: it.item_code,
          unitPriceLc: l.unitPriceLc !== undefined ? String(l.unitPriceLc) : it.unit_price_pyg,
          avgCostLc: it.avg_cost_pyg,
          quantity: qty.toFixed(6),
          warehouseCode: l.warehouseCode ?? null,
          expenseCategory: l.expenseCategory,
        });
      }

      const docNum = await nextAtomicDocNumInTx(client, {
        companyId: ctx.companyId,
        scopeKey: 'svc_call_expenses',
        fallbackTable: 'svc_call_expenses',
      });
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
        `svc_call_expenses_entry:${ctx.companyId}`,
      ]);
      const nextDocRes = await client.query(
        `SELECT COALESCE(MAX(doc_entry), 0)::BIGINT + 1 AS next_entry
         FROM svc_call_expenses WHERE company_id = $1`,
        [ctx.companyId]
      );
      const docEntry = Number(nextDocRes.rows[0].next_entry);

      // Movimientos de Inventario (Transferencia 67 o Consumo Delivery 15 / Goods Issue 60 / Return 16)
      const upsertWh = async (wc: string) => {
        await client.query(
          `INSERT INTO mrp_warehouses (company_id, warehouse_code, name, is_nettable)
           VALUES ($1, $2, $3, TRUE) ON CONFLICT (company_id, warehouse_code) DO NOTHING`,
          [ctx.companyId, wc, wc]
        );
        await ensureInvWarehouseInTx(client, ctx.companyId, wc, wc);
      };

      const mutateWhStock = async (itemId: number, itemCode: string, wc: string, delta: ErpDecimal) => {
        await upsertWh(wc);
        const exSt = await client.query(
          `SELECT in_stock_qty FROM mrp_item_warehouse_stock
           WHERE company_id = $1 AND item_id = $2 AND warehouse_code = $3 FOR UPDATE`,
          [ctx.companyId, itemId, wc]
        );
        const currentQty = exSt.rows.length ? ErpDecimal.from(String(exSt.rows[0].in_stock_qty), 6) : ErpDecimal.zero(6);
        const nextQty = currentQty.add(delta);
        if (nextQty.lt(0)) {
          throw new Mod13ApiError(
            422,
            'SVC_INSUFFICIENT_STOCK',
            `Stock insuficiente de '${itemCode}' en almacén '${wc}' (disponible: ${currentQty.toFixed(2)}).`
          );
        }
        await client.query(
          `INSERT INTO mrp_item_warehouse_stock (company_id, item_id, item_code, warehouse_code, in_stock_qty)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (company_id, item_id, warehouse_code) DO UPDATE SET in_stock_qty = $5`,
          [ctx.companyId, itemId, itemCode, wc, nextQty.toFixed(6)]
        );
      };

      let transferDir: SvcTransferDirection | null = input.transferDirection ?? null;
      if (input.targetObjType === 67) {
        const fromWh = input.warehouseFrom?.trim();
        const toWh = input.warehouseTo?.trim();
        if (!fromWh || !toWh || fromWh === toWh) {
          throw new Mod13ApiError(422, 'SVC_INVALID_TRANSFER_WH', 'Almacén origen y destino inválidos para transferencia Van Stock.');
        }
        if (!transferDir) {
          transferDir = toWh.includes('VAN') || toWh.includes('TEC') ? 'TO_TECHNICIAN' : 'FROM_TECHNICIAN';
        }
        for (let idx = 0; idx < resolvedItems.length; idx++) {
          const r = resolvedItems[idx];
          const q = ErpDecimal.from(r.quantity, 6);
          await mutateWhStock(r.itemId, r.itemCode, fromWh, q.negate());
          await mutateWhStock(r.itemId, r.itemCode, toWh, q);
          await mirrorWarehouseTransferToMod09InTx(client, {
            companyId: ctx.companyId,
            itemCode: r.itemCode,
            fromWarehouseCode: fromWh,
            toWarehouseCode: toWh,
            quantity: q.toFixed(6),
            unitCostLc: r.avgCostLc,
            postingDate: postDate,
            reasonCode: transferDir === 'TO_TECHNICIAN' ? 'SVC_VAN_OUT' : 'SVC_VAN_RET',
            objType: 67,
            docEntry,
            docNum,
            lineNum: idx + 1,
            remarks: `Transferencia Van Stock Ticket #${call.call_num} (${fromWh} → ${toWh})`,
            userId: ctx.userId,
          });
        }
      } else if (input.targetObjType === 15 || input.targetObjType === 60 || input.targetObjType === 13) {
        for (let idx = 0; idx < resolvedItems.length; idx++) {
          const r = resolvedItems[idx];
          if (r.warehouseCode && r.expenseCategory === 'PARTS') {
            await mutateWhStock(r.itemId, r.itemCode, r.warehouseCode, ErpDecimal.from(r.quantity, 6).negate());
            await mirrorStockDeltaToMod09InTx(client, {
              companyId: ctx.companyId,
              itemCode: r.itemCode,
              warehouseCode: r.warehouseCode,
              deltaQty: ErpDecimal.from(r.quantity, 6).negate().toFixed(6),
              unitCostLc: r.avgCostLc,
              postingDate: postDate,
              moveType: 'DELIVERY',
              reasonCode: 'SVC_PARTS',
              objType: input.targetObjType,
              docEntry,
              docNum,
              lineNum: idx + 1,
              remarks: `Consumo repuesto Ticket #${call.call_num}`,
              userId: ctx.userId,
            });
            if (!transferDir && r.warehouseCode.includes('VAN')) {
              transferDir = 'TO_CUSTOMER';
            }
          }
        }
      } else if (input.targetObjType === 16) {
        for (let idx = 0; idx < resolvedItems.length; idx++) {
          const r = resolvedItems[idx];
          if (r.warehouseCode && r.expenseCategory === 'PARTS') {
            await mutateWhStock(r.itemId, r.itemCode, r.warehouseCode, ErpDecimal.from(r.quantity, 6));
            await mirrorStockDeltaToMod09InTx(client, {
              companyId: ctx.companyId,
              itemCode: r.itemCode,
              warehouseCode: r.warehouseCode,
              deltaQty: ErpDecimal.from(r.quantity, 6).toFixed(6),
              unitCostLc: r.avgCostLc,
              postingDate: postDate,
              moveType: 'RECEIPT',
              reasonCode: 'SVC_PARTS_RETURN',
              objType: input.targetObjType,
              docEntry,
              docNum,
              lineNum: idx + 1,
              remarks: `Devolución repuesto Ticket #${call.call_num}`,
              userId: ctx.userId,
            });
          }
        }
      }

      const cov = computeContractExpenseCoverage(
        resolvedItems.map((r) => ({
          itemCode: r.itemCode,
          expenseCategory: r.expenseCategory,
          quantity: r.quantity,
          unitPriceLc: input.targetObjType === 67 ? '0' : r.unitPriceLc,
        })),
        contractPolicy,
        input.applyContractCoverage !== false
      );

      const maxLineRes = await client.query(
        `SELECT COALESCE(MAX(line_num), -1)::INT + 1 AS next_line FROM svc_call_expenses WHERE call_id = $1`,
        [callId]
      );
      let nextLineNum = Number(maxLineRes.rows[0].next_line);

      const insertedExpenses: Array<Record<string, unknown>> = [];
      for (let i = 0; i < cov.lines.length; i++) {
        const cl = cov.lines[i];
        const src = resolvedItems[i];
        const ins = await client.query(
          `INSERT INTO svc_call_expenses (
             call_id, line_num, company_id, doc_obj_type, doc_entry, doc_num, doc_posting_date,
             expense_category, is_covered_by_contract, discount_pct_applied,
             gross_amount_lc, covered_amount_lc, net_billable_lc,
             transfer_direction, warehouse_from, warehouse_to, item_code, quantity, doc_total_lc, linked_by
           ) VALUES (
             $1, $2, $3, $4, $5, $6, $7::DATE,
             $8, $9, $10,
             $11, $12, $13,
             $14, $15, $16, $17, $18, $19, $20
           ) RETURNING *`,
          [
            callId,
            nextLineNum++,
            ctx.companyId,
            input.targetObjType,
            docEntry,
            docNum,
            postDate,
            cl.expenseCategory,
            cl.isCoveredByContract,
            cl.discountPctApplied,
            cl.grossAmountLc,
            cl.coveredAmountLc,
            cl.netBillableLc,
            transferDir,
            input.warehouseFrom ?? src.warehouseCode ?? null,
            input.warehouseTo ?? null,
            cl.itemCode,
            cl.quantity,
            cl.netBillableLc,
            ctx.userId,
          ]
        );
        insertedExpenses.push(normalizeSvcRowDates(ins.rows[0]));
      }

      // Contabilización automática si hay período contable abierto y monto > 0 (y cuentas configuradas)
      let journalTransId: number | null = null;
      const netAmt = ErpDecimal.from(cov.totalNetBillableLc, 4);
      if (input.targetObjType !== 67 && netAmt.gt(0)) {
        const perChk = await client.query(
          `SELECT 1 FROM adm_posting_periods
           WHERE company_id = $1 AND $2::DATE BETWEEN posting_date_from AND posting_date_to AND period_status = 'UNLOCKED' LIMIT 1`,
          [ctx.companyId, postDate]
        );
        const coaChk = await client.query(
          `SELECT account_code FROM fin_chart_of_accounts
           WHERE company_id = $1 AND account_code IN ('1.1.02.001', '4.1.02.001', '4.1.01.001')`,
          [ctx.companyId]
        );
        const availAccts = new Set(coaChk.rows.map((a) => String(a.account_code)));
        const revAcct = availAccts.has('4.1.02.001') ? '4.1.02.001' : availAccts.has('4.1.01.001') ? '4.1.01.001' : null;
        if (perChk.rows.length > 0 && availAccts.has('1.1.02.001') && revAcct) {
          const settingsRes = await client.query(
            `SELECT local_currency, system_currency, decimals_amounts FROM adm_company_settings WHERE company_id = $1`,
            [ctx.companyId]
          );
          const localCurrency = String(settingsRes.rows[0]?.local_currency ?? 'PYG').trim();
          const sysCurrency = String(settingsRes.rows[0]?.system_currency ?? 'USD').trim();
          const dec = Number(settingsRes.rows[0]?.decimals_amounts ?? 0);
          let scRate = ErpDecimal.from('7550', 8);
          try {
            scRate = await lookupExchangeRateInTx(client, ctx.companyId, sysCurrency, postDate, localCurrency);
          } catch {
            scRate = ErpDecimal.from('7550', 8);
          }
          const scAmt = netAmt.div(scRate, 2, 'HALF_UP').toFixed(2);
          const amtStr = netAmt.toFixed(dec);
          const je = await this.finance.postJournalEntryInTx(
            client,
            ctx,
            {
              transType: input.targetObjType,
              postingDate: postDate,
              dueDate: postDate,
              taxDate: postDate,
              memo: `Servicio Técnico Llamada #${call.call_num} Doc ${docNum}`,
              ref1: `SVC-${call.call_num}`,
              lines: [
                {
                  accountCode: '1.1.02.001',
                  bpId: Number(call.bp_id),
                  debitLC: amtStr,
                  creditLC: '0',
                  debitSC: scAmt,
                  creditSC: '0',
                  lineMemo: `Cargo servicio facturable ${call.bp_code}`,
                },
                {
                  accountCode: revAcct,
                  debitLC: '0',
                  creditLC: amtStr,
                  debitSC: '0',
                  creditSC: scAmt,
                  lineMemo: 'Ingresos por servicio técnico / repuestos',
                },
              ],
            },
            { bypassBudgetCheck: true, sourceObjType: input.targetObjType, sourceDocEntry: docEntry }
          );
          journalTransId = je.transId;
        }
      }

      return {
        docObjType: input.targetObjType,
        docEntry,
        docNum,
        totalGrossLc: cov.totalGrossLc,
        totalCoveredLc: cov.totalCoveredLc,
        totalNetBillableLc: cov.totalNetBillableLc,
        journalTransId,
        expenses: insertedExpenses,
      };
    });
  }

  async linkExistingCallExpense(
    ctx: Mod02Context,
    callId: number,
    input: {
      docObjType: 23 | 17 | 15 | 16 | 13 | 14 | 22 | 20 | 21 | 18 | 19 | 67 | 59 | 60;
      docEntry: number;
      docNum: number;
      postingDate: string;
      expenseCategory?: SvcExpenseCategory;
      isCoveredByContract?: boolean;
      docTotalLc?: string | number;
      itemCode?: string | null;
      quantity?: string | number;
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyServiceBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const cChk = await client.query(
        `SELECT call_id FROM svc_calls WHERE company_id = $1 AND call_id = $2`,
        [ctx.companyId, callId]
      );
      if (!cChk.rows.length) {
        throw new Mod13ApiError(404, 'SVC_CALL_NOT_FOUND', `Llamada #${callId} no encontrada.`);
      }
      const nextLineRes = await client.query(
        `SELECT COALESCE(MAX(line_num), -1)::INT + 1 AS next_line FROM svc_call_expenses WHERE call_id = $1`,
        [callId]
      );
      const amt = ErpDecimal.from(input.docTotalLc ?? 0, 4).toFixed(4);
      const qty = ErpDecimal.from(input.quantity ?? 1, 6).toFixed(6);

      const ins = await client.query(
        `INSERT INTO svc_call_expenses (
           call_id, line_num, company_id, doc_obj_type, doc_entry, doc_num, doc_posting_date,
           expense_category, is_covered_by_contract, gross_amount_lc, net_billable_lc,
           item_code, quantity, doc_total_lc, linked_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7::DATE, $8, $9, $10, $10, $11, $12, $10, $13)
         RETURNING *`,
        [
          callId,
          Number(nextLineRes.rows[0].next_line),
          ctx.companyId,
          input.docObjType,
          input.docEntry,
          input.docNum,
          input.postingDate.slice(0, 10),
          input.expenseCategory ?? 'OTHER',
          Boolean(input.isCoveredByContract),
          amt,
          input.itemCode ?? null,
          qty,
          ctx.userId,
        ]
      );
      return normalizeSvcRowDates(ins.rows[0]);
    });
  }

  // --------------------------------------------------------------------------
  // 6. Monitor SLA, Escalaciones Automáticas e Informes de Servicio
  // --------------------------------------------------------------------------

  async getServiceMonitor(ctx: Mod02Context, referenceTimeIso?: string) {
    await this.ensureCompanyServiceBootstrapped(ctx);
    const refMs = referenceTimeIso ? Date.parse(referenceTimeIso) : Date.now();
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const openRes = await client.query(
        `SELECT c.*, st.status_code, st.name AS status_name, st.pauses_sla_clock,
                q.queue_code, q.description AS queue_name, q.manager_user_id
         FROM svc_calls c
         JOIN svc_call_statuses st ON st.status_id = c.status_id
         LEFT JOIN svc_queues q ON q.queue_id = c.queue_id
         WHERE c.company_id = $1 AND st.is_closed_status = FALSE
         ORDER BY c.resolution_due_at ASC NULLS LAST`,
        [ctx.companyId]
      );
      const outboxRes = await client.query(
        `SELECT * FROM svc_monitor_outbox WHERE company_id = $1 ORDER BY outbox_id DESC LIMIT 50`,
        [ctx.companyId]
      );
      const expiringRes = await client.query(
        `SELECT * FROM svc_contracts
         WHERE company_id = $1 AND status = 'APPROVED' AND is_renewal_enabled = TRUE
         ORDER BY end_date ASC LIMIT 30`,
        [ctx.companyId]
      );

      const calls = openRes.rows.map((c) => {
        const norm = normalizeSvcRowDates(c);
        const isPaused = Boolean(c.sla_paused_since);
        const respDueMs = c.response_due_at ? (c.response_due_at as Date).getTime() : null;
        const resDueMs = c.resolution_due_at ? (c.resolution_due_at as Date).getTime() : null;
        const openedMs = (c.opened_at as Date).getTime();

        const isResponseBreach = !isPaused && !c.responded_at && respDueMs !== null && refMs > respDueMs;
        const isResolutionBreach = !isPaused && resDueMs !== null && refMs > resDueMs;
        const isBreached = isResponseBreach || isResolutionBreach;

        let isPreBreach = false;
        if (!isPaused && !isBreached && resDueMs !== null && resDueMs > openedMs) {
          const pct = (refMs - openedMs) / (resDueMs - openedMs);
          if (pct >= 0.8) isPreBreach = true;
        }

        const slaHealth = isPaused ? 'PAUSED' : isBreached ? 'BREACH' : isPreBreach ? 'WARNING' : 'ON_TRACK';
        return { ...norm, slaHealth };
      });

      return {
        referenceTimeIso: new Date(refMs).toISOString(),
        openCalls: calls,
        alertsOutbox: outboxRes.rows,
        expiringContracts: expiringRes.rows.map(normalizeSvcRowDates),
      };
    });
  }

  async runSlaEscalationCheck(ctx: Mod02Context, referenceTimeIso?: string) {
    await this.ensureCompanyServiceBootstrapped(ctx);
    const refIso = referenceTimeIso ? new Date(referenceTimeIso).toISOString() : new Date().toISOString();
    const refMs = Date.parse(refIso);

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const openRes = await client.query(
        `SELECT c.*, q.manager_user_id, q.queue_code
         FROM svc_calls c
         JOIN svc_call_statuses st ON st.status_id = c.status_id
         LEFT JOIN svc_queues q ON q.queue_id = c.queue_id
         WHERE c.company_id = $1 AND st.is_closed_status = FALSE AND c.sla_paused_since IS NULL
         FOR UPDATE OF c`,
        [ctx.companyId]
      );

      const alertsCreated: Array<Record<string, unknown>> = [];
      for (const c of openRes.rows) {
        const respDueMs = c.response_due_at ? (c.response_due_at as Date).getTime() : null;
        const resDueMs = c.resolution_due_at ? (c.resolution_due_at as Date).getTime() : null;
        const breached =
          (!c.responded_at && respDueMs !== null && refMs > respDueMs) ||
          (resDueMs !== null && refMs > resDueMs);

        if (breached && !c.is_sla_breach_notified) {
          await client.query(
            `UPDATE svc_calls SET is_sla_breach_notified = TRUE WHERE company_id = $1 AND call_id = $2`,
            [ctx.companyId, Number(c.call_id)]
          );
          const targetUserId = Number(c.manager_user_id ?? c.assignee_user_id ?? c.created_by);
          const ins = await client.query(
            `INSERT INTO svc_monitor_outbox (
               company_id, alert_type, priority, target_user_id, call_id, queue_id, message, payload_json
             ) VALUES ($1, 'BREACH', 'HIGH', $2, $3, $4, $5, $6::jsonb) RETURNING *`,
            [
              ctx.companyId,
              targetUserId,
              Number(c.call_id),
              c.queue_id ? Number(c.queue_id) : null,
              `Escalación SLA vencido en Llamada #${c.call_num}: ${c.subject}`,
              JSON.stringify({
                callId: Number(c.call_id),
                callNum: Number(c.call_num),
                queueCode: c.queue_code ?? null,
                checkedAt: refIso,
              }),
            ]
          );
          alertsCreated.push(ins.rows[0]);
        }
      }

      return {
        checkedAt: refIso,
        escalatedCount: alertsCreated.length,
        alertsCreated,
      };
    });
  }

  async getServiceReport(ctx: Mod02Context, reportType: string) {
    await this.ensureCompanyServiceBootstrapped(ctx);
    const kind = reportType.trim().toLowerCase();

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      if (kind === 'by-queue') {
        const r = await client.query(
          `SELECT COALESCE(q.queue_code, 'SIN-COLA') AS queue_code,
                  COALESCE(q.description, 'Sin cola asignada') AS queue_name,
                  COUNT(*)::INT AS total_calls,
                  COUNT(*) FILTER (WHERE st.is_closed_status = FALSE)::INT AS open_calls,
                  COUNT(*) FILTER (WHERE st.is_closed_status = TRUE)::INT AS closed_calls,
                  COUNT(*) FILTER (WHERE c.is_sla_breach_notified = TRUE)::INT AS breached_calls
           FROM svc_calls c
           JOIN svc_call_statuses st ON st.status_id = c.status_id
           LEFT JOIN svc_queues q ON q.queue_id = c.queue_id
           WHERE c.company_id = $1
           GROUP BY COALESCE(q.queue_code, 'SIN-COLA'), COALESCE(q.description, 'Sin cola asignada')
           ORDER BY total_calls DESC`,
          [ctx.companyId]
        );
        return { reportType: kind, rows: r.rows };
      }

      if (kind === 'response-time' || kind === 'mttr') {
        const r = await client.query(
          `SELECT COALESCE(q.queue_code, 'SIN-COLA') AS queue_code,
                  COUNT(*)::INT AS calls_count,
                  COALESCE(AVG(EXTRACT(EPOCH FROM (c.responded_at - c.opened_at)) / 3600.0) FILTER (WHERE c.responded_at IS NOT NULL), 0)::NUMERIC(10,2) AS avg_response_hours,
                  COALESCE(AVG((EXTRACT(EPOCH FROM (c.closed_at - c.opened_at)) - c.total_paused_seconds) / 3600.0) FILTER (WHERE c.closed_at IS NOT NULL), 0)::NUMERIC(10,2) AS avg_mttr_hours
           FROM svc_calls c
           LEFT JOIN svc_queues q ON q.queue_id = c.queue_id
           WHERE c.company_id = $1
           GROUP BY COALESCE(q.queue_code, 'SIN-COLA')
           ORDER BY calls_count DESC`,
          [ctx.companyId]
        );
        return { reportType: kind, rows: r.rows };
      }

      if (kind === 'sla-compliance') {
        const r = await client.query(
          `SELECT COUNT(*)::INT AS total_calls,
                  COUNT(*) FILTER (WHERE response_sla_met = TRUE)::INT AS response_met_count,
                  COUNT(*) FILTER (WHERE response_sla_met IS NOT NULL)::INT AS response_measured_count,
                  COUNT(*) FILTER (WHERE resolution_sla_met = TRUE)::INT AS resolution_met_count,
                  COUNT(*) FILTER (WHERE resolution_sla_met IS NOT NULL)::INT AS resolution_measured_count
           FROM svc_calls WHERE company_id = $1`,
          [ctx.companyId]
        );
        const row = r.rows[0] ?? {};
        const respMeasured = Number(row.response_measured_count ?? 0);
        const resMeasured = Number(row.resolution_measured_count ?? 0);
        return {
          reportType: kind,
          rows: [
            {
              ...row,
              response_compliance_pct: respMeasured > 0 ? ((Number(row.response_met_count) / respMeasured) * 100).toFixed(2) : '100.00',
              resolution_compliance_pct: resMeasured > 0 ? ((Number(row.resolution_met_count) / resMeasured) * 100).toFixed(2) : '100.00',
            },
          ],
        };
      }

      if (kind === 'expiring-contracts') {
        const r = await client.query(
          `SELECT contract_id, contract_num, contract_type, contract_class, status,
                  bp_code, bp_name, start_date, end_date, annual_contract_val_lc, is_renewal_enabled
           FROM svc_contracts
           WHERE company_id = $1 AND status IN ('APPROVED', 'ON_HOLD')
           ORDER BY end_date ASC`,
          [ctx.companyId]
        );
        return { reportType: kind, rows: r.rows.map(normalizeSvcRowDates) };
      }

      if (kind === 'profitability') {
        const r = await client.query(
          `SELECT c.call_id, c.call_num, c.bp_code, c.bp_name, c.subject,
                  COALESCE(SUM(e.gross_amount_lc), 0)::NUMERIC(19,4) AS total_gross_lc,
                  COALESCE(SUM(e.covered_amount_lc), 0)::NUMERIC(19,4) AS contract_covered_lc,
                  COALESCE(SUM(e.net_billable_lc), 0)::NUMERIC(19,4) AS net_billed_lc
           FROM svc_calls c
           LEFT JOIN svc_call_expenses e ON e.call_id = c.call_id
           WHERE c.company_id = $1
           GROUP BY c.call_id, c.call_num, c.bp_code, c.bp_name, c.subject
           ORDER BY c.call_id DESC`,
          [ctx.companyId]
        );
        return { reportType: kind, rows: r.rows };
      }

      throw new Mod13ApiError(404, 'SVC_REPORT_NOT_FOUND', `Informe de servicio '${reportType}' no soportado.`);
    });
  }

  /**
   * Factura una llamada de servicio técnico postventa (SALES) generando una Factura de Ventas real
   * en Módulo 05 (timbrado FAC, RG 90 VENTAS, GL e IVA) tras evaluar la cobertura contractual.
   */
  async billServiceCallToSalesInvoice(
    ctx: Mod02Context,
    callId: number,
    input: {
      postingDate: string;
      dueDate?: string;
      currencyCode?: string;
      exchangeRate?: string;
      pySaleCondition?: 'CONTADO' | 'CREDITO';
      timbradoId?: number | null;
      applyContractCoverage?: boolean;
      remarks?: string;
      lines: Array<{
        itemCode?: string;
        description?: string;
        warehouseCode?: string | null;
        quantity: string | number;
        unitPriceLc?: string | number;
        taxCode?: string;
        expenseCategory: SvcExpenseCategory;
      }>;
    }
  ): Promise<{
    invoice: SalesDocHeaderSummaryDto;
    expenses: Array<Record<string, unknown>>;
    totalGrossLc: string;
    totalCoveredLc: string;
    totalNetBillableLc: string;
  }> {
    await this.ensureCompanyServiceBootstrapped(ctx);
    const postDate = input.postingDate.slice(0, 10);
    if (!Array.isArray(input.lines) || input.lines.length === 0) {
      throw new Mod13ApiError(
        422,
        'SVC_LINES_REQUIRED',
        'Debe incluir al menos una línea de servicio o repuesto para facturar la llamada.'
      );
    }

    const prep = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const callRes = await client.query(
        `SELECT * FROM svc_calls WHERE company_id = $1 AND call_id = $2`,
        [ctx.companyId, callId]
      );
      if (!callRes.rows.length) {
        throw new Mod13ApiError(404, 'SVC_CALL_NOT_FOUND', `Llamada #${callId} no encontrada.`);
      }
      const call = callRes.rows[0];
      if (String(call.call_category) !== 'SALES') {
        throw new Mod13ApiError(
          422,
          'SVC_BILL_REQUIRES_SALES_CALL',
          'Solo llamadas de servicio postventa a clientes (SALES) pueden emitirse como Factura de Ventas.'
        );
      }

      let contractRow: Record<string, unknown> | null = null;
      if (call.contract_id) {
        const cr = await client.query(
          `SELECT * FROM svc_contracts WHERE company_id = $1 AND contract_id = $2`,
          [ctx.companyId, Number(call.contract_id)]
        );
        contractRow = cr.rows[0] ?? null;
      } else {
        const resolvedContract = await this.resolveServiceContractInTx(client, ctx.companyId, {
          bpId: Number(call.bp_id),
          equipmentId: call.equipment_id ? Number(call.equipment_id) : null,
          itemId: call.item_id ? Number(call.item_id) : null,
          internalSerialNum: call.internal_serial_num ? String(call.internal_serial_num) : null,
          targetDate: postDate,
        });
        contractRow = resolvedContract.contract;
      }

      const contractPolicy: ContractCoveragePolicy | null = contractRow
        ? {
            status: String(contractRow.status) as SvcContractStatus,
            includeParts: Boolean(contractRow.include_parts),
            includeLabor: Boolean(contractRow.include_labor),
            includeTravel: Boolean(contractRow.include_travel),
            partsDiscountPct: String(contractRow.parts_discount_pct),
            laborDiscountPct: String(contractRow.labor_discount_pct),
            travelDiscountPct: String(contractRow.travel_discount_pct),
          }
        : null;

      const resolvedItems: Array<{
        hasCatalogItem: boolean;
        itemCode: string;
        description: string;
        unitPriceLc: string;
        quantity: string;
        warehouseCode: string | null;
        taxCode: string;
        expenseCategory: SvcExpenseCategory;
      }> = [];

      for (const l of input.lines) {
        const qty = ErpDecimal.from(l.quantity, 6);
        if (qty.lte(0)) {
          throw new Mod13ApiError(422, 'SVC_INVALID_QTY', 'Cantidad debe ser > 0.');
        }
        const trimmedCode = l.itemCode?.trim() || '';
        let catalogItem: Awaited<ReturnType<Mod13ServicePgService['resolveItemInTx']>> | null = null;
        if (trimmedCode) {
          const invChk = await client.query<{ has_inv: boolean; has_prc: boolean }>(
            `SELECT
               to_regclass('public.inv_items') IS NOT NULL AS has_inv,
               to_regclass('public.prc_item_prices') IS NOT NULL AS has_prc`
          );
          if (invChk.rows[0]?.has_inv) {
            const invRes = await client.query(
              `SELECT i.item_id, i.item_code, i.item_name AS name, COALESCE(i.tracking_method, 'NONE') AS tracking_method,
                      ${invChk.rows[0].has_prc ? `COALESCE((SELECT p.price_amount FROM prc_item_prices p WHERE p.company_id = i.company_id AND p.item_id = i.item_id ORDER BY p.price_list_id ASC LIMIT 1), 0)` : '0'} AS unit_price_pyg
               FROM inv_items i
               WHERE i.company_id = $1 AND i.item_code = $2 LIMIT 1`,
              [ctx.companyId, trimmedCode]
            );
            if (invRes.rows.length) {
              const ir = invRes.rows[0];
              catalogItem = {
                item_id: Number(ir.item_id),
                item_code: String(ir.item_code),
                name: String(ir.name),
                tracking_method: String(ir.tracking_method || 'NONE'),
                item_group_id: 1,
                item_group_code: 'GRP-GENERAL',
                warranty_template_code: null,
                unit_price_pyg: String(ir.unit_price_pyg ?? 0),
                avg_cost_pyg: '0',
              };
            }
          }
          if (!catalogItem) {
            const itemChk = await client.query(
              `SELECT item_id, item_code, name, tracking_method, item_group_id, item_group_code, warranty_template_code, unit_price_pyg, avg_cost_pyg
               FROM demo_items WHERE company_id = $1 AND item_code = $2`,
              [ctx.companyId, trimmedCode]
            );
            if (itemChk.rows.length) {
              const row = itemChk.rows[0];
              catalogItem = {
                item_id: Number(row.item_id),
                item_code: String(row.item_code),
                name: String(row.name),
                tracking_method: String(row.tracking_method || 'NONE'),
                item_group_id: Number(row.item_group_id ?? 1),
                item_group_code: String(row.item_group_code || 'GRP-GENERAL'),
                warranty_template_code: row.warranty_template_code ? String(row.warranty_template_code) : null,
                unit_price_pyg: String(row.unit_price_pyg ?? 0),
                avg_cost_pyg: String(row.avg_cost_pyg ?? 0),
              };
            }
          }
          if (!catalogItem && l.expenseCategory === 'PARTS' && l.unitPriceLc === undefined) {
            throw new Mod13ApiError(404, 'SVC_ITEM_NOT_FOUND', `Artículo '${trimmedCode}' no encontrado.`);
          }
        }

        const unitPriceLc =
          l.unitPriceLc !== undefined
            ? String(l.unitPriceLc)
            : catalogItem
              ? catalogItem.unit_price_pyg
              : '0';
        const fallbackCode =
          catalogItem?.item_code ||
          trimmedCode ||
          (l.expenseCategory === 'LABOR'
            ? 'SVC-LABOR'
            : l.expenseCategory === 'TRAVEL'
              ? 'SVC-TRAVEL'
              : 'SVC-CHARGE');
        const description =
          l.description?.trim() || catalogItem?.name || `${l.expenseCategory}: ${fallbackCode}`;

        resolvedItems.push({
          hasCatalogItem: Boolean(catalogItem),
          itemCode: fallbackCode,
          description,
          unitPriceLc,
          quantity: qty.toFixed(6),
          warehouseCode: l.warehouseCode ?? null,
          taxCode: l.taxCode ?? 'IVA10',
          expenseCategory: l.expenseCategory,
        });
      }

      const cov = computeContractExpenseCoverage(
        resolvedItems.map((r) => ({
          itemCode: r.itemCode,
          expenseCategory: r.expenseCategory,
          quantity: r.quantity,
          unitPriceLc: r.unitPriceLc,
        })),
        contractPolicy,
        input.applyContractCoverage !== false
      );

      if (ErpDecimal.from(cov.totalNetBillableLc, 4).lte(0)) {
        throw new Mod13ApiError(
          422,
          'SVC_FULLY_COVERED_NO_INVOICE',
          'La cobertura contractual vigente cubre el 100% de las líneas; no existe monto neto facturable.'
        );
      }

      return {
        bpId: Number(call.bp_id),
        callNum: Number(call.call_num),
        subject: String(call.subject),
        resolvedItems,
        cov,
      };
    });

    const billableIndices = prep.cov.lines
      .map((cl, idx) => ({ cl, src: prep.resolvedItems[idx] }))
      .filter((pair) => ErpDecimal.from(pair.cl.netBillableLc, 4).gt(0));

    const allCatalogItems = billableIndices.every((p) => p.src.hasCatalogItem);
    const fallbackWarehouseCode = allCatalogItems
      ? await withMod02CompanyTx(this.pool, ctx, (client) =>
          resolveDefaultWarehouseCodeInTx(client, ctx.companyId, null)
        )
      : '';

    const invoiceLines: SalesLineInput[] = billableIndices.map(({ cl, src }) =>
      allCatalogItems
        ? {
            itemCode: src.itemCode,
            description: src.description,
            warehouseCode: src.warehouseCode ?? fallbackWarehouseCode,
            quantity: src.quantity,
            unitPrice: src.unitPriceLc,
            discountPct: cl.discountPctApplied,
            taxCode: src.taxCode,
          }
        : {
            description: src.description,
            quantity: src.quantity,
            unitPrice: src.unitPriceLc,
            discountPct: cl.discountPctApplied,
            taxCode: src.taxCode,
          }
    );

    const salesSvc = new Mod05SalesPgService(this.pool);
    const invoice = await salesSvc.createInvoice(ctx, {
      bpId: prep.bpId,
      docType: allCatalogItems ? 'ITEM' : 'SERVICE',
      postingDate: postDate,
      dueDate: input.dueDate ?? postDate,
      currencyCode: input.currencyCode,
      exchangeRate: input.exchangeRate,
      pySaleCondition: input.pySaleCondition,
      timbradoId: input.timbradoId,
      remarks:
        input.remarks ??
        `Facturación Postventa Llamada #${prep.callNum} — ${prep.subject}`,
      lines: invoiceLines,
    });

    const insertedExpenses = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const maxLineRes = await client.query(
        `SELECT COALESCE(MAX(line_num), -1)::INT + 1 AS next_line
         FROM svc_call_expenses
         WHERE call_id = $1`,
        [callId]
      );
      let nextLineNum = Number(maxLineRes.rows[0].next_line);
      const rows: Array<Record<string, unknown>> = [];

      for (let i = 0; i < prep.cov.lines.length; i += 1) {
        const cl = prep.cov.lines[i];
        const src = prep.resolvedItems[i];
        const ins = await client.query(
          `INSERT INTO svc_call_expenses (
             call_id, line_num, company_id, doc_obj_type, doc_entry, doc_num, doc_posting_date,
             expense_category, is_covered_by_contract, discount_pct_applied,
             gross_amount_lc, covered_amount_lc, net_billable_lc,
             transfer_direction, warehouse_from, warehouse_to, item_code, quantity, doc_total_lc, linked_by
           ) VALUES (
             $1, $2, $3, 13, $4, $5, $6::DATE,
             $7, $8, $9,
             $10, $11, $12,
             $13, $14, NULL, $15, $16, $17, $18
           ) RETURNING *`,
          [
            callId,
            nextLineNum++,
            ctx.companyId,
            invoice.docEntry,
            invoice.docNum,
            postDate,
            cl.expenseCategory,
            cl.isCoveredByContract,
            cl.discountPctApplied,
            cl.grossAmountLc,
            cl.coveredAmountLc,
            cl.netBillableLc,
            src.warehouseCode?.includes('VAN') ? 'TO_CUSTOMER' : null,
            src.warehouseCode ?? null,
            src.itemCode,
            cl.quantity,
            cl.netBillableLc,
            ctx.userId,
          ]
        );
        rows.push(normalizeSvcRowDates(ins.rows[0]));
      }
      return rows;
    });

    return {
      invoice,
      expenses: insertedExpenses,
      totalGrossLc: prep.cov.totalGrossLc,
      totalCoveredLc: prep.cov.totalCoveredLc,
      totalNetBillableLc: prep.cov.totalNetBillableLc,
    };
  }
}
