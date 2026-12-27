'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, FileText, Globe, PlusCircle, RefreshCw, Ship } from 'lucide-react';
import {
  computeParaguayAutofactura2026,
  computeParaguayImportClearance2026,
  PY_AUTOFACTURA_REGIMES,
  type PyAutofacturaRegime,
} from '@/lib/paraguay-catalog-2026';
import {
  fmtPyg,
  MOD06_BTN_PRIMARY,
  MOD06_BTN_SECONDARY,
  MOD06_INPUT,
  mod06FetchJson,
  Mod06Notice,
  mod06StopSubmit,
  type Mod06OverviewData,
} from './mod06-client';

export function Mod06AutofacturasView() {
  const [overview, setOverview] = useState<Mod06OverviewData | null>(null);
  const [autofacturas, setAutofacturas] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [sellerName, setSellerName] = useState('');
  const [sellerCi, setSellerCi] = useState('');
  const [sellerAddress, setSellerAddress] = useState('');
  const [regime, setRegime] = useState<PyAutofacturaRegime>('PEQUENO_PRODUCTOR_3');
  const [postingDate, setPostingDate] = useState('2026-11-20');
  const [ownTimbradoNumber, setOwnTimbradoNumber] = useState('');
  const [voucherNumber, setVoucherNumber] = useState('');
  const [itemCode, setItemCode] = useState('');
  const [description, setDescription] = useState('Acopio de materia prima agrícola / mano de obra ocasional');
  const [quantity, setQuantity] = useState('1');
  const [unitPricePyg, setUnitPricePyg] = useState('1000000');
  const [remarks, setRemarks] = useState('');

  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({
    error: null,
    ok: null,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, afRes] = await Promise.all([
        mod06FetchJson<Mod06OverviewData>('/api/v1/purchasing/overview'),
        mod06FetchJson<{ autofacturas: Array<Record<string, unknown>> }>(
          '/api/v1/purchasing/autofacturas'
        ),
      ]);
      setOverview(ov);
      setAutofacturas(afRes.autofacturas);
      if (ov.items.length > 0 && !itemCode) {
        setItemCode(ov.items[0].itemCode);
      }
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'No se pudieron cargar las Autofacturas.',
        ok: null,
      });
    } finally {
      setLoading(false);
    }
  }, [itemCode]);

  useEffect(() => {
    void load();
  }, [load]);

  const grossEstimate = Math.max(0, Number(quantity || 0) * Number(unitPricePyg || 0));
  const preview = computeParaguayAutofactura2026({
    grossAmountPyg: Number.isFinite(grossEstimate) ? grossEstimate : 0,
    regime,
  });

  const submit = async (ev: React.FormEvent) => {
    mod06StopSubmit(ev);
    setNotice({ error: null, ok: null });
    setSubmitting(true);
    try {
      const res = await mod06FetchJson<{
        docNum: number;
        voucherNumber: string;
        timbradoNumber: string;
        grossAmountLc: string;
        ireWithholdingLc: string;
        netPayableLc: string;
      }>('/api/v1/purchasing/autofacturas', {
        method: 'POST',
        body: JSON.stringify({
          sellerName,
          sellerCi,
          sellerDocType: 'CI',
          sellerAddress,
          regime,
          postingDate,
          ownTimbradoNumber: ownTimbradoNumber.trim() || null,
          voucherNumber: voucherNumber.trim() || null,
          remarks: remarks.trim() || null,
          lines: [
            {
              itemCode: itemCode || null,
              description,
              quantity,
              unitPricePyg,
            },
          ],
        }),
      });
      setNotice({
        error: null,
        ok: `Autofactura AFE ${res.voucherNumber} (Timbrado ${res.timbradoNumber}) contabilizada. Bruto Gs. ${fmtPyg(res.grossAmountLc)} · Retención IRE Gs. ${fmtPyg(res.ireWithholdingLc)} · Neto a pagar Gs. ${fmtPyg(res.netPayableLc)}.`,
      });
      setSellerName('');
      setSellerCi('');
      setVoucherNumber('');
      setRemarks('');
      await load();
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error al emitir Autofactura DNIT.',
        ok: null,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[18px] font-bold text-[var(--studio-ink)]">
            Emisión de Autofacturas DNIT y Retención IRE
          </h2>
          <p className="text-[12.5px] text-[var(--studio-muted)]">
            Documentación de compras a personas físicas no contribuyentes (solo CI) con timbrado propio AFE, retención IRE 3,0% o 4,5% (Ley N.° 6.380/2019) y asiento automático en Libro Compras RG 90 (código 101).
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className={MOD06_BTN_SECONDARY}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Actualizar</span>
        </button>
      </div>

      <Mod06Notice error={notice.error} ok={notice.ok} />

      <form
        onSubmit={submit}
        className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-4"
      >
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Nombre completo del vendedor</span>
            <input
              value={sellerName}
              onChange={(e) => setSellerName(e.target.value)}
              placeholder="Ej. Ramón Benítez"
              className={MOD06_INPUT}
              required
            />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Cédula de Identidad (sin guion ni RUC)</span>
            <input
              value={sellerCi}
              onChange={(e) => setSellerCi(e.target.value)}
              placeholder="Ej. 3456789"
              className={`${MOD06_INPUT} font-mono tabular-nums`}
              required
            />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Domicilio vendedor</span>
            <input
              value={sellerAddress}
              onChange={(e) => setSellerAddress(e.target.value)}
              placeholder="Localidad / Compañía / Dirección"
              className={MOD06_INPUT}
            />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Fecha de emisión</span>
            <input
              type="date"
              value={postingDate}
              onChange={(e) => setPostingDate(e.target.value)}
              className={`${MOD06_INPUT} tabular-nums`}
              required
            />
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Régimen Retención IRE (Ley 6.380/2019)</span>
            <select
              value={regime}
              onChange={(e) => setRegime(e.target.value as PyAutofacturaRegime)}
              className={MOD06_INPUT}
            >
              {(Object.keys(PY_AUTOFACTURA_REGIMES) as PyAutofacturaRegime[]).map((key) => (
                <option key={key} value={key}>
                  {PY_AUTOFACTURA_REGIMES[key].label}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Timbrado propio AFE (8 dígitos, opcional si ya existe en Adm.)</span>
            <input
              value={ownTimbradoNumber}
              onChange={(e) => setOwnTimbradoNumber(e.target.value)}
              placeholder="Auto desde Administración o 8 dígitos"
              maxLength={8}
              className={`${MOD06_INPUT} font-mono tabular-nums`}
            />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>N.° Comprobante AFE (EEE-PPP-NNNNNNN)</span>
            <input
              value={voucherNumber}
              onChange={(e) => setVoucherNumber(e.target.value)}
              placeholder="Auto-numerado o 001-001-0000001"
              className={`${MOD06_INPUT} font-mono tabular-nums`}
            />
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Artículo inventario (opcional)</span>
            <select
              value={itemCode}
              onChange={(e) => setItemCode(e.target.value)}
              className={MOD06_INPUT}
            >
              <option value="">Compra sin SKU (Gasto directo)</option>
              {(overview?.items ?? []).map((it) => (
                <option key={it.itemId} value={it.itemCode}>
                  {it.itemCode} — {it.name}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Descripción bien o servicio</span>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className={MOD06_INPUT}
              required
            />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Cantidad</span>
            <input
              type="number"
              step="0.01"
              min="0.01"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className={`${MOD06_INPUT} tabular-nums`}
              required
            />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Precio Unitario (PYG Exento IVA)</span>
            <input
              type="number"
              step="1"
              min="1"
              value={unitPricePyg}
              onChange={(e) => setUnitPricePyg(e.target.value)}
              className={`${MOD06_INPUT} tabular-nums`}
              required
            />
          </label>
        </div>

        <div className="rounded-[10px] studio-elevated p-3 border border-[var(--studio-border)] grid grid-cols-2 md:grid-cols-4 gap-3 text-[12px]">
          <div>
            <div className="text-[var(--studio-muted)]">Total Bruto AFE</div>
            <div className="font-bold text-[14px] tabular-nums text-[var(--studio-ink)]">
              Gs. {fmtPyg(preview.grossAmountPyg)}
            </div>
          </div>
          <div>
            <div className="text-[var(--studio-muted)]">Renta Neta Presunta</div>
            <div className="font-bold text-[14px] tabular-nums text-[var(--studio-ink)]">
              Gs. {fmtPyg(preview.presumedNetBasePyg)}
            </div>
          </div>
          <div>
            <div className="text-[var(--studio-muted)]">
              Retención IRE ({preview.ireWithholdingRatePct}%)
            </div>
            <div className="font-bold text-[14px] tabular-nums text-[#556D10] dark:text-[#CBE766]">
              Gs. {fmtPyg(preview.ireWithholdingPyg)}
            </div>
          </div>
          <div>
            <div className="text-[var(--studio-muted)]">Neto a Pagar al Vendedor</div>
            <div className="font-bold text-[14px] tabular-nums text-[var(--studio-ink)]">
              Gs. {fmtPyg(preview.netPayableToSellerPyg)}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <input
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            placeholder="Observaciones adicionales (opcional)"
            aria-label="Observaciones adicionales de Autofactura"
            className={`${MOD06_INPUT} max-w-md`}
          />
          <button
            type="submit"
            disabled={submitting}
            className={MOD06_BTN_PRIMARY}
          >
            <PlusCircle className="w-4 h-4" />
            <span>{submitting ? 'Contabilizando AFE...' : 'Emitir y Contabilizar Autofactura'}</span>
          </button>
        </div>
      </form>

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] overflow-x-auto space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-[15px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
            <FileText className="w-4 h-4 text-[#6E8B14]" />
            <span>Autofacturas Emitidas (RG 90 Tipo 101)</span>
          </h3>
          <span className="text-[12px] text-[var(--studio-muted)] tabular-nums">
            {autofacturas.length} registros
          </span>
        </div>
        <table className="w-full text-[12px]">
          <thead>
            <tr className="text-left text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
              <th className="py-2 pr-3">Comprobante AFE</th>
              <th className="py-2 pr-3">Timbrado</th>
              <th className="py-2 pr-3">Fecha</th>
              <th className="py-2 pr-3">Vendedor / CI</th>
              <th className="py-2 pr-3">Régimen IRE</th>
              <th className="py-2 pr-3 text-right">Bruto PYG</th>
              <th className="py-2 pr-3 text-right">Ret. IRE</th>
              <th className="py-2 text-right">Neto PYG</th>
            </tr>
          </thead>
          <tbody>
            {autofacturas.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-6 text-center text-[var(--studio-muted)]">
                  Aún no se registraron Autofacturas AFE en esta empresa.
                </td>
              </tr>
            ) : (
              autofacturas.map((af) => (
                <tr
                  key={String(af.doc_entry)}
                  className="border-b border-[var(--studio-border)]/50"
                >
                  <td className="py-2 pr-3 font-mono font-bold tabular-nums">
                    {String(af.bp_ref_num ?? `AFE-${af.doc_num}`)}
                  </td>
                  <td className="py-2 pr-3 font-mono tabular-nums">
                    {String(af.vendor_timbrado ?? '-')}
                  </td>
                  <td className="py-2 pr-3 tabular-nums">{String(af.posting_date)}</td>
                  <td className="py-2 pr-3">
                    <span className="font-semibold">{String(af.bp_name)}</span>{' '}
                    <span className="font-mono text-[11px] text-[var(--studio-muted)]">
                      CI {String(af.autofactura_seller_ci ?? '-')}
                    </span>
                  </td>
                  <td className="py-2 pr-3">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#ECF4CE] dark:bg-[#B4D927]/15 text-[#243016] dark:text-[#CBE766] text-[11px] font-semibold">
                      <CheckCircle2 className="w-3 h-3" />
                      {String(af.autofactura_regime ?? 'AFE')}
                    </span>
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">
                    Gs. {fmtPyg(String(af.doc_total_lc))}
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">
                    Gs. {fmtPyg(String(af.wht_total_lc))}
                  </td>
                  <td className="py-2 text-right tabular-nums font-bold">
                    Gs. {fmtPyg(String(af.net_payable_lc))}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}

export function Mod06CustomsClearancePanel({
  overview,
  grpos,
  onPosted,
}: {
  overview: Mod06OverviewData | null;
  grpos: Array<Record<string, unknown>>;
  onPosted: () => Promise<void>;
}) {
  const [clearances, setClearances] = useState<Array<Record<string, unknown>>>([]);
  const [selectedGrpoEntry, setSelectedGrpoEntry] = useState('');
  const [sofiaDispatchNumber, setSofiaDispatchNumber] = useState('26001IC04000125A');
  const [customsOffice, setCustomsOffice] = useState('Aduana Central / Asunción (SOFIA)');
  const [postingDate, setPostingDate] = useState('2026-11-20');
  const [exchangeRate, setExchangeRate] = useState('7850');
  const [fobUsd, setFobUsd] = useState('5000');
  const [freightUsd, setFreightUsd] = useState('450');
  const [insuranceUsd, setInsuranceUsd] = useState('75');
  const [tariffRatePct, setTariffRatePct] = useState('12');
  const [valuationFeePct, setValuationFeePct] = useState('0.5');
  const [consularFeeUsd, setConsularFeeUsd] = useState('40');
  const [localBrokerAndPortPyg, setLocalBrokerAndPortPyg] = useState('1200000');
  const [vatRatePct, setVatRatePct] = useState<10 | 5 | 0>(10);
  const [applyIreAdvance, setApplyIreAdvance] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({
    error: null,
    ok: null,
  });

  const activeGrpo = selectedGrpoEntry || (grpos[0] ? String(grpos[0].doc_entry) : '');

  const loadClearances = useCallback(async () => {
    try {
      const res = await mod06FetchJson<{ clearances: Array<Record<string, unknown>> }>(
        '/api/v1/purchasing/customs-clearances'
      );
      setClearances(res.clearances);
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'No se pudieron cargar los despachos SOFIA.',
        ok: null,
      });
    }
  }, []);

  useEffect(() => {
    void loadClearances();
  }, [loadClearances]);

  const calc = computeParaguayImportClearance2026({
    fobUsd: Number(fobUsd || 0),
    freightUsd: Number(freightUsd || 0),
    insuranceUsd: Number(insuranceUsd || 0),
    customsExchangeRatePyg: Number(exchangeRate || 1),
    tariffRatePct: Number(tariffRatePct || 0),
    valuationFeePct: Number(valuationFeePct || 0),
    consularFeeUsd: Number(consularFeeUsd || 0),
    indiRateOnConsularPct: 7,
    localBrokerAndPortPyg: Number(localBrokerAndPortPyg || 0),
    vatRatePct,
    applyIreAdvance,
  });

  const submitClearance = async (ev: React.FormEvent) => {
    mod06StopSubmit(ev);
    setNotice({ error: null, ok: null });
    setSubmitting(true);
    try {
      const g = grpos.find((x) => String(x.doc_entry) === activeGrpo);
      const baseLines = ((g?.lines as Array<Record<string, unknown>>) ?? []).map((l) => ({
        baseObjType: 20,
        baseDocEntry: Number(activeGrpo),
        baseLineNum: Number(l.line_num),
        customsRatePct: tariffRatePct,
        weightTotal: String(l.weight_total ?? '100'),
        volumeTotal: String(l.volume_total ?? '2'),
      }));
      const res = await mod06FetchJson<{
        docNum?: number;
        sofiaDispatchNumber?: string;
        customsTaxJeId?: number | null;
        clearance?: { totalCapitalizableLandedPyg?: number; totalCustomsTaxesPayablePyg?: number };
      }>('/api/v1/purchasing/customs-clearances', {
        method: 'POST',
        body: JSON.stringify({
          bpId: g ? Number(g.bp_id) : overview?.vendors[0]?.bpId,
          sofiaDispatchNumber,
          customsOffice,
          postingDate,
          customsExchangeRatePyg: exchangeRate,
          fobUsd,
          freightUsd,
          insuranceUsd,
          tariffRatePct,
          valuationFeePct,
          consularFeeUsd,
          indiRateOnConsularPct: 7,
          localBrokerAndPortPyg,
          vatRatePct,
          applyIreAdvance,
          simulate: false,
          baseLines,
        }),
      });
      setNotice({
        error: null,
        ok: `Despacho SOFIA ${res.sofiaDispatchNumber ?? sofiaDispatchNumber} contabilizado (LC #${res.docNum}, Asiento Tributos DNA #${res.customsTaxJeId ?? '-'}, RG 90 Tipo 103).`,
      });
      await Promise.all([loadClearances(), onPosted()]);
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error registrando Despacho SOFIA/DNA.',
        ok: null,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <Mod06Notice error={notice.error} ok={notice.ok} />

      <form
        onSubmit={submitClearance}
        className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[15px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
            <Globe className="w-4 h-4 text-[#6E8B14]" />
            <span>Liquidación Despacho Aduanero DNA / SOFIA</span>
          </h3>
          <span className="text-[11.5px] font-mono text-[var(--studio-muted)]">
            RG 90 Compras · Código 103
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Recepción Base de Importación</span>
            <select
              value={activeGrpo}
              onChange={(e) => setSelectedGrpoEntry(e.target.value)}
              className={MOD06_INPUT}
            >
              {grpos.map((g) => (
                <option key={String(g.doc_entry)} value={String(g.doc_entry)}>
                  REC-{String(g.doc_num)} — {String(g.bp_name)}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>N.° Despacho SOFIA (16 díg. + Letra)</span>
            <input
              value={sofiaDispatchNumber}
              onChange={(e) => setSofiaDispatchNumber(e.target.value.toUpperCase())}
              className={`${MOD06_INPUT} font-mono uppercase`}
              required
            />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Aduana de Despacho (DNA)</span>
            <input
              value={customsOffice}
              onChange={(e) => setCustomsOffice(e.target.value)}
              className={MOD06_INPUT}
            />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Fecha Liquidación</span>
            <input
              type="date"
              value={postingDate}
              onChange={(e) => setPostingDate(e.target.value)}
              className={`${MOD06_INPUT} tabular-nums`}
              required
            />
          </label>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <label className="space-y-1 text-[12px] font-semibold">
            <span>FOB (USD)</span>
            <input type="number" step="0.01" value={fobUsd} onChange={(e) => setFobUsd(e.target.value)} className={`${MOD06_INPUT} tabular-nums`} />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Flete Int. (USD)</span>
            <input type="number" step="0.01" value={freightUsd} onChange={(e) => setFreightUsd(e.target.value)} className={`${MOD06_INPUT} tabular-nums`} />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Seguro Int. (USD)</span>
            <input type="number" step="0.01" value={insuranceUsd} onChange={(e) => setInsuranceUsd(e.target.value)} className={`${MOD06_INPUT} tabular-nums`} />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>TC Aduana (PYG/USD)</span>
            <input type="number" step="1" value={exchangeRate} onChange={(e) => setExchangeRate(e.target.value)} className={`${MOD06_INPUT} tabular-nums`} />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Arancel NCM (%)</span>
            <input type="number" step="0.1" value={tariffRatePct} onChange={(e) => setTariffRatePct(e.target.value)} className={`${MOD06_INPUT} tabular-nums`} />
          </label>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 items-end">
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Tasa Valoración DNA (%)</span>
            <input type="number" step="0.1" value={valuationFeePct} onChange={(e) => setValuationFeePct(e.target.value)} className={`${MOD06_INPUT} tabular-nums`} />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Consular + INDI 7% (USD)</span>
            <input type="number" step="0.01" value={consularFeeUsd} onChange={(e) => setConsularFeeUsd(e.target.value)} className={`${MOD06_INPUT} tabular-nums`} />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Honorarios / Puerto (PYG)</span>
            <input type="number" step="1" value={localBrokerAndPortPyg} onChange={(e) => setLocalBrokerAndPortPyg(e.target.value)} className={`${MOD06_INPUT} tabular-nums`} />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>IVA Importación DNA</span>
            <select value={String(vatRatePct)} onChange={(e) => setVatRatePct(Number(e.target.value) as 10 | 5 | 0)} className={MOD06_INPUT}>
              <option value="10">IVA 10% (General)</option>
              <option value="5">IVA 5% (Canasta/Bienes Cap.)</option>
              <option value="0">Exento / Régimen Especial</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-[12px] font-semibold pb-2 cursor-pointer">
            <input type="checkbox" checked={applyIreAdvance} onChange={(e) => setApplyIreAdvance(e.target.checked)} />
            <span>Anticipo IRE 0,4%</span>
          </label>
        </div>

        <div className="rounded-[10px] studio-elevated p-3 border border-[var(--studio-border)] grid grid-cols-2 md:grid-cols-5 gap-3 text-[12px]">
          <div>
            <div className="text-[var(--studio-muted)]">Valor CIF Aduana</div>
            <div className="font-bold tabular-nums">USD {calc.cifUsd.toFixed(2)}</div>
            <div className="text-[11px] tabular-nums text-[var(--studio-muted)]">Gs. {fmtPyg(calc.cifPyg)}</div>
          </div>
          <div>
            <div className="text-[var(--studio-muted)]">Gravamen + Valoración + INDI</div>
            <div className="font-bold tabular-nums">
              Gs. {fmtPyg(calc.customsDutyPyg + calc.valuationFeePyg + calc.consularFeePyg + calc.indiFeePyg)}
            </div>
          </div>
          <div>
            <div className="text-[var(--studio-muted)]">IVA Importación ({vatRatePct}%)</div>
            <div className="font-bold tabular-nums text-[#556D10] dark:text-[#CBE766]">
              Gs. {fmtPyg(calc.importVatPyg)}
            </div>
          </div>
          <div>
            <div className="text-[var(--studio-muted)]">Anticipo IRE (0,4%)</div>
            <div className="font-bold tabular-nums">Gs. {fmtPyg(calc.ireAdvancePyg)}</div>
          </div>
          <div>
            <div className="text-[var(--studio-muted)]">Total Capitalizable Costo</div>
            <div className="font-bold tabular-nums text-[var(--studio-ink)]">
              Gs. {fmtPyg(calc.totalCapitalizableLandedPyg)}
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={submitting || !activeGrpo} className={MOD06_BTN_PRIMARY}>
            <Ship className="w-4 h-4" />
            <span>{submitting ? 'Contabilizando Despacho...' : 'Contabilizar Despacho SOFIA/DNA'}</span>
          </button>
        </div>
      </form>

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] overflow-x-auto space-y-2">
        <h3 className="text-[15px] font-bold text-[var(--studio-ink)]">Despachos de Importación SOFIA Registrados</h3>
        <table className="w-full text-[12px]">
          <thead>
            <tr className="text-left text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
              <th className="py-2 pr-3">Despacho SOFIA</th>
              <th className="py-2 pr-3">Aduana</th>
              <th className="py-2 pr-3">Fecha</th>
              <th className="py-2 pr-3 text-right">CIF USD</th>
              <th className="py-2 pr-3 text-right">CIF PYG</th>
              <th className="py-2 pr-3 text-right">IVA Imp.</th>
              <th className="py-2 text-right">Anticipo IRE</th>
            </tr>
          </thead>
          <tbody>
            {clearances.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-5 text-center text-[var(--studio-muted)]">
                  Sin despachos de importación registrados aún.
                </td>
              </tr>
            ) : (
              clearances.map((c) => (
                <tr key={String(c.doc_entry)} className="border-b border-[var(--studio-border)]/50">
                  <td className="py-2 pr-3 font-mono font-bold">{String(c.sofia_dispatch_number ?? '-')}</td>
                  <td className="py-2 pr-3">{String(c.customs_office ?? '-')}</td>
                  <td className="py-2 pr-3 tabular-nums">{String(c.posting_date)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">USD {Number(c.cif_usd ?? 0).toFixed(2)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">Gs. {fmtPyg(String(c.cif_lc ?? 0))}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">
                    Gs. {fmtPyg(Number(c.import_vat_10_lc ?? 0) + Number(c.import_vat_5_lc ?? 0))}
                  </td>
                  <td className="py-2 text-right tabular-nums font-bold">Gs. {fmtPyg(String(c.ire_advance_lc ?? 0))}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}
