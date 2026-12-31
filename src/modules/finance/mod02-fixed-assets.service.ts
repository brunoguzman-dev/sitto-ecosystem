import type { Pool, PoolClient } from 'pg';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import {
  PY_FIXED_ASSET_DEPRECIATION_TABLE,
  validatePyFiscalSalvagePct,
} from '@/lib/paraguay-catalog-2026';
import {
  type Mod02Context,
  getCompanyFinanceSettingsInTx,
  getMod02Pool,
  isoDate,
  withMod02CompanyTx,
} from './mod02-db';
import { nextAtomicDocNumInTx } from '@/modules/shared/erp-doc-sequence';
import {
  type AcquisitionConvention,
  type DepMethod,
  Mod02ApiError,
  simulateFixedAssetSchedule,
} from './mod02-shared';
import { Mod02FinancePgService } from './mod02-postgres.service';

export class Mod02FixedAssetsPgService {
  private readonly pool: Pool;
  private readonly finance: Mod02FinancePgService;

  constructor(finance?: Mod02FinancePgService, pool?: Pool) {
    this.pool = pool ?? finance?.getPool() ?? getMod02Pool();
    this.finance = finance ?? new Mod02FinancePgService(this.pool);
  }

  // --------------------------------------------------------------------------
  // 1. Setup: Áreas, Tipos de Amortización, Determinación Cuentas, Clases
  // --------------------------------------------------------------------------

  async upsertDepreciationArea(
    ctx: Mod02Context,
    input: {
      code: string;
      name: string;
      areaType?: 'POSTING_TO_GL' | 'DERIVED_AREA' | 'ADDITIONAL_AREA';
      postingMethod?: 'DIRECT' | 'INDIRECT';
      retirementPostingMode?: 'GROSS' | 'NET';
      isMainArea?: boolean;
    }
  ): Promise<{ areaId: number; code: string }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO fa_depreciation_areas (
           company_id, code, name, area_type, posting_method, retirement_posting_mode, is_main_area
         ) VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (company_id, code) DO UPDATE SET
           name = EXCLUDED.name,
           posting_method = EXCLUDED.posting_method,
           retirement_posting_mode = EXCLUDED.retirement_posting_mode,
           is_main_area = EXCLUDED.is_main_area
         RETURNING area_id, code`,
        [
          ctx.companyId,
          input.code.trim(),
          input.name.trim(),
          input.areaType ?? 'POSTING_TO_GL',
          input.postingMethod ?? 'INDIRECT',
          input.retirementPostingMode ?? 'NET',
          input.isMainArea ?? true,
        ]
      );
      return { areaId: Number(res.rows[0].area_id), code: String(res.rows[0].code) };
    });
  }

  async upsertDepreciationType(
    ctx: Mod02Context,
    input: {
      code: string;
      name: string;
      method: DepMethod;
      calcBase?: 'YEARLY' | 'MONTHLY' | 'DAILY';
      acquisitionConvention?: AcquisitionConvention;
      decliningFactor?: string;
      decliningPct?: string | null;
      switchToStraightLine?: boolean;
    }
  ): Promise<{ depTypeId: number; code: string }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO fa_depreciation_types (
           company_id, code, name, method, calc_base, acquisition_convention,
           declining_factor, declining_pct, switch_to_straight_line
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (company_id, code) DO UPDATE SET
           name = EXCLUDED.name,
           method = EXCLUDED.method,
           declining_factor = EXCLUDED.declining_factor,
           declining_pct = EXCLUDED.declining_pct,
           switch_to_straight_line = EXCLUDED.switch_to_straight_line
         RETURNING dep_type_id, code`,
        [
          ctx.companyId,
          input.code.trim(),
          input.name.trim(),
          input.method,
          input.calcBase ?? 'YEARLY',
          input.acquisitionConvention ?? 'PRORATA_TEMPORIS',
          input.decliningFactor ?? '2.0',
          input.decliningPct ?? null,
          input.switchToStraightLine ?? true,
        ]
      );
      return { depTypeId: Number(res.rows[0].dep_type_id), code: String(res.rows[0].code) };
    });
  }

  async upsertAccountDetermination(
    ctx: Mod02Context,
    input: {
      code: string;
      name: string;
      assetBalanceAcctCode: string;
      acquisitionClearingAcctCode: string;
      accumDepAcctCode: string;
      depExpenseAcctCode: string;
      revaluationReserveAcctCode?: string;
      retirementRevenueAcctCode?: string;
      retirementNbvAcctCode?: string;
      retirementGainAcctCode?: string;
      retirementLossAcctCode?: string;
    }
  ): Promise<{ acctDetId: number; code: string }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const resolveId = async (code?: string | null): Promise<number | null> => {
        if (!code) return null;
        const r = await client.query(
          `SELECT account_id FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = $2`,
          [ctx.companyId, code.trim()]
        );
        if (!r.rows.length) {
          throw new Mod02ApiError(404, 'FIN_NOT_FOUND', `Cuenta AF '${code}' no encontrada.`);
        }
        return Number(r.rows[0].account_id);
      };

      const res = await client.query(
        `INSERT INTO fa_account_determinations (
           company_id, code, name, asset_balance_acct_id, acquisition_clearing_id,
           accum_dep_acct_id, dep_expense_acct_id, revaluation_reserve_id,
           retirement_revenue_id, retirement_nbv_acct_id, retirement_gain_acct_id, retirement_loss_acct_id
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         ON CONFLICT (company_id, code) DO UPDATE SET name = EXCLUDED.name
         RETURNING acct_det_id, code`,
        [
          ctx.companyId,
          input.code.trim(),
          input.name.trim(),
          await resolveId(input.assetBalanceAcctCode),
          await resolveId(input.acquisitionClearingAcctCode),
          await resolveId(input.accumDepAcctCode),
          await resolveId(input.depExpenseAcctCode),
          await resolveId(input.revaluationReserveAcctCode),
          await resolveId(input.retirementRevenueAcctCode),
          await resolveId(input.retirementNbvAcctCode),
          await resolveId(input.retirementGainAcctCode),
          await resolveId(input.retirementLossAcctCode),
        ]
      );
      return { acctDetId: Number(res.rows[0].acct_det_id), code: String(res.rows[0].code) };
    });
  }

  async createAssetClass(
    ctx: Mod02Context,
    input: {
      code: string;
      name: string;
      assetType?: 'GENERAL' | 'LOW_VALUE_ASSET';
      areas: Array<{
        areaCode: string;
        acctDetCode: string;
        depTypeCode: string;
        usefulLifeMonths: number;
        salvageValuePct?: string;
      }>;
    }
  ): Promise<{ assetClassId: number; code: string }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const clsRes = await client.query(
        `INSERT INTO fa_asset_classes (company_id, code, name, asset_type)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (company_id, code) DO UPDATE SET name = EXCLUDED.name
         RETURNING asset_class_id, code`,
        [ctx.companyId, input.code.trim(), input.name.trim(), input.assetType ?? 'GENERAL']
      );
      const assetClassId = Number(clsRes.rows[0].asset_class_id);

      for (const a of input.areas) {
        const ar = await client.query(`SELECT area_id FROM fa_depreciation_areas WHERE company_id = $1 AND code = $2`, [ctx.companyId, a.areaCode]);
        const ad = await client.query(`SELECT acct_det_id FROM fa_account_determinations WHERE company_id = $1 AND code = $2`, [ctx.companyId, a.acctDetCode]);
        const dt = await client.query(`SELECT dep_type_id, method FROM fa_depreciation_types WHERE company_id = $1 AND code = $2`, [ctx.companyId, a.depTypeCode]);
        if (!ar.rows.length || !ad.rows.length || !dt.rows.length) {
          throw new Mod02ApiError(404, 'FIN_NOT_FOUND', 'Área, determinación o tipo de depreciación no existe.');
        }
        const salvagePctNum = Number(a.salvageValuePct ?? '0');
        const isDepreciable = String(dt.rows[0].method) !== 'NO_DEPRECIATION';
        const salvageCheck = validatePyFiscalSalvagePct(salvagePctNum, isDepreciable);
        if (!salvageCheck.valid) {
          throw new Mod02ApiError(422, 'FA_SALVAGE_EXCEEDS_PY_LIMIT', salvageCheck.error!);
        }
        const effectiveLifeMonths =
          !isDepreciable && a.usefulLifeMonths <= 0 ? 12 : a.usefulLifeMonths;
        await client.query(
          `INSERT INTO fa_asset_class_areas (
             asset_class_id, area_id, company_id, acct_det_id, dep_type_id, useful_life_months, salvage_value_pct
           ) VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (asset_class_id, area_id) DO UPDATE SET
             acct_det_id = EXCLUDED.acct_det_id,
             dep_type_id = EXCLUDED.dep_type_id,
             useful_life_months = EXCLUDED.useful_life_months,
             salvage_value_pct = EXCLUDED.salvage_value_pct`,
          [
            assetClassId,
            Number(ar.rows[0].area_id),
            ctx.companyId,
            Number(ad.rows[0].acct_det_id),
            Number(dt.rows[0].dep_type_id),
            effectiveLifeMonths,
            a.salvageValuePct ?? '0',
          ]
        );
      }
      return { assetClassId, code: String(clsRes.rows[0].code) };
    });
  }

  // --------------------------------------------------------------------------
  // 2. Maestro de Activos Fijos + Activos Virtuales (§2.6, Edge Case 4)
  // --------------------------------------------------------------------------

  async createFixedAsset(
    ctx: Mod02Context,
    input: {
      assetCode: string;
      description: string;
      assetClassCode: string;
      serialNumber?: string;
      locationCode?: string;
      isVirtualAsset?: boolean;
      dim1Code?: string | null;
      dim2Code?: string | null;
      usefulLifeMonthsOverride?: number;
    }
  ): Promise<{ assetId: number; assetCode: string }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const clsRes = await client.query(
        `SELECT asset_class_id FROM fa_asset_classes WHERE company_id = $1 AND code = $2`,
        [ctx.companyId, input.assetClassCode]
      );
      if (!clsRes.rows.length) {
        throw new Mod02ApiError(404, 'FIN_NOT_FOUND', `Clase de activo '${input.assetClassCode}' no encontrada.`);
      }
      const assetClassId = Number(clsRes.rows[0].asset_class_id);

      const ins = await client.query(
        `INSERT INTO fa_assets (
           company_id, asset_code, description, asset_class_id,
           serial_number, location_code, is_virtual_asset, dim1_code, dim2_code, created_by, updated_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10)
         RETURNING asset_id, asset_code`,
        [
          ctx.companyId,
          input.assetCode.trim(),
          input.description.trim(),
          assetClassId,
          input.serialNumber ?? null,
          input.locationCode ?? null,
          input.isVirtualAsset ?? false,
          input.dim1Code ?? null,
          input.dim2Code ?? null,
          ctx.userId,
        ]
      );
      return { assetId: Number(ins.rows[0].asset_id), assetCode: String(ins.rows[0].asset_code) };
    });
  }

  // --------------------------------------------------------------------------
  // 3. Capitalización, Baja, Transferencia, Revalorización, Amortización Manual
  // --------------------------------------------------------------------------

  async capitalizeFixedAsset(
    ctx: Mod02Context,
    input: {
      assetCode: string;
      postingDate: string;
      assetValueDate?: string;
      apcAmountLc: string;
      quantity?: number;
      salvageValueLc?: string;
      usefulLifeMonthsOverride?: number;
      remarks?: string;
    }
  ): Promise<{
    faDocEntry: number;
    createdAssetCodes: string[];
    journalEntryId: number | null;
  }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      return this.capitalizeFixedAssetInTx(client, ctx, input);
    });
  }

  async capitalizeFixedAssetInTx(
    client: PoolClient,
    ctx: Mod02Context,
    input: {
      assetCode: string;
      postingDate: string;
      assetValueDate?: string;
      apcAmountLc: string;
      quantity?: number;
      salvageValueLc?: string;
      usefulLifeMonthsOverride?: number;
      remarks?: string;
      sourceObjType?: number;
      sourceDocEntry?: number | null;
    }
  ): Promise<{
    faDocEntry: number;
    createdAssetCodes: string[];
    journalEntryId: number | null;
  }> {
    const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
    const assetRes = await client.query(
      `SELECT * FROM fa_assets WHERE company_id = $1 AND asset_code = $2 FOR UPDATE`,
      [ctx.companyId, input.assetCode.trim()]
    );
    if (!assetRes.rows.length) {
      throw new Mod02ApiError(404, 'FIN_NOT_FOUND', `Activo fijo '${input.assetCode}' no encontrado.`);
    }
    const rootAsset = assetRes.rows[0];
    const valDate = input.assetValueDate ?? input.postingDate;
    const fiscalYear = Number(valDate.slice(0, 4));

    const classAreas = await client.query(
      `SELECT aca.*, da.code AS area_code, da.area_type,
              det.asset_balance_acct_id, det.acquisition_clearing_id
       FROM fa_asset_class_areas aca
       JOIN fa_depreciation_areas da ON da.area_id = aca.area_id
       JOIN fa_account_determinations det ON det.acct_det_id = aca.acct_det_id
       WHERE aca.company_id = $1 AND aca.asset_class_id = $2 AND aca.is_active = TRUE`,
      [ctx.companyId, Number(rootAsset.asset_class_id)]
    );
    if (!classAreas.rows.length) {
      throw new Mod02ApiError(400, 'FIN_VALIDATION_ERROR', 'La clase de activo no tiene áreas activas configuradas.');
    }

    // Soporte Activo Virtual: N unidades crean N activos individuales
    const qtyCount =
      Boolean(rootAsset.is_virtual_asset) && (input.quantity ?? 1) > 1
        ? Math.trunc(input.quantity ?? 1)
        : 1;

    const totalApc = ErpDecimal.from(input.apcAmountLc, settings.decimalsAmounts);
    const createdAssetIds: number[] = [];
    const createdAssetCodes: string[] = [];
    const perUnitApc: ErpDecimal[] = [];

    if (qtyCount === 1) {
      createdAssetIds.push(Number(rootAsset.asset_id));
      createdAssetCodes.push(String(rootAsset.asset_code));
      perUnitApc.push(totalApc);
    } else {
      const existingChildrenRes = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM fa_assets WHERE company_id = $1 AND asset_code LIKE $2`,
        [ctx.companyId, `${rootAsset.asset_code}-%`]
      );
      const startOffset = Number(existingChildrenRes.rows[0]?.cnt ?? 0);
      let allocated = ErpDecimal.zero(settings.decimalsAmounts);
      for (let i = 1; i <= qtyCount; i++) {
        const share =
          i === qtyCount
            ? totalApc.sub(allocated).round(settings.decimalsAmounts, 'HALF_UP')
            : totalApc.div(qtyCount, settings.decimalsAmounts, 'HALF_UP');
        allocated = allocated.add(share);
        const childSeq = startOffset + i;
        const childCode = `${rootAsset.asset_code}-${String(childSeq).padStart(4, '0')}`;
        const child = await client.query(
          `INSERT INTO fa_assets (
             company_id, asset_code, description, asset_class_id, status,
             capitalization_date, current_quantity, is_virtual_asset, created_by, updated_by
           ) VALUES ($1, $2, $3, $4, 'ACTIVE', $5::DATE, 1, FALSE, $6, $6)
           RETURNING asset_id, asset_code`,
          [
            ctx.companyId,
            childCode,
            `${rootAsset.description} #${childSeq}`,
            Number(rootAsset.asset_class_id),
            valDate,
            ctx.userId,
          ]
        );
        createdAssetIds.push(Number(child.rows[0].asset_id));
        createdAssetCodes.push(String(child.rows[0].asset_code));
        perUnitApc.push(share);
      }
    }

    const jeLinesMap = new Map<string, ErpDecimal>();
    const addJeDelta = (acctCode: string, signedDelta: ErpDecimal) => {
      const cur = jeLinesMap.get(acctCode) ?? ErpDecimal.zero(4);
      jeLinesMap.set(acctCode, cur.add(signedDelta));
    };

    const docNum = await this.nextFaDocNumInTx(client, ctx.companyId);
    const txRes = await client.query(
      `INSERT INTO fa_transactions (
         company_id, doc_num, trans_type, posting_date, doc_date, asset_value_date,
         source_obj_type, source_doc_entry, remarks, created_by
       ) VALUES ($1, $2, 'CAPITALIZATION', $3::DATE, $3::DATE, $4::DATE, $5, $6, $7, $8)
       RETURNING fa_doc_entry`,
      [
        ctx.companyId,
        docNum,
        input.postingDate,
        valDate,
        input.sourceObjType ?? null,
        input.sourceDocEntry ?? null,
        input.remarks ?? 'Capitalización AF',
        ctx.userId,
      ]
    );
    const faDocEntry = Number(txRes.rows[0].fa_doc_entry);
    let lineSeq = 1;

    for (let idx = 0; idx < createdAssetIds.length; idx++) {
      const aid = createdAssetIds[idx];
      const apcVal = perUnitApc[idx];
      await client.query(
        `UPDATE fa_assets
         SET status = 'ACTIVE',
             capitalization_date = COALESCE(capitalization_date, $3::DATE),
             current_quantity = current_quantity + $4,
             updated_at = NOW()
         WHERE company_id = $1 AND asset_id = $2`,
        [ctx.companyId, aid, valDate, qtyCount === 1 ? (input.quantity ?? 1) : 1]
      );

      for (const area of classAreas.rows) {
        const areaId = Number(area.area_id);
        const lifeMonths = input.usefulLifeMonthsOverride ?? Number(area.useful_life_months);
        const salvagePct = ErpDecimal.from(String(area.salvage_value_pct), 6);
        const salvageVal = input.salvageValueLc
          ? ErpDecimal.from(input.salvageValueLc, settings.decimalsAmounts)
          : apcVal.mul(salvagePct, 8, 'HALF_UP').div(100, settings.decimalsAmounts, 'HALF_UP');

        await client.query(
          `INSERT INTO fa_asset_fiscal_values (
             company_id, asset_id, area_id, fiscal_year, dep_type_id,
             dep_start_date, useful_life_months, remaining_life_months,
             salvage_value_lc, acquisition_fy_lc, net_book_value_lc
           ) VALUES ($1, $2, $3, $4, $5, $6::DATE, $7::INTEGER, $7::NUMERIC, $8::NUMERIC, $9::NUMERIC, $9::NUMERIC)
           ON CONFLICT (company_id, asset_id, area_id, fiscal_year) DO UPDATE SET
             acquisition_fy_lc = fa_asset_fiscal_values.acquisition_fy_lc + EXCLUDED.acquisition_fy_lc,
             net_book_value_lc = fa_asset_fiscal_values.net_book_value_lc + EXCLUDED.acquisition_fy_lc`,
          [
            ctx.companyId,
            aid,
            areaId,
            fiscalYear,
            Number(area.dep_type_id),
            valDate,
            lifeMonths,
            salvageVal.toFixed(4),
            apcVal.toFixed(4),
          ]
        );

        await client.query(
          `INSERT INTO fa_transaction_lines (
             fa_doc_entry, line_num, company_id, asset_id, area_id, apc_amount_lc, quantity
           ) VALUES ($1, $2, $3, $4, $5, $6, 1)`,
          [faDocEntry, lineSeq++, ctx.companyId, aid, areaId, apcVal.toFixed(4)]
        );

        if (String(area.area_type) === 'POSTING_TO_GL') {
          const assetAcct = await this.getAcctCodeByIdInTx(client, ctx.companyId, Number(area.asset_balance_acct_id));
          const clearAcct = await this.getAcctCodeByIdInTx(client, ctx.companyId, Number(area.acquisition_clearing_id));
          addJeDelta(assetAcct, apcVal);
          addJeDelta(clearAcct, apcVal.negate());
        }
      }
    }

    let journalEntryId: number | null = null;
    if (jeLinesMap.size > 0) {
      const lines = Array.from(jeLinesMap.entries()).map(([code, delta]) => ({
        accountCode: code,
        debitLC: delta.gt(0) ? delta.toFixed(4) : '0',
        creditLC: delta.lt(0) ? delta.abs().toFixed(4) : '0',
        lineMemo: `Capitalización AF ${input.assetCode}`,
      }));
      const je = await this.finance.postJournalEntryInTx(
        client,
        ctx,
        {
          transType: -4,
          postingDate: input.postingDate,
          memo: input.remarks ?? `Capitalización AF ${input.assetCode}`,
          lines,
        },
        { bypassBudgetCheck: true, sourceObjType: 1470000049, sourceDocEntry: faDocEntry }
      );
      journalEntryId = je.transId;
      await client.query(
        `UPDATE fa_transactions SET journal_entry_id = $3 WHERE company_id = $1 AND fa_doc_entry = $2`,
        [ctx.companyId, faDocEntry, journalEntryId]
      );
    }

    return { faDocEntry, createdAssetCodes, journalEntryId };
  }

  /**
   * Ejecuta o previsualiza la Corrida de Amortización (Depreciation Run) NIC 16 para un área/período.
   */
  async executeDepreciationRun(
    ctx: Mod02Context,
    input: {
      areaCode: string;
      fiscalYear: number;
      periodToDate: string;
      previewOnly?: boolean;
      unitsProducedByAsset?: Record<string, string>;
      remarks?: string;
    }
  ): Promise<{
    runId: number | null;
    journalEntryId: number | null;
    totalDepreciatedLc: string;
    details: Array<{ assetCode: string; depAmountLc: string; newNbvLc: string }>;
  }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const areaRes = await client.query(
        `SELECT * FROM fa_depreciation_areas WHERE company_id = $1 AND code = $2`,
        [ctx.companyId, input.areaCode]
      );
      if (!areaRes.rows.length) {
        throw new Mod02ApiError(404, 'FIN_NOT_FOUND', `Área AF '${input.areaCode}' no encontrada.`);
      }
      const area = areaRes.rows[0];
      const areaId = Number(area.area_id);

      const fvRes = await client.query(
        `SELECT fv.*, a.asset_code, a.asset_class_id, a.dim1_code, dt.method, dt.calc_base,
                dt.acquisition_convention, dt.declining_factor, dt.declining_pct, dt.switch_to_straight_line,
                det.asset_balance_acct_id, det.accum_dep_acct_id, det.dep_expense_acct_id
         FROM fa_asset_fiscal_values fv
         JOIN fa_assets a ON a.asset_id = fv.asset_id AND a.company_id = fv.company_id
         JOIN fa_depreciation_types dt ON dt.dep_type_id = fv.dep_type_id
         JOIN fa_asset_class_areas aca ON aca.asset_class_id = a.asset_class_id AND aca.area_id = fv.area_id
         JOIN fa_account_determinations det ON det.acct_det_id = aca.acct_det_id
         WHERE fv.company_id = $1
           AND fv.area_id = $2
           AND fv.fiscal_year = $3
           AND a.status = 'ACTIVE'
         ORDER BY a.asset_id ASC
         FOR UPDATE OF fv`,
        [ctx.companyId, areaId, input.fiscalYear]
      );

      const details: Array<{ assetCode: string; depAmountLc: string; newNbvLc: string }> = [];
      let totalDep = ErpDecimal.zero(settings.decimalsAmounts);
      const jeLines: Array<{ accountCode: string; debitLC: string; creditLC: string; dim1Code?: string | null; lineMemo: string }> = [];

      const txEntry = !input.previewOnly
        ? await client.query(
            `INSERT INTO fa_transactions (
               company_id, doc_num, trans_type, posting_date, doc_date, asset_value_date,
               area_id, remarks, created_by
             ) VALUES ($1, $2, 'DEPRECIATION_RUN', $3::DATE, $3::DATE, $3::DATE, $4, $5, $6)
             RETURNING fa_doc_entry`,
            [
              ctx.companyId,
              await this.nextFaDocNumInTx(client, ctx.companyId),
              input.periodToDate,
              areaId,
              input.remarks ?? `Depreciación ${input.areaCode} ${input.periodToDate}`,
              ctx.userId,
            ]
          )
        : null;
      const faDocEntry = txEntry ? Number(txEntry.rows[0].fa_doc_entry) : null;
      let lineSeq = 1;

      for (const row of fvRes.rows) {
        const lastRun = row.last_dep_run_to_date ? isoDate(row.last_dep_run_to_date) : null;
        const depStart = row.dep_start_date ? isoDate(row.dep_start_date) : `${input.fiscalYear}-01-01`;
        if (lastRun && input.periodToDate <= lastRun) continue;
        if (input.periodToDate < depStart) continue;

        const monthsToRun = this.countPendingDepreciationMonths(
          depStart,
          lastRun,
          input.periodToDate
        );
        if (monthsToRun <= 0) continue;

        const currentApc = ErpDecimal.from(String(row.opening_apc_lc), 4)
          .add(String(row.acquisition_fy_lc))
          .sub(String(row.retirement_apc_fy_lc))
          .add(String(row.revaluation_fy_lc));
        const currentAccum = ErpDecimal.from(String(row.opening_accum_dep_lc), 4)
          .add(String(row.ordinary_dep_fy_lc))
          .add(String(row.unplanned_dep_fy_lc))
          .add(String(row.special_dep_fy_lc))
          .sub(String(row.write_up_fy_lc))
          .sub(String(row.retirement_dep_fy_lc));
        const salvage = ErpDecimal.from(String(row.salvage_value_lc), 4);
        const currentNbv = currentApc.sub(currentAccum);

        let periodDep = ErpDecimal.zero(settings.decimalsAmounts);
        let takeMonths = monthsToRun;

        if (String(row.method) === 'UNITS_OF_PRODUCTION') {
          const producedStr = input.unitsProducedByAsset?.[String(row.asset_code)] ?? '0';
          const produced = ErpDecimal.from(producedStr, 6);
          const cap = row.total_units_capacity
            ? ErpDecimal.from(String(row.total_units_capacity), 6)
            : ErpDecimal.from('10000', 6);
          if (produced.gt(0) && cap.gt(0)) {
            periodDep = currentApc
              .sub(salvage)
              .mul(produced, 8, 'HALF_UP')
              .div(cap, settings.decimalsAmounts, 'HALF_UP');
            const maxAllow = currentNbv.sub(salvage).round(settings.decimalsAmounts, 'HALF_UP');
            if (periodDep.gt(maxAllow)) periodDep = maxAllow;
          }
          takeMonths = 0;
        } else {
          const schedule = simulateFixedAssetSchedule({
            apcLc: currentNbv.toFixed(4),
            salvageValueLc: salvage.toFixed(4),
            usefulLifeMonths: Math.max(1, Math.round(Number(row.remaining_life_months))),
            method: String(row.method) as DepMethod,
            decliningFactor: row.declining_factor ? String(row.declining_factor) : '2',
            decliningPct: row.declining_pct ? String(row.declining_pct) : null,
            switchToStraightLine: Boolean(row.switch_to_straight_line),
            startYear: input.fiscalYear,
            decimals: settings.decimalsAmounts,
          });
          takeMonths = Math.min(monthsToRun, schedule.length);
          for (let i = 0; i < takeMonths; i++) {
            periodDep = periodDep.add(
              ErpDecimal.from(schedule[i].depreciationAmountLc, settings.decimalsAmounts)
            );
          }
        }
        if (periodDep.lte(0)) continue;

        const nextNbv = currentNbv.sub(periodDep);
        totalDep = totalDep.add(periodDep);
        details.push({
          assetCode: String(row.asset_code),
          depAmountLc: periodDep.toFixed(settings.decimalsAmounts),
          newNbvLc: nextNbv.toFixed(settings.decimalsAmounts),
        });

        if (!input.previewOnly) {
          const nextRemMonths = Math.max(0, Number(row.remaining_life_months) - takeMonths);
          await client.query(
            `UPDATE fa_asset_fiscal_values
             SET ordinary_dep_fy_lc = ordinary_dep_fy_lc + $5::NUMERIC,
                 net_book_value_lc = $6::NUMERIC,
                 remaining_life_months = $7,
                 last_dep_run_to_date = $8::DATE
             WHERE company_id = $1 AND asset_id = $2 AND area_id = $3 AND fiscal_year = $4`,
            [
              ctx.companyId,
              Number(row.asset_id),
              areaId,
              input.fiscalYear,
              periodDep.toFixed(4),
              nextNbv.toFixed(4),
              nextRemMonths,
              input.periodToDate,
            ]
          );

          await client.query(
            `INSERT INTO fa_transaction_lines (
               fa_doc_entry, line_num, company_id, asset_id, area_id, dep_amount_lc
             ) VALUES ($1, $2, $3, $4, $5, $6)`,
            [faDocEntry, lineSeq++, ctx.companyId, Number(row.asset_id), areaId, periodDep.toFixed(4)]
          );

          if (String(area.area_type) === 'POSTING_TO_GL') {
            const expCode = await this.getAcctCodeByIdInTx(client, ctx.companyId, Number(row.dep_expense_acct_id));
            const crAcctId =
              String(area.posting_method) === 'DIRECT'
                ? Number(row.asset_balance_acct_id)
                : Number(row.accum_dep_acct_id);
            const crCode = await this.getAcctCodeByIdInTx(client, ctx.companyId, crAcctId);

            jeLines.push({
              accountCode: expCode,
              debitLC: periodDep.toFixed(4),
              creditLC: '0',
              dim1Code: row.dim1_code ? String(row.dim1_code) : null,
              lineMemo: `Depreciación ${row.asset_code}`,
            });
            jeLines.push({
              accountCode: crCode,
              debitLC: '0',
              creditLC: periodDep.toFixed(4),
              lineMemo: `Depreciación acumulada ${row.asset_code}`,
            });
          }
        }
      }

      if (input.previewOnly) {
        return {
          runId: null,
          journalEntryId: null,
          totalDepreciatedLc: totalDep.toFixed(settings.decimalsAmounts),
          details,
        };
      }

      let journalEntryId: number | null = null;
      if (jeLines.length > 0) {
        const je = await this.finance.postJournalEntryInTx(
          client,
          ctx,
          {
            transType: -4,
            postingDate: input.periodToDate,
            memo: input.remarks ?? `Ejecución Depreciación ${input.areaCode} al ${input.periodToDate}`,
            lines: jeLines,
          },
          { bypassBudgetCheck: true, sourceObjType: 1470000075, sourceDocEntry: faDocEntry }
        );
        journalEntryId = je.transId;
        await client.query(
          `UPDATE fa_transactions SET journal_entry_id = $3 WHERE company_id = $1 AND fa_doc_entry = $2`,
          [ctx.companyId, faDocEntry, journalEntryId]
        );
      }

      const runRes = await client.query(
        `INSERT INTO fa_depreciation_runs (
           company_id, area_id, fiscal_year, period_to_date, status,
           total_depreciated_lc, assets_count, fa_doc_entry, journal_entry_id, executed_at, executed_by
         ) VALUES ($1, $2, $3, $4::DATE, 'EXECUTED', $5, $6, $7, $8, NOW(), $9)
         RETURNING run_id`,
        [
          ctx.companyId,
          areaId,
          input.fiscalYear,
          input.periodToDate,
          totalDep.toFixed(4),
          details.length,
          faDocEntry,
          journalEntryId,
          ctx.userId,
        ]
      );

      return {
        runId: Number(runRes.rows[0].run_id),
        journalEntryId,
        totalDepreciatedLc: totalDep.toFixed(settings.decimalsAmounts),
        details,
      };
    });
  }

  /**
   * Baja / Retiro de Activo Fijo por Venta (Bruto/Neto) o Desguace con amortización previa proporcional (Edge Case 3 & Test 7).
   */
  async retireFixedAsset(
    ctx: Mod02Context,
    input: {
      assetCode: string;
      retireType: 'RETIREMENT_SALES' | 'RETIREMENT_SCRAPPING';
      postingDate: string;
      assetValueDate?: string;
      salesProceedsLc?: string;
      partialPct?: string;
      remarks?: string;
    }
  ): Promise<{
    faDocEntry: number;
    journalEntryId: number | null;
    retiredApcLc: string;
    retiredAccumDepLc: string;
    retiredNbvLc: string;
    gainLossLc: string;
  }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const assetRes = await client.query(
        `SELECT * FROM fa_assets WHERE company_id = $1 AND asset_code = $2 FOR UPDATE`,
        [ctx.companyId, input.assetCode.trim()]
      );
      if (!assetRes.rows.length || String(assetRes.rows[0].status) !== 'ACTIVE') {
        throw new Mod02ApiError(409, 'FIN_FA_INVALID_STATE', 'El activo debe estar ACTIVE para darse de baja.');
      }
      const asset = assetRes.rows[0];
      const assetId = Number(asset.asset_id);
      const valDate = input.assetValueDate ?? input.postingDate;
      const fy = Number(valDate.slice(0, 4));
      const pct = ErpDecimal.from(input.partialPct ?? '100', 6).div(100, 8, 'HALF_UP');
      const isFull = pct.gte(1);

      const fvRes = await client.query(
        `SELECT fv.*, da.code AS area_code, da.area_type, da.retirement_posting_mode,
                dt.method, dt.declining_factor, dt.switch_to_straight_line,
                det.*
         FROM fa_asset_fiscal_values fv
         JOIN fa_depreciation_areas da ON da.area_id = fv.area_id
         JOIN fa_depreciation_types dt ON dt.dep_type_id = fv.dep_type_id
         JOIN fa_asset_class_areas aca ON aca.asset_class_id = $4 AND aca.area_id = fv.area_id
         JOIN fa_account_determinations det ON det.acct_det_id = aca.acct_det_id
         WHERE fv.company_id = $1 AND fv.asset_id = $2 AND fv.fiscal_year = $3
         FOR UPDATE OF fv`,
        [ctx.companyId, assetId, fy, Number(asset.asset_class_id)]
      );
      if (!fvRes.rows.length) {
        throw new Mod02ApiError(404, 'FIN_NOT_FOUND', 'Valores fiscales del activo no encontrados para el año.');
      }

      const faDocNum = await this.nextFaDocNumInTx(client, ctx.companyId);
      const txRes = await client.query(
        `INSERT INTO fa_transactions (
           company_id, doc_num, trans_type, posting_date, doc_date, asset_value_date,
           remarks, created_by
         ) VALUES ($1, $2, $3, $4::DATE, $4::DATE, $5::DATE, $6, $7)
         RETURNING fa_doc_entry`,
        [ctx.companyId, faDocNum, input.retireType, input.postingDate, valDate, input.remarks ?? 'Baja Activo Fijo', ctx.userId]
      );
      const faDocEntry = Number(txRes.rows[0].fa_doc_entry);

      let mainRetApc = ErpDecimal.zero(4);
      let mainRetDep = ErpDecimal.zero(4);
      let mainRetNbv = ErpDecimal.zero(4);
      let mainGainLoss = ErpDecimal.zero(4);
      const jeLines: Array<{ accountCode: string; debitLC: string; creditLC: string; lineMemo: string }> = [];
      let lineSeq = 1;

      for (const row of fvRes.rows) {
        const areaId = Number(row.area_id);
        let curApc = ErpDecimal.from(String(row.opening_apc_lc), 4)
          .add(String(row.acquisition_fy_lc))
          .sub(String(row.retirement_apc_fy_lc))
          .add(String(row.revaluation_fy_lc));
        let curAccum = ErpDecimal.from(String(row.opening_accum_dep_lc), 4)
          .add(String(row.ordinary_dep_fy_lc))
          .add(String(row.unplanned_dep_fy_lc))
          .add(String(row.special_dep_fy_lc))
          .sub(String(row.write_up_fy_lc))
          .sub(String(row.retirement_dep_fy_lc));

        // Edge Case 3: si valDate es posterior al mes del último Depreciation Run y dentro del mes (> día 1), depreciar proporcionalmente hasta valDate
        const lastRun = row.last_dep_run_to_date ? isoDate(row.last_dep_run_to_date) : null;
        const valDay = Number(valDate.slice(8, 10));
        if (lastRun && valDate > lastRun && valDay > 1 && String(row.method) !== 'NO_DEPRECIATION') {
          const daysInMonth = new Date(Date.UTC(fy, Number(valDate.slice(5, 7)), 0)).getUTCDate();
          const curNbv = curApc.sub(curAccum);
          const salvage = ErpDecimal.from(String(row.salvage_value_lc), 4);
          const oneMonth = simulateFixedAssetSchedule({
            apcLc: curNbv.toFixed(4),
            salvageValueLc: salvage.toFixed(4),
            usefulLifeMonths: Math.max(1, Math.round(Number(row.remaining_life_months))),
            method: String(row.method) as DepMethod,
            startYear: fy,
            decimals: settings.decimalsAmounts,
          })[0];
          if (oneMonth) {
            const proRata = ErpDecimal.from(oneMonth.depreciationAmountLc, settings.decimalsAmounts)
              .mul(valDay - 1, 8, 'HALF_UP')
              .div(daysInMonth, settings.decimalsAmounts, 'HALF_UP');
            if (proRata.gt(0)) {
              curAccum = curAccum.add(proRata);
              await client.query(
                `UPDATE fa_asset_fiscal_values
                 SET ordinary_dep_fy_lc = ordinary_dep_fy_lc + $5::NUMERIC
                 WHERE company_id = $1 AND asset_id = $2 AND area_id = $3 AND fiscal_year = $4`,
                [ctx.companyId, assetId, areaId, fy, proRata.toFixed(4)]
              );
              if (String(row.area_type) === 'POSTING_TO_GL') {
                const expCode = await this.getAcctCodeByIdInTx(client, ctx.companyId, Number(row.dep_expense_acct_id));
                const accCode = await this.getAcctCodeByIdInTx(client, ctx.companyId, Number(row.accum_dep_acct_id));
                jeLines.push({ accountCode: expCode, debitLC: proRata.toFixed(4), creditLC: '0', lineMemo: 'Depreciación proporcional previa a baja' });
                jeLines.push({ accountCode: accCode, debitLC: '0', creditLC: proRata.toFixed(4), lineMemo: 'Depreciación acumulada previa a baja' });
              }
            }
          }
        }

        const retApc = isFull ? curApc : curApc.mul(pct, settings.decimalsAmounts, 'HALF_UP');
        const retAccum = isFull ? curAccum : curAccum.mul(pct, settings.decimalsAmounts, 'HALF_UP');
        const retNbv = retApc.sub(retAccum);
        const proceeds =
          input.retireType === 'RETIREMENT_SALES'
            ? ErpDecimal.from(input.salesProceedsLc ?? '0', settings.decimalsAmounts)
            : ErpDecimal.zero(settings.decimalsAmounts);
        const gainLoss = proceeds.sub(retNbv);

        const remainingNbv = curApc.sub(retApc).sub(curAccum.sub(retAccum));

        await client.query(
          `UPDATE fa_asset_fiscal_values
           SET retirement_apc_fy_lc = retirement_apc_fy_lc + $5::NUMERIC,
               retirement_dep_fy_lc = retirement_dep_fy_lc + $6::NUMERIC,
               net_book_value_lc = $7::NUMERIC
           WHERE company_id = $1 AND asset_id = $2 AND area_id = $3 AND fiscal_year = $4`,
          [ctx.companyId, assetId, areaId, fy, retApc.toFixed(4), retAccum.toFixed(4), remainingNbv.toFixed(4)]
        );

        await client.query(
          `INSERT INTO fa_transaction_lines (
             fa_doc_entry, line_num, company_id, asset_id, area_id, is_partial,
             apc_amount_lc, dep_amount_lc, sales_proceeds_lc, gain_loss_lc
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [
            faDocEntry,
            lineSeq++,
            ctx.companyId,
            assetId,
            areaId,
            !isFull,
            retApc.toFixed(4),
            retAccum.toFixed(4),
            proceeds.toFixed(4),
            gainLoss.toFixed(4),
          ]
        );

        if (String(row.area_type) === 'POSTING_TO_GL') {
          mainRetApc = retApc;
          mainRetDep = retAccum;
          mainRetNbv = retNbv;
          mainGainLoss = gainLoss;

          const assetAcct = await this.getAcctCodeByIdInTx(client, ctx.companyId, Number(row.asset_balance_acct_id));
          const accumAcct = await this.getAcctCodeByIdInTx(client, ctx.companyId, Number(row.accum_dep_acct_id));
          const lossAcct = await this.getAcctCodeByIdInTx(
            client,
            ctx.companyId,
            Number(row.retirement_loss_acct_id ?? row.retirement_nbv_acct_id ?? row.dep_expense_acct_id)
          );

          if (retAccum.gt(0)) {
            jeLines.push({ accountCode: accumAcct, debitLC: retAccum.toFixed(4), creditLC: '0', lineMemo: `Baja AccumDep ${asset.asset_code}` });
          }
          jeLines.push({ accountCode: assetAcct, debitLC: '0', creditLC: retApc.toFixed(4), lineMemo: `Baja APC ${asset.asset_code}` });

          if (input.retireType === 'RETIREMENT_SCRAPPING') {
            if (retNbv.gt(0)) {
              jeLines.push({ accountCode: lossAcct, debitLC: retNbv.toFixed(4), creditLC: '0', lineMemo: `Pérdida desguace ${asset.asset_code}` });
            }
          } else if (String(row.retirement_posting_mode) === 'GROSS') {
            const nbvAcct = await this.getAcctCodeByIdInTx(
              client,
              ctx.companyId,
              Number(row.retirement_nbv_acct_id ?? lossAcct)
            );
            if (retNbv.gt(0)) {
              jeLines.push({ accountCode: nbvAcct, debitLC: retNbv.toFixed(4), creditLC: '0', lineMemo: `Valor neto baja bruta ${asset.asset_code}` });
            }
          } else {
            // Método NET
            const revAcct = await this.getAcctCodeByIdInTx(
              client,
              ctx.companyId,
              Number(row.retirement_revenue_id ?? row.asset_balance_acct_id)
            );
            const gainAcct = await this.getAcctCodeByIdInTx(
              client,
              ctx.companyId,
              Number(row.retirement_gain_acct_id ?? row.retirement_revenue_id ?? row.asset_balance_acct_id)
            );
            if (proceeds.gt(0)) {
              jeLines.push({ accountCode: revAcct, debitLC: proceeds.toFixed(4), creditLC: '0', lineMemo: `Compensación venta AF ${asset.asset_code}` });
            }
            if (gainLoss.gt(0)) {
              jeLines.push({ accountCode: gainAcct, debitLC: '0', creditLC: gainLoss.toFixed(4), lineMemo: `Ganancia venta AF ${asset.asset_code}` });
            } else if (gainLoss.lt(0)) {
              jeLines.push({ accountCode: lossAcct, debitLC: gainLoss.abs().toFixed(4), creditLC: '0', lineMemo: `Pérdida venta AF ${asset.asset_code}` });
            }
          }
        }
      }

      if (isFull) {
        await client.query(
          `UPDATE fa_assets SET status = 'INACTIVE', retirement_date = $3::DATE, updated_at = NOW()
           WHERE company_id = $1 AND asset_id = $2`,
          [ctx.companyId, assetId, valDate]
        );
      }

      let journalEntryId: number | null = null;
      if (jeLines.length > 0) {
        const je = await this.finance.postJournalEntryInTx(
          client,
          ctx,
          {
            transType: -4,
            postingDate: input.postingDate,
            memo: input.remarks ?? `Baja Activo Fijo ${asset.asset_code} (${input.retireType})`,
            lines: jeLines,
          },
          { bypassBudgetCheck: true, sourceObjType: 1470000094, sourceDocEntry: faDocEntry }
        );
        journalEntryId = je.transId;
        await client.query(
          `UPDATE fa_transactions SET journal_entry_id = $3 WHERE company_id = $1 AND fa_doc_entry = $2`,
          [ctx.companyId, faDocEntry, journalEntryId]
        );
      }

      return {
        faDocEntry,
        journalEntryId,
        retiredApcLc: mainRetApc.toFixed(settings.decimalsAmounts),
        retiredAccumDepLc: mainRetDep.toFixed(settings.decimalsAmounts),
        retiredNbvLc: mainRetNbv.toFixed(settings.decimalsAmounts),
        gainLossLc: mainGainLoss.toFixed(settings.decimalsAmounts),
      };
    });
  }

  async transferAssetClass(
    ctx: Mod02Context,
    input: { assetCode: string; targetClassCode: string; postingDate: string }
  ): Promise<{ faDocEntry: number }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const aRes = await client.query(`SELECT asset_id FROM fa_assets WHERE company_id = $1 AND asset_code = $2 FOR UPDATE`, [ctx.companyId, input.assetCode]);
      const tcRes = await client.query(`SELECT asset_class_id FROM fa_asset_classes WHERE company_id = $1 AND code = $2`, [ctx.companyId, input.targetClassCode]);
      if (!aRes.rows.length || !tcRes.rows.length) {
        throw new Mod02ApiError(404, 'FIN_NOT_FOUND', 'Activo o clase destino no encontrados.');
      }
      const docNum = await this.nextFaDocNumInTx(client, ctx.companyId);
      const tx = await client.query(
        `INSERT INTO fa_transactions (company_id, doc_num, trans_type, posting_date, doc_date, asset_value_date, remarks, created_by)
         VALUES ($1, $2, 'TRANSFER_CLASS', $3::DATE, $3::DATE, $3::DATE, $4, $5) RETURNING fa_doc_entry`,
        [ctx.companyId, docNum, input.postingDate, `Transferencia a clase ${input.targetClassCode}`, ctx.userId]
      );
      await client.query(
        `UPDATE fa_assets SET asset_class_id = $3, updated_at = NOW() WHERE company_id = $1 AND asset_id = $2`,
        [ctx.companyId, Number(aRes.rows[0].asset_id), Number(tcRes.rows[0].asset_class_id)]
      );
      return { faDocEntry: Number(tx.rows[0].fa_doc_entry) };
    });
  }

  async revaluateFixedAsset(
    ctx: Mod02Context,
    input: { assetCode: string; areaCode: string; postingDate: string; revaluationDeltaLc: string }
  ): Promise<{ faDocEntry: number; journalEntryId: number | null }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const assetRes = await client.query(
        `SELECT asset_id, asset_class_id FROM fa_assets WHERE company_id = $1 AND asset_code = $2 FOR UPDATE`,
        [ctx.companyId, input.assetCode]
      );
      const areaRes = await client.query(
        `SELECT area_id, area_type FROM fa_depreciation_areas WHERE company_id = $1 AND code = $2`,
        [ctx.companyId, input.areaCode]
      );
      if (!assetRes.rows.length || !areaRes.rows.length) {
        throw new Mod02ApiError(404, 'FIN_NOT_FOUND', 'Activo o área no encontrados.');
      }
      const assetId = Number(assetRes.rows[0].asset_id);
      const areaId = Number(areaRes.rows[0].area_id);
      const fy = Number(input.postingDate.slice(0, 4));
      const delta = ErpDecimal.from(input.revaluationDeltaLc, 4);

      await client.query(
        `UPDATE fa_asset_fiscal_values
         SET revaluation_fy_lc = revaluation_fy_lc + $5::NUMERIC,
             net_book_value_lc = net_book_value_lc + $5::NUMERIC
         WHERE company_id = $1 AND asset_id = $2 AND area_id = $3 AND fiscal_year = $4`,
        [ctx.companyId, assetId, areaId, fy, delta.toFixed(4)]
      );

      const docNum = await this.nextFaDocNumInTx(client, ctx.companyId);
      const tx = await client.query(
        `INSERT INTO fa_transactions (company_id, doc_num, trans_type, posting_date, doc_date, asset_value_date, area_id, remarks, created_by)
         VALUES ($1, $2, 'REVALUATION', $3::DATE, $3::DATE, $3::DATE, $4, 'Revalorización NIC 16', $5) RETURNING fa_doc_entry`,
        [ctx.companyId, docNum, input.postingDate, areaId, ctx.userId]
      );
      const faDocEntry = Number(tx.rows[0].fa_doc_entry);

      let journalEntryId: number | null = null;
      if (String(areaRes.rows[0].area_type) === 'POSTING_TO_GL' && !delta.isZero()) {
        const aca = await client.query(
          `SELECT det.asset_balance_acct_id, det.revaluation_reserve_id
           FROM fa_asset_class_areas aca
           JOIN fa_account_determinations det ON det.acct_det_id = aca.acct_det_id
           WHERE aca.company_id = $1 AND aca.asset_class_id = $2 AND aca.area_id = $3`,
          [ctx.companyId, Number(assetRes.rows[0].asset_class_id), areaId]
        );
        if (aca.rows.length && aca.rows[0].revaluation_reserve_id) {
          const assetAcct = await this.getAcctCodeByIdInTx(client, ctx.companyId, Number(aca.rows[0].asset_balance_acct_id));
          const resAcct = await this.getAcctCodeByIdInTx(client, ctx.companyId, Number(aca.rows[0].revaluation_reserve_id));
          const absD = delta.abs().toFixed(4);
          const je = await this.finance.postJournalEntryInTx(
            client,
            ctx,
            {
              transType: -4,
              postingDate: input.postingDate,
              memo: `Revalorización AF ${input.assetCode}`,
              lines: delta.gt(0)
                ? [{ accountCode: assetAcct, debitLC: absD }, { accountCode: resAcct, creditLC: absD }]
                : [{ accountCode: resAcct, debitLC: absD }, { accountCode: assetAcct, creditLC: absD }],
            },
            { bypassBudgetCheck: true }
          );
          journalEntryId = je.transId;
        }
      }

      return { faDocEntry, journalEntryId };
    });
  }

  async cancelLastDepreciationRun(
    ctx: Mod02Context,
    runId: number
  ): Promise<{ cancelledRunId: number }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const rRes = await client.query(
        `SELECT * FROM fa_depreciation_runs WHERE company_id = $1 AND run_id = $2 FOR UPDATE`,
        [ctx.companyId, runId]
      );
      if (!rRes.rows.length || String(rRes.rows[0].status) !== 'EXECUTED') {
        throw new Mod02ApiError(404, 'FIN_NOT_FOUND', 'Corrida no encontrada o ya cancelada.');
      }
      const run = rRes.rows[0];
      const laterRes = await client.query(
        `SELECT run_id FROM fa_depreciation_runs
         WHERE company_id = $1 AND area_id = $2 AND fiscal_year = $3 AND status = 'EXECUTED' AND run_id > $4 LIMIT 1`,
        [ctx.companyId, Number(run.area_id), Number(run.fiscal_year), runId]
      );
      if (laterRes.rows.length) {
        throw new Mod02ApiError(
          409,
          'FIN_FA_DEP_CANCEL_ORDER',
          'Solo se permite cancelar la última corrida de amortización ejecutada del área y ejercicio.'
        );
      }
      await client.query(
        `UPDATE fa_depreciation_runs SET status = 'CANCELLED' WHERE company_id = $1 AND run_id = $2`,
        [ctx.companyId, runId]
      );
      return { cancelledRunId: runId };
    });
  }

  async executeFiscalYearChange(
    ctx: Mod02Context,
    input: { fromFiscalYear: number }
  ): Promise<{ carriedAssetsCount: number; toFiscalYear: number }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const nextFy = input.fromFiscalYear + 1;
      const rows = await client.query(
        `SELECT fv.*
         FROM fa_asset_fiscal_values fv
         JOIN fa_assets a ON a.asset_id = fv.asset_id AND a.company_id = fv.company_id
         WHERE fv.company_id = $1 AND fv.fiscal_year = $2 AND a.status = 'ACTIVE'`,
        [ctx.companyId, input.fromFiscalYear]
      );
      for (const r of rows.rows) {
        const closingApc = ErpDecimal.from(String(r.opening_apc_lc), 4)
          .add(String(r.acquisition_fy_lc))
          .sub(String(r.retirement_apc_fy_lc))
          .add(String(r.revaluation_fy_lc));
        const closingAccum = ErpDecimal.from(String(r.opening_accum_dep_lc), 4)
          .add(String(r.ordinary_dep_fy_lc))
          .add(String(r.unplanned_dep_fy_lc))
          .add(String(r.special_dep_fy_lc))
          .sub(String(r.write_up_fy_lc))
          .sub(String(r.retirement_dep_fy_lc));
        const closingNbv = closingApc.sub(closingAccum);

        await client.query(
          `INSERT INTO fa_asset_fiscal_values (
             company_id, asset_id, area_id, fiscal_year, dep_type_id,
             dep_start_date, useful_life_months, remaining_life_months,
             salvage_value_lc, opening_apc_lc, opening_accum_dep_lc, net_book_value_lc
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           ON CONFLICT (company_id, asset_id, area_id, fiscal_year) DO NOTHING`,
          [
            ctx.companyId,
            Number(r.asset_id),
            Number(r.area_id),
            nextFy,
            Number(r.dep_type_id),
            r.dep_start_date,
            Number(r.useful_life_months),
            r.remaining_life_months,
            r.salvage_value_lc,
            closingApc.toFixed(4),
            closingAccum.toFixed(4),
            closingNbv.toFixed(4),
          ]
        );
      }
      return { carriedAssetsCount: rows.rows.length, toFiscalYear: nextFy };
    });
  }

  async postCapitalizationCreditMemo(
    ctx: Mod02Context,
    input: { assetCode: string; postingDate: string; creditAmountLc: string; remarks?: string }
  ): Promise<{ faDocEntry: number; journalEntryId: number | null }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      return this.postCapitalizationCreditMemoInTx(client, ctx, input);
    });
  }

  async postCapitalizationCreditMemoInTx(
    client: PoolClient,
    ctx: Mod02Context,
    input: { assetCode: string; postingDate: string; creditAmountLc: string; remarks?: string }
  ): Promise<{ faDocEntry: number; journalEntryId: number | null }> {
    const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
    const assetRes = await client.query(
      `SELECT asset_id, asset_class_id FROM fa_assets WHERE company_id = $1 AND asset_code = $2 FOR UPDATE`,
      [ctx.companyId, input.assetCode.trim()]
    );
    if (!assetRes.rows.length) {
      throw new Mod02ApiError(404, 'FIN_NOT_FOUND', `Activo '${input.assetCode}' no encontrado.`);
    }
    const assetId = Number(assetRes.rows[0].asset_id);
    const fy = Number(input.postingDate.slice(0, 4));
    const amt = ErpDecimal.from(input.creditAmountLc, settings.decimalsAmounts);

    const fvRes = await client.query(
      `SELECT fv.area_id, da.area_type, det.asset_balance_acct_id, det.acquisition_clearing_id
       FROM fa_asset_fiscal_values fv
       JOIN fa_depreciation_areas da ON da.area_id = fv.area_id
       JOIN fa_asset_class_areas aca ON aca.asset_class_id = $4 AND aca.area_id = fv.area_id
       JOIN fa_account_determinations det ON det.acct_det_id = aca.acct_det_id
       WHERE fv.company_id = $1 AND fv.asset_id = $2 AND fv.fiscal_year = $3 FOR UPDATE OF fv`,
      [ctx.companyId, assetId, fy, Number(assetRes.rows[0].asset_class_id)]
    );
    if (!fvRes.rows.length) {
      throw new Mod02ApiError(404, 'FIN_NOT_FOUND', 'Sin valores capitalizados en el año.');
    }

    const faDocEntry = Number(
      (
        await client.query(
          `INSERT INTO fa_transactions (company_id, doc_num, trans_type, posting_date, doc_date, asset_value_date, remarks, created_by)
           VALUES ($1, $2, 'CAPITALIZATION_CREDIT_MEMO', $3::DATE, $3::DATE, $3::DATE, $4, $5) RETURNING fa_doc_entry`,
          [ctx.companyId, await this.nextFaDocNumInTx(client, ctx.companyId), input.postingDate, input.remarks ?? 'NC Capitalización', ctx.userId]
        )
      ).rows[0].fa_doc_entry
    );

    let journalEntryId: number | null = null;
    const jeLines: Array<{ accountCode: string; debitLC: string; creditLC: string; lineMemo: string }> = [];
    for (const r of fvRes.rows) {
      await client.query(
        `UPDATE fa_asset_fiscal_values
         SET acquisition_fy_lc = GREATEST(0, acquisition_fy_lc - $5::NUMERIC),
             net_book_value_lc = GREATEST(0, net_book_value_lc - $5::NUMERIC)
         WHERE company_id = $1 AND asset_id = $2 AND area_id = $3 AND fiscal_year = $4`,
        [ctx.companyId, assetId, Number(r.area_id), fy, amt.toFixed(4)]
      );
      if (String(r.area_type) === 'POSTING_TO_GL') {
        const assetAcct = await this.getAcctCodeByIdInTx(client, ctx.companyId, Number(r.asset_balance_acct_id));
        const clearAcct = await this.getAcctCodeByIdInTx(client, ctx.companyId, Number(r.acquisition_clearing_id));
        jeLines.push({ accountCode: clearAcct, debitLC: amt.toFixed(4), creditLC: '0', lineMemo: `NC Cap ${input.assetCode}` });
        jeLines.push({ accountCode: assetAcct, debitLC: '0', creditLC: amt.toFixed(4), lineMemo: `NC Cap ${input.assetCode}` });
      }
    }
    if (jeLines.length > 0) {
      const je = await this.finance.postJournalEntryInTx(
        client,
        ctx,
        { transType: -4, postingDate: input.postingDate, memo: `NC Capitalización ${input.assetCode}`, lines: jeLines },
        { bypassBudgetCheck: true }
      );
      journalEntryId = je.transId;
    }
    return { faDocEntry, journalEntryId };
  }

  async postManualDepreciationOrWriteUp(
    ctx: Mod02Context,
    input: {
      assetCode: string;
      areaCode: string;
      transType:
        | 'MANUAL_DEPRECIATION'
        | 'UNPLANNED_DEPRECIATION'
        | 'SPECIAL_DEPRECIATION'
        | 'APPRECIATION';
      postingDate: string;
      amountLc: string;
      remarks?: string;
    }
  ): Promise<{ faDocEntry: number; journalEntryId: number | null }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const assetRes = await client.query(
        `SELECT asset_id, asset_class_id FROM fa_assets WHERE company_id = $1 AND asset_code = $2 FOR UPDATE`,
        [ctx.companyId, input.assetCode.trim()]
      );
      const areaRes = await client.query(
        `SELECT area_id, area_type FROM fa_depreciation_areas WHERE company_id = $1 AND code = $2`,
        [ctx.companyId, input.areaCode]
      );
      if (!assetRes.rows.length || !areaRes.rows.length) {
        throw new Mod02ApiError(404, 'FIN_NOT_FOUND', 'Activo o área no encontrados.');
      }
      const assetId = Number(assetRes.rows[0].asset_id);
      const areaId = Number(areaRes.rows[0].area_id);
      const fy = Number(input.postingDate.slice(0, 4));
      const amt = ErpDecimal.from(input.amountLc, settings.decimalsAmounts);

      const isWriteUp = input.transType === 'APPRECIATION';
      const deltaCol =
        input.transType === 'UNPLANNED_DEPRECIATION'
          ? 'unplanned_dep_fy_lc'
          : input.transType === 'SPECIAL_DEPRECIATION'
          ? 'special_dep_fy_lc'
          : input.transType === 'APPRECIATION'
          ? 'write_up_fy_lc'
          : 'ordinary_dep_fy_lc';

      await client.query(
        `UPDATE fa_asset_fiscal_values
         SET ${deltaCol} = ${deltaCol} + $5::NUMERIC,
             net_book_value_lc = net_book_value_lc ${isWriteUp ? '+' : '-'} $5::NUMERIC
         WHERE company_id = $1 AND asset_id = $2 AND area_id = $3 AND fiscal_year = $4`,
        [ctx.companyId, assetId, areaId, fy, amt.toFixed(4)]
      );

      const faDocEntry = Number(
        (
          await client.query(
            `INSERT INTO fa_transactions (company_id, doc_num, trans_type, posting_date, doc_date, asset_value_date, area_id, remarks, created_by)
             VALUES ($1, $2, $3, $4::DATE, $4::DATE, $4::DATE, $5, $6, $7) RETURNING fa_doc_entry`,
            [ctx.companyId, await this.nextFaDocNumInTx(client, ctx.companyId), input.transType, input.postingDate, areaId, input.remarks ?? input.transType, ctx.userId]
          )
        ).rows[0].fa_doc_entry
      );

      let journalEntryId: number | null = null;
      if (String(areaRes.rows[0].area_type) === 'POSTING_TO_GL' && amt.gt(0)) {
        const aca = await client.query(
          `SELECT det.accum_dep_acct_id, det.dep_expense_acct_id, det.unplanned_dep_acct_id, det.special_dep_acct_id
           FROM fa_asset_class_areas aca
           JOIN fa_account_determinations det ON det.acct_det_id = aca.acct_det_id
           WHERE aca.company_id = $1 AND aca.asset_class_id = $2 AND aca.area_id = $3`,
          [ctx.companyId, Number(assetRes.rows[0].asset_class_id), areaId]
        );
        if (aca.rows.length) {
          const accumAcct = await this.getAcctCodeByIdInTx(client, ctx.companyId, Number(aca.rows[0].accum_dep_acct_id));
          const expAcct = await this.getAcctCodeByIdInTx(
            client,
            ctx.companyId,
            Number(
              (input.transType === 'UNPLANNED_DEPRECIATION' && aca.rows[0].unplanned_dep_acct_id) ||
                (input.transType === 'SPECIAL_DEPRECIATION' && aca.rows[0].special_dep_acct_id) ||
                aca.rows[0].dep_expense_acct_id
            )
          );
          const je = await this.finance.postJournalEntryInTx(
            client,
            ctx,
            {
              transType: -4,
              postingDate: input.postingDate,
              memo: `${input.transType} AF ${input.assetCode}`,
              lines: isWriteUp
                ? [{ accountCode: accumAcct, debitLC: amt.toFixed(4) }, { accountCode: expAcct, creditLC: amt.toFixed(4) }]
                : [{ accountCode: expAcct, debitLC: amt.toFixed(4) }, { accountCode: accumAcct, creditLC: amt.toFixed(4) }],
            },
            { bypassBudgetCheck: true }
          );
          journalEntryId = je.transId;
        }
      }
      return { faDocEntry, journalEntryId };
    });
  }

  async getFixedAssetsOverview(ctx: Mod02Context): Promise<{
    areas: Array<Record<string, unknown>>;
    depTypes: Array<Record<string, unknown>>;
    acctDets: Array<Record<string, unknown>>;
    classes: Array<Record<string, unknown>>;
    assets: Array<Record<string, unknown>>;
    runs: Array<Record<string, unknown>>;
  }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const areas = await client.query(`SELECT * FROM fa_depreciation_areas WHERE company_id = $1 ORDER BY area_id ASC`, [ctx.companyId]);
      const depTypes = await client.query(`SELECT * FROM fa_depreciation_types WHERE company_id = $1 ORDER BY dep_type_id ASC`, [ctx.companyId]);
      const acctDets = await client.query(`SELECT * FROM fa_account_determinations WHERE company_id = $1 ORDER BY acct_det_id ASC`, [ctx.companyId]);
      const classes = await client.query(`SELECT * FROM fa_asset_classes WHERE company_id = $1 ORDER BY asset_class_id ASC`, [ctx.companyId]);
      const assets = await client.query(
        `SELECT a.*, c.code AS class_code, c.name AS class_name,
                COALESCE(json_agg(fv ORDER BY fv.fiscal_year DESC, fv.area_id ASC) FILTER (WHERE fv.asset_id IS NOT NULL), '[]') AS fiscal_values
         FROM fa_assets a
         JOIN fa_asset_classes c ON c.asset_class_id = a.asset_class_id
         LEFT JOIN fa_asset_fiscal_values fv ON fv.asset_id = a.asset_id AND fv.company_id = a.company_id
         WHERE a.company_id = $1
         GROUP BY a.asset_id, c.code, c.name
         ORDER BY a.asset_id DESC`,
        [ctx.companyId]
      );
      const runs = await client.query(`SELECT * FROM fa_depreciation_runs WHERE company_id = $1 ORDER BY run_id DESC`, [ctx.companyId]);
      return {
        areas: areas.rows,
        depTypes: depTypes.rows,
        acctDets: acctDets.rows,
        classes: classes.rows,
        assets: assets.rows,
        runs: runs.rows,
      };
    });
  }

  private countPendingDepreciationMonths(
    depStartDate: string,
    lastRunDate: string | null,
    periodToDate: string
  ): number {
    const ym = (d: string) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7));
    const startYm = ym(depStartDate);
    const targetYm = ym(periodToDate);
    if (!lastRunDate) {
      return Math.max(0, targetYm - startYm + 1);
    }
    const lastYm = ym(lastRunDate);
    return Math.max(0, targetYm - lastYm);
  }

  private async nextFaDocNumInTx(client: PoolClient, companyId: number): Promise<number> {
    return nextAtomicDocNumInTx(client, {
      companyId,
      scopeKey: 'fa_transactions',
      fallbackTable: 'fa_transactions',
    });
  }

  private async getAcctCodeByIdInTx(
    client: PoolClient,
    companyId: number,
    accountId: number
  ): Promise<string> {
    const r = await client.query(
      `SELECT account_code FROM fin_chart_of_accounts WHERE company_id = $1 AND account_id = $2`,
      [companyId, accountId]
    );
    if (!r.rows.length) {
      throw new Mod02ApiError(404, 'FIN_NOT_FOUND', `Cuenta #${accountId} no encontrada.`);
    }
    return String(r.rows[0].account_code);
  }

  // --------------------------------------------------------------------------
  // 4. Tabla Oficial Paraguay Decreto 3.182/2019 & Cuadro RG 77/2020
  // --------------------------------------------------------------------------

  async seedParaguayFixedAssetClasses(ctx: Mod02Context): Promise<{
    seededCount: number;
    classes: ReadonlyArray<typeof PY_FIXED_ASSET_DEPRECIATION_TABLE[number]>;
  }> {
    await this.finance.seedStandard8DrawerAccounts(ctx);

    await this.upsertDepreciationArea(ctx, {
      code: 'IFRS_MAIN',
      name: 'Área Contable y Fiscal DNIT',
      areaType: 'POSTING_TO_GL',
      postingMethod: 'INDIRECT',
      retirementPostingMode: 'NET',
      isMainArea: true,
    });
    await this.upsertDepreciationType(ctx, {
      code: 'LINEAL_PY',
      name: 'Lineal Paraguay Decreto 3.182/2019',
      method: 'STRAIGHT_LINE',
    });
    await this.upsertDepreciationType(ctx, {
      code: 'NO_DEP_PY',
      name: 'No Depreciable (Terrenos)',
      method: 'NO_DEPRECIATION',
    });

    const pickBalanceAcct = (code: string): string => {
      if (code === 'EQUIPOS_INF') return '1.2.01.002';
      if (code === 'MUEBLES_UTILES') return '1.2.01.003';
      if (code.includes('INM') || code === 'TERRENOS' || code === 'CONSTR_TERCEROS') return '1.2.01.004';
      return '1.2.01.001';
    };

    const acctDetByAcct = new Map<string, string>();
    for (const cls of PY_FIXED_ASSET_DEPRECIATION_TABLE) {
      const balAcct = pickBalanceAcct(cls.code);
      if (!acctDetByAcct.has(balAcct)) {
        const detCode = `AF_${balAcct.replace(/\./g, '')}`;
        await this.upsertAccountDetermination(ctx, {
          code: detCode,
          name: `Determinación AF ${balAcct}`,
          assetBalanceAcctCode: balAcct,
          acquisitionClearingAcctCode: '1.2.09.001',
          accumDepAcctCode: '1.2.01.099',
          depExpenseAcctCode: '6.1.02.001',
          revaluationReserveAcctCode: '3.3.01.001',
          retirementRevenueAcctCode: '8.1.01.001',
          retirementNbvAcctCode: '6.2.09.001',
          retirementGainAcctCode: '4.2.09.001',
          retirementLossAcctCode: '6.2.09.001',
        });
        acctDetByAcct.set(balAcct, detCode);
      }

      await this.createAssetClass(ctx, {
        code: cls.code,
        name: cls.name,
        areas: [
          {
            areaCode: 'IFRS_MAIN',
            acctDetCode: acctDetByAcct.get(balAcct)!,
            depTypeCode: cls.method === 'NO_DEPRECIATION' ? 'NO_DEP_PY' : 'LINEAL_PY',
            usefulLifeMonths: cls.usefulLifeMonths,
            salvageValuePct: String(cls.salvageValuePct),
          },
        ],
      });
    }

    return {
      seededCount: PY_FIXED_ASSET_DEPRECIATION_TABLE.length,
      classes: PY_FIXED_ASSET_DEPRECIATION_TABLE,
    };
  }

  async upsertRg77RevalCoefficient(
    ctx: Mod02Context,
    input: {
      fiscalYear: number;
      ipcCoefficient: string | number;
      applyRevaluation: boolean;
      legalResolution?: string;
    }
  ): Promise<{
    fiscalYear: number;
    ipcCoefficient: string;
    applyRevaluation: boolean;
    legalResolution: string;
  }> {
    const coeff = ErpDecimal.from(input.ipcCoefficient || '1.000000', 6);
    if (coeff.lt('1.000000')) {
      throw new Mod02ApiError(
        422,
        'FA_RG77_INVALID_COEFFICIENT',
        'El coeficiente IPC de revalúo RG 77 debe ser mayor o igual a 1.000000.'
      );
    }
    const resolution =
      input.legalResolution?.trim() || 'RG DNIT N.° 77/2020 · IPC BCP';
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const tblRes = await client.query(
        `SELECT 1 FROM information_schema.tables
         WHERE table_schema = 'public' AND table_name = 'fin_py_rg77_reval_coefficients'
         LIMIT 1`
      );
      if (!tblRes.rows.length) {
        throw new Mod02ApiError(
          503,
          'MOD02_PY_TAX_PHASE2_NOT_BOOTSTRAPPED',
          'Falta aplicar la migración Fase 2 (erp_mod20_py_accounting_phase2.sql).'
        );
      }
      await client.query(
        `INSERT INTO fin_py_rg77_reval_coefficients (
           company_id, fiscal_year, ipc_coefficient, apply_revaluation, legal_resolution, updated_at
         ) VALUES ($1, $2, $3, $4, $5, NOW())
         ON CONFLICT (company_id, fiscal_year) DO UPDATE SET
           ipc_coefficient = EXCLUDED.ipc_coefficient,
           apply_revaluation = EXCLUDED.apply_revaluation,
           legal_resolution = EXCLUDED.legal_resolution,
           updated_at = NOW()`,
        [ctx.companyId, input.fiscalYear, coeff.toFixed(6), input.applyRevaluation, resolution]
      );
      return {
        fiscalYear: input.fiscalYear,
        ipcCoefficient: coeff.toFixed(6),
        applyRevaluation: input.applyRevaluation,
        legalResolution: resolution,
      };
    });
  }

  async getRg77DepreciationSchedule(
    ctx: Mod02Context,
    fiscalYear = new Date().getUTCFullYear()
  ): Promise<{
    fiscalYear: number;
    legalReference: string;
    revalCoefficient: string;
    applyRevaluation: boolean;
    rows: Array<{
      assetId: number;
      assetCode: string;
      description: string;
      classCode: string;
      className: string;
      acquisitionDate: string | null;
      apcLc: string;
      revaluedApcLc: string;
      revaluationDeltaLc: string;
      salvagePct: string;
      salvageValueLc: string;
      depreciableBaseLc: string;
      usefulLifeMonths: number;
      fiscalMonthsInYear: number;
      ordinaryDepFyLc: string;
      accountingOrdinaryDepFyLc: string;
      fiscalOrdinaryDepFyLc: string;
      fiscalVsAccountingDeltaLc: string;
      accumulatedDepLc: string;
      netBookValueLc: string;
      fiscalNbvLc: string;
      status: string;
    }>;
    totals: {
      totalApcLc: string;
      totalRevaluedApcLc: string;
      totalRevaluationDeltaLc: string;
      totalSalvageLc: string;
      totalDepreciableBaseLc: string;
      totalOrdinaryDepFyLc: string;
      totalAccountingOrdinaryDepFyLc: string;
      totalFiscalOrdinaryDepFyLc: string;
      totalFiscalVsAccountingDeltaLc: string;
      totalAccumulatedDepLc: string;
      totalNetBookValueLc: string;
      totalFiscalNbvLc: string;
    };
  }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const dec = settings.decimalsAmounts;

      let revalCoeff = ErpDecimal.from('1.000000', 6);
      let applyRevaluation = false;
      let revalResolution = 'RG N.° 77/2020 · Art. 31 Decreto N.° 3.182/2019 · Decreto N.° 6.105/2021';

      const tblRes = await client.query(
        `SELECT 1 FROM information_schema.tables
         WHERE table_schema = 'public' AND table_name = 'fin_py_rg77_reval_coefficients'
         LIMIT 1`
      );
      if (tblRes.rows.length > 0) {
        const coeffRes = await client.query(
          `SELECT ipc_coefficient, apply_revaluation, legal_resolution
           FROM fin_py_rg77_reval_coefficients
           WHERE company_id = $1 AND fiscal_year = $2
           LIMIT 1`,
          [ctx.companyId, fiscalYear]
        );
        if (coeffRes.rows.length > 0) {
          revalCoeff = ErpDecimal.from(String(coeffRes.rows[0].ipc_coefficient), 6);
          applyRevaluation = Boolean(coeffRes.rows[0].apply_revaluation);
          revalResolution = `${String(coeffRes.rows[0].legal_resolution)} · Art. 31 Decreto N.° 3.182/2019`;
        }
      }

      const res = await client.query(
        `SELECT a.asset_id, a.asset_code, a.description, a.status, a.capitalization_date,
                c.code AS class_code, c.name AS class_name,
                (
                  COALESCE(fv.opening_apc_lc, 0) +
                  COALESCE(fv.acquisition_fy_lc, 0) +
                  COALESCE(fv.revaluation_fy_lc, 0) -
                  COALESCE(fv.retirement_apc_fy_lc, 0)
                ) AS apc_lc,
                COALESCE(fv.salvage_value_lc, 0) AS salvage_value_lc,
                COALESCE(fv.useful_life_months, aca.useful_life_months, 60) AS useful_life_months,
                COALESCE(aca.salvage_value_pct, 0) AS salvage_value_pct,
                COALESCE(fv.ordinary_dep_fy_lc, 0) AS ordinary_dep_fy_lc,
                (
                  COALESCE(fv.opening_accum_dep_lc, 0) +
                  COALESCE(fv.ordinary_dep_fy_lc, 0) +
                  COALESCE(fv.unplanned_dep_fy_lc, 0) +
                  COALESCE(fv.special_dep_fy_lc, 0) -
                  COALESCE(fv.write_up_fy_lc, 0) -
                  COALESCE(fv.retirement_dep_fy_lc, 0)
                ) AS accumulated_dep_lc,
                COALESCE(fv.net_book_value_lc, 0) AS net_book_value_lc
         FROM fa_assets a
         JOIN fa_asset_classes c ON c.asset_class_id = a.asset_class_id
         LEFT JOIN fa_depreciation_areas ar ON ar.company_id = a.company_id AND ar.is_main_area = TRUE
         LEFT JOIN fa_asset_class_areas aca ON aca.company_id = a.company_id AND aca.asset_class_id = c.asset_class_id AND aca.area_id = ar.area_id
         LEFT JOIN fa_asset_fiscal_values fv ON fv.company_id = a.company_id AND fv.asset_id = a.asset_id AND fv.area_id = ar.area_id AND fv.fiscal_year = $2
         WHERE a.company_id = $1
         ORDER BY c.code ASC, a.asset_code ASC`,
        [ctx.companyId, fiscalYear]
      );

      let totApc = ErpDecimal.zero(dec);
      let totRevApc = ErpDecimal.zero(dec);
      let totRevDelta = ErpDecimal.zero(dec);
      let totSalv = ErpDecimal.zero(dec);
      let totBase = ErpDecimal.zero(dec);
      let totFyDep = ErpDecimal.zero(dec);
      let totFiscalDep = ErpDecimal.zero(dec);
      let totDeltaDep = ErpDecimal.zero(dec);
      let totAccum = ErpDecimal.zero(dec);
      let totNbv = ErpDecimal.zero(dec);
      let totFiscalNbv = ErpDecimal.zero(dec);

      const hundred = ErpDecimal.from('100', 4);
      const rows = res.rows.map((r) => {
        const apc = ErpDecimal.from(String(r.apc_lc), dec);
        const capDateStr = r.capitalization_date ? isoDate(r.capitalization_date) : null;
        const capYear = capDateStr ? Number(capDateStr.slice(0, 4)) : fiscalYear - 1;
        const capMonth = capDateStr ? Number(capDateStr.slice(5, 7)) : 1;

        // Art. 31 Decreto 3.182/2019: depreciación inicia al mes siguiente de incorporación
        let fiscalMonthsInYear = 12;
        if (capYear > fiscalYear) {
          fiscalMonthsInYear = 0;
        } else if (capYear === fiscalYear) {
          fiscalMonthsInYear = Math.max(0, 12 - capMonth);
        }

        const revaluedApc =
          applyRevaluation && revalCoeff.gt('1.000000')
            ? apc.mul(revalCoeff, 6, 'HALF_UP').round(dec)
            : apc;
        const revalDelta = revaluedApc.sub(apc);

        const salvagePctNum = Number(r.salvage_value_pct ?? '0');
        const effectiveFiscalSalvagePct = Math.min(Math.max(0, salvagePctNum), 20);
        const salvage = ErpDecimal.from(String(r.salvage_value_lc), dec);
        const fiscalSalvage = revaluedApc
          .mul(effectiveFiscalSalvagePct, 4, 'HALF_UP')
          .div(hundred, dec, 'HALF_UP');
        const depBase = apc.sub(salvage).gt(0) ? apc.sub(salvage) : ErpDecimal.zero(dec);
        const fiscalDepBase = revaluedApc.sub(fiscalSalvage).gt(0)
          ? revaluedApc.sub(fiscalSalvage)
          : ErpDecimal.zero(dec);

        const usefulLifeMonths = Number(r.useful_life_months);
        const fyDep = ErpDecimal.from(String(r.ordinary_dep_fy_lc), dec);
        const accum = ErpDecimal.from(String(r.accumulated_dep_lc), dec);
        const nbv = ErpDecimal.from(String(r.net_book_value_lc), dec);

        const rawFiscalDep =
          usefulLifeMonths > 0 && fiscalMonthsInYear > 0 && String(r.class_code) !== 'TERRENOS'
            ? fiscalDepBase
                .mul(fiscalMonthsInYear, 6, 'HALF_UP')
                .div(usefulLifeMonths, dec, 'HALF_UP')
            : ErpDecimal.zero(dec);
        const fiscalDep = rawFiscalDep.gt(fiscalDepBase) ? fiscalDepBase : rawFiscalDep;
        const deltaDep = fyDep.sub(fiscalDep);
        const priorAccum = accum.sub(fyDep).gt(0) ? accum.sub(fyDep) : ErpDecimal.zero(dec);
        const fiscalAccum = priorAccum.add(fiscalDep);
        const fiscalNbvRaw = revaluedApc.sub(fiscalAccum);
        const fiscalNbv = fiscalNbvRaw.gt(0) ? fiscalNbvRaw : ErpDecimal.zero(dec);

        totApc = totApc.add(apc);
        totRevApc = totRevApc.add(revaluedApc);
        totRevDelta = totRevDelta.add(revalDelta);
        totSalv = totSalv.add(salvage);
        totBase = totBase.add(depBase);
        totFyDep = totFyDep.add(fyDep);
        totFiscalDep = totFiscalDep.add(fiscalDep);
        totDeltaDep = totDeltaDep.add(deltaDep);
        totAccum = totAccum.add(accum);
        totNbv = totNbv.add(nbv);
        totFiscalNbv = totFiscalNbv.add(fiscalNbv);

        return {
          assetId: Number(r.asset_id),
          assetCode: String(r.asset_code),
          description: String(r.description),
          classCode: String(r.class_code),
          className: String(r.class_name),
          acquisitionDate: capDateStr,
          apcLc: apc.toFixed(dec),
          revaluedApcLc: revaluedApc.toFixed(dec),
          revaluationDeltaLc: revalDelta.toFixed(dec),
          salvagePct: String(r.salvage_value_pct ?? '0'),
          salvageValueLc: salvage.toFixed(dec),
          depreciableBaseLc: depBase.toFixed(dec),
          usefulLifeMonths,
          fiscalMonthsInYear,
          ordinaryDepFyLc: fyDep.toFixed(dec),
          accountingOrdinaryDepFyLc: fyDep.toFixed(dec),
          fiscalOrdinaryDepFyLc: fiscalDep.toFixed(dec),
          fiscalVsAccountingDeltaLc: deltaDep.toFixed(dec),
          accumulatedDepLc: accum.toFixed(dec),
          netBookValueLc: nbv.toFixed(dec),
          fiscalNbvLc: fiscalNbv.toFixed(dec),
          status: String(r.status),
        };
      });

      return {
        fiscalYear,
        legalReference: revalResolution,
        revalCoefficient: revalCoeff.toFixed(6),
        applyRevaluation,
        rows,
        totals: {
          totalApcLc: totApc.toFixed(dec),
          totalRevaluedApcLc: totRevApc.toFixed(dec),
          totalRevaluationDeltaLc: totRevDelta.toFixed(dec),
          totalSalvageLc: totSalv.toFixed(dec),
          totalDepreciableBaseLc: totBase.toFixed(dec),
          totalOrdinaryDepFyLc: totFyDep.toFixed(dec),
          totalAccountingOrdinaryDepFyLc: totFyDep.toFixed(dec),
          totalFiscalOrdinaryDepFyLc: totFiscalDep.toFixed(dec),
          totalFiscalVsAccountingDeltaLc: totDeltaDep.toFixed(dec),
          totalAccumulatedDepLc: totAccum.toFixed(dec),
          totalNetBookValueLc: totNbv.toFixed(dec),
          totalFiscalNbvLc: totFiscalNbv.toFixed(dec),
        },
      };
    });
  }
}
