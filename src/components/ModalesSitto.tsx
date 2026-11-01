'use client';

import React, { useState } from 'react';
import { SittoIcon } from '@/components/brand/SittoIcon';
import { SittoCelda } from '@/components/brand/SittoLogo';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';
import {
  ORDEN_TIPOS,
  ORDEN_ZONAS,
  PRIORIDADES,
  RECURSOS_NUBE,
  TIPOS,
  UBICACIONES_AFUERA_AMU,
  UBICACIONES_CAMARA_PKC,
  ZONAS,
} from '@/data/sitto-catalog';
import {
  calcularTelemetria,
  generarPalletRoche,
  analizarUbicacionWMS,
} from '@/lib/ops-logic';
import { PrioridadTarea, TipoOperacion, ZonaId } from '@/types/sitto-ops';

// ============================================================================
// 1. MODAL: CARGAR NUEVO DOCUMENTO IMPRESO DESDE WMS (MANILA / LIZ)
// ============================================================================

export function ModalNuevaTarea({
  abierto,
  onClose,
}: {
  abierto: boolean;
  onClose: () => void;
}) {
  const { miembros, crearTarea } = useSittoOpsStore();

  const [codigo, setCodigo] = useState('Remito #522');
  const [cliente, setCliente] = useState('Roche Diagnostics');
  const [titulo, setTitulo] = useState('');
  const [tipo, setTipo] = useState<TipoOperacion>('INBOUND_RECEPCION');
  const [zona, setZona] = useState<ZonaId>('RECEPCION_INBOUND');
  const [prioridad, setPrioridad] = useState<PrioridadTarea>('CADENA_FRIO_CRITICA');
  const [nroPallet, setNroPallet] = useState('ROCH0126');
  const [ubicacion, setUbicacion] = useState('PKC-001-065-004');
  const [bultos, setBultos] = useState(12);
  const [asignadoAIds, setAsignadoAIds] = useState<string[]>(['usr-bruno']);
  const [requierePackaging, setRequierePackaging] = useState(true);
  const [iniciarAhora, setIniciarAhora] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sectorUbi, setSectorUbi] = useState<'AMU' | 'PKC'>('PKC');

  if (!abierto) return null;

  const operadores = miembros.filter((m) => m.rol === 'OPERADOR_ROCHE');

  const aplicarPrefijoDoc = (prefijo: string) => {
    const soloNumero = codigo
      .replace(/^(Remito|Packing List|Picking|Legajo)\s*#?\s*/i, '')
      .trim();
    setCodigo(`${prefijo}${soloNumero || ''}`);
  };

  const palletsSugeridos = ['ROCH0118', 'ROCH0119', 'ROCH0120', 'ROCH0126'];

  const handleTipo = (nuevoTipo: TipoOperacion) => {
    setTipo(nuevoTipo);
    const nuevaZona = TIPOS[nuevoTipo].zonaSugerida;
    setZona(nuevaZona);
    const esCamara = nuevaZona === 'CAMARA_FRIO';
    setSectorUbi(esCamara ? 'PKC' : 'AMU');
    setUbicacion(
      esCamara ? UBICACIONES_CAMARA_PKC[1] : UBICACIONES_AFUERA_AMU[1]
    );
    if (
      nuevoTipo === 'INBOUND_RECEPCION' ||
      nuevoTipo === 'UBICACION_PALLET' ||
      nuevoTipo === 'ETIQUETADO_PACKAGING'
    ) {
      setRequierePackaging(true);
    }
  };

  const toggleOp = (id: string) => {
    setAsignadoAIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const infoUbi = analizarUbicacionWMS(ubicacion);
    if (!infoUbi.paridadValida) {
      setError(`Error de ubicación WMS: ${infoUbi.detalleParidad}`);
      return;
    }

    const res = crearTarea({
      codigoDocumentoFisico: codigo,
      cliente,
      titulo: titulo.trim() || `${cliente} - ${TIPOS[tipo].corto} (${bultos} bultos)`,
      tipo,
      zona,
      prioridad,
      asignadoAIds,
      requierePackaging,
      nroPalletAsignado: nroPallet.toUpperCase(),
      ubicacionAsignada: ubicacion,
      cantidadCajasBultos: bultos,
      iniciarAhora,
    });
    if (!res.ok) {
      setError(res.error || 'Revisá el código del documento físico.');
      return;
    }
    setError(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0E1210]/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-legajo-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg max-h-[88dvh] sm:max-h-[90vh] rounded-t-[20px] sm:rounded-[16px] bg-white shadow-pop flex flex-col overflow-hidden animate-fade-up border border-[#E4E2DD]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 px-5 pt-4 pb-3.5 border-b border-[#E4E2DD] flex items-center justify-between gap-3 bg-white">
          <div>
            <h2
              id="modal-legajo-title"
              className="text-[19px] sm:text-[22px] font-bold text-tinta tracking-tight"
            >
              Nueva tarea
            </h2>
            <p className="text-[12px] text-stone-600 mt-0.5">
              Asigná remitos, legajos de recepción o picking al equipo.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="w-9 h-9 rounded-[8px] bg-[#EFECE6] hover:bg-[#E4E2DD] text-stone-600 hover:text-tinta flex items-center justify-center cursor-pointer shrink-0"
          >
            <SittoIcon name="cerrar" className="w-4 h-4" />
          </button>
        </div>

        <form
          id="form-nueva-tarea"
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto overscroll-contain px-5 py-4 space-y-4 text-[13px]"
        >
          {error && (
            <div className="p-3.5 rounded-[10px] bg-[#FEE4E2] border border-[#FDA29B] text-[#B42318] text-[13px] font-semibold">
              {error}
            </div>
          )}
          {/* Cuenta / Cliente */}
          <div>
            <span className="block text-[11px] font-semibold text-stone-600 mb-1.5">
              ¿Para qué cliente es?
            </span>
            <div className="grid grid-cols-2 gap-2">
              {['Roche Diagnostics', 'Cuenta ATL Farma'].map((c) => {
                const sel = cliente === c;
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCliente(c)}
                    className={`min-h-[40px] px-3 rounded-[9px] text-[13px] font-semibold transition-colors cursor-pointer border ${
                      sel
                        ? 'bg-[#0E1210] text-white border-[#0E1210]'
                        : 'bg-[#EFECE6] text-stone-700 border-[#E4E2DD] hover:bg-[#E4E2DD]'
                    }`}
                  >
                    {c}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Documento impreso con Asistente Rápido de Papel a Digital */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label
                htmlFor="input-doc-fisico"
                className="block text-[11px] font-semibold text-stone-600"
              >
                Número de remito, pedido o documento
              </label>
              <span className="text-[10px] text-stone-500 font-medium">
                Tipo de comprobante:
              </span>
            </div>

            {/* Chips de tipo de documento */}
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: 'Remito #', prefix: 'Remito #' },
                { label: 'Packing List #', prefix: 'Packing List #' },
                { label: 'Picking #', prefix: 'Picking #' },
                { label: 'Legajo #', prefix: 'Legajo #' },
              ].map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => aplicarPrefijoDoc(p.prefix)}
                  className="px-2.5 py-1 rounded-[6px] bg-[#EFECE6] hover:bg-[#E4E2DD] border border-[#E4E2DD] text-[11px] font-semibold text-tinta transition-colors cursor-pointer"
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="sm:col-span-2">
                <input
                  id="input-doc-fisico"
                  type="text"
                  required
                  value={codigo}
                  onChange={(e) => setCodigo(e.target.value)}
                  placeholder="Ej. Remito #522"
                  className="w-full min-h-[42px] px-3.5 rounded-[10px] bg-white border border-[#E4E2DD] hover:border-[#CFCBC2] text-[15px] font-bold text-tinta focus:outline-none focus:border-[#6E8B14]"
                />
              </div>

              <div>
                <input
                  id="input-bultos-modal"
                  type="number"
                  min={1}
                  value={bultos}
                  onChange={(e) => setBultos(Math.max(1, Number(e.target.value)))}
                  placeholder="Bultos"
                  className="w-full min-h-[42px] px-3.5 rounded-[10px] bg-white border border-[#E4E2DD] hover:border-[#CFCBC2] text-[15px] font-bold text-tinta focus:outline-none focus:border-[#6E8B14]"
                />
                <span className="text-[10px] text-stone-500 block mt-0.5">
                  Cantidad de bultos o cajas
                </span>
              </div>
            </div>
          </div>

          {/* Asistente Intuitivo de Pallet ROCHXXXX y Ubicación WMS */}
          <div className="p-3.5 rounded-[12px] bg-[#EFECE6] border border-[#E4E2DD] space-y-3">
            {/* Pallet ROCHXXXX */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="input-pallet-roch"
                  className="block text-[11px] font-semibold text-tinta"
                >
                  Número o código de pallet
                </label>
                <span className="text-[10px] text-stone-500 font-sans">
                  Sugerencias:
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                {palletsSugeridos.map((pal) => (
                  <button
                    key={pal}
                    type="button"
                    onClick={() => setNroPallet(pal)}
                    className={`px-2 py-0.5 rounded-[5px] font-sans tabular-nums text-[11px] font-semibold border transition-colors cursor-pointer ${
                      nroPallet === pal
                        ? 'bg-[#0E1210] text-white border-[#0E1210]'
                        : 'bg-white text-tinta border-[#E4E2DD] hover:bg-[#EFECE6]'
                    }`}
                  >
                    {pal}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setNroPallet(generarPalletRoche())}
                  className="px-2.5 py-0.5 rounded-[5px] bg-[#6E8B14] text-white text-[11px] font-semibold hover:bg-[#556D10] transition-colors cursor-pointer shrink-0"
                >
                  + Generar código
                </button>
              </div>

              <input
                id="input-pallet-roch"
                type="text"
                value={nroPallet}
                onChange={(e) => setNroPallet(e.target.value.toUpperCase())}
                placeholder="ROCH0126"
                className="w-full min-h-[40px] px-3 rounded-[8px] bg-white border border-[#E4E2DD] hover:border-[#CFCBC2] font-sans tabular-nums text-[14px] font-bold text-tinta focus:outline-none focus:border-[#6E8B14]"
              />
            </div>

            {/* Ubicación (Afuera AMU Impar vs Adentro PKC Par) */}
            <div className="pt-2 border-t border-[#E4E2DD] space-y-2">
              <div className="flex items-center justify-between">
                <span className="block text-[11px] font-semibold text-tinta">
                  Lugar de guardado
                </span>
                <span className="text-[10px] text-stone-600 font-medium">
                  {sectorUbi === 'AMU' ? 'Almacén Seco' : 'Cámara de Frío (2° a 8°C)'}
                </span>
              </div>

              {/* Selector de Sector en 2 Tabs */}
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-[9px] bg-white border border-[#E4E2DD]">
                <button
                  type="button"
                  onClick={() => {
                    setSectorUbi('AMU');
                    setUbicacion(UBICACIONES_AFUERA_AMU[0]);
                  }}
                  className={`min-h-[34px] px-2.5 rounded-[7px] text-[11px] font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                    sectorUbi === 'AMU'
                      ? 'bg-[#0E1210] text-white'
                      : 'text-stone-600 hover:text-tinta'
                  }`}
                >
                  <SittoIcon name="caja" className="w-3.5 h-3.5" />
                  <span>Almacén Seco</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSectorUbi('PKC');
                    setUbicacion(UBICACIONES_CAMARA_PKC[0]);
                  }}
                  className={`min-h-[34px] px-2.5 rounded-[7px] text-[11px] font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                    sectorUbi === 'PKC'
                      ? 'bg-[#6E8B14] text-white'
                      : 'text-stone-600 hover:text-tinta'
                  }`}
                >
                  <SittoIcon name="clima" className="w-3.5 h-3.5" />
                  <span>Cámara de Frío</span>
                </button>
              </div>

              {/* Píldoras de posiciones disponibles para tocar en 1 click */}
              <div className="flex flex-wrap gap-1.5">
                {(sectorUbi === 'AMU' ? UBICACIONES_AFUERA_AMU : UBICACIONES_CAMARA_PKC).map((ub) => (
                  <button
                    key={ub}
                    type="button"
                    onClick={() => setUbicacion(ub)}
                    className={`px-2.5 py-1 rounded-[6px] font-sans tabular-nums text-[11px] font-bold border transition-colors cursor-pointer ${
                      ubicacion === ub
                        ? 'bg-[#0E1210] text-white border-[#0E1210]'
                        : 'bg-white text-tinta border-[#E4E2DD] hover:border-[#CFCBC2]'
                    }`}
                  >
                    {ub}
                  </button>
                ))}
              </div>

              {/* Selector completo con chevron SVG centrado */}
              <div className="relative inline-flex items-center w-full">
                <select
                  id="select-ubicacion-wms"
                  value={ubicacion}
                  onChange={(e) => setUbicacion(e.target.value)}
                  className="appearance-none w-full min-h-[38px] pl-3 pr-8 rounded-[8px] bg-white border border-[#E4E2DD] hover:border-[#CFCBC2] font-sans tabular-nums text-[12px] font-bold text-tinta cursor-pointer focus:outline-none focus:border-[#6E8B14]"
                >
                  <optgroup label="Almacén Seco (AMU)">
                    {UBICACIONES_AFUERA_AMU.map((ub) => (
                      <option key={ub} value={ub}>
                        {ub} (Almacén Seco)
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Cámara de Frío (PKC 2°C a 8°C)">
                    {UBICACIONES_CAMARA_PKC.map((ub) => (
                      <option key={ub} value={ub}>
                        {ub} (Cámara Frío)
                      </option>
                    ))}
                  </optgroup>
                </select>
                <SittoIcon
                  name="abajo"
                  className="w-3.5 h-3.5 text-stone-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                />
              </div>

              {/* Validación activa de paridad WMS (Poka-Yoke) */}
              {(() => {
                const info = analizarUbicacionWMS(ubicacion);
                return (
                  <div
                    className={`p-2 rounded-[8px] border text-[11px] font-semibold flex items-center justify-between gap-2 transition-colors ${
                      info.paridadValida
                        ? 'bg-[#F7FAEB] border-[#D8E99D] text-[#243016]'
                        : 'bg-[#FEF3F2] border-[#FDA29B] text-[#B42318]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <SittoIcon
                        name={info.paridadValida ? 'confirmar' : 'alerta'}
                        className={`w-3.5 h-3.5 shrink-0 ${
                          info.paridadValida ? 'text-[#6E8B14]' : 'text-[#B42318]'
                        }`}
                      />
                      <span className="truncate">{info.detalleParidad}</span>
                    </div>
                    <span className="font-sans text-[10px] uppercase font-bold shrink-0">
                      {info.etiquetaSector}
                    </span>
                  </div>
                );
              })()}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="select-tipo"
                className="block text-[11px] font-semibold text-stone-600 mb-1"
              >
                ¿Qué hay que hacer?
              </label>
              <div className="relative inline-flex items-center w-full">
                <select
                  id="select-tipo"
                  value={tipo}
                  onChange={(e) => handleTipo(e.target.value as TipoOperacion)}
                  className="appearance-none w-full min-h-[42px] pl-3 pr-8 rounded-[10px] bg-white border border-[#E4E2DD] hover:border-[#CFCBC2] font-semibold text-tinta cursor-pointer focus:outline-none focus:border-[#6E8B14]"
                >
                  {ORDEN_TIPOS.map((tKey) => (
                    <option key={tKey} value={tKey}>
                      {TIPOS[tKey].etapaNumero}. {TIPOS[tKey].corto}
                    </option>
                  ))}
                </select>
                <SittoIcon
                  name="abajo"
                  className="w-3.5 h-3.5 text-stone-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="select-zona"
                className="block text-[11px] font-semibold text-stone-600 mb-1"
              >
                ¿En qué sector se realiza?
              </label>
              <div className="relative inline-flex items-center w-full">
                <select
                  id="select-zona"
                  value={zona}
                  onChange={(e) => setZona(e.target.value as ZonaId)}
                  className="appearance-none w-full min-h-[42px] pl-3 pr-8 rounded-[10px] bg-white border border-[#E4E2DD] hover:border-[#CFCBC2] font-semibold text-tinta cursor-pointer focus:outline-none focus:border-[#6E8B14]"
                >
                  {ORDEN_ZONAS.map((zKey) => (
                    <option key={zKey} value={zKey}>
                      {ZONAS[zKey].nombre}
                    </option>
                  ))}
                </select>
                <SittoIcon
                  name="abajo"
                  className="w-3.5 h-3.5 text-stone-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                />
              </div>
            </div>
          </div>

          {/* Operadores asignados */}
          <div>
            <span className="block text-[11px] font-semibold text-stone-600 mb-1.5">
              ¿A quién se lo asignamos?
            </span>
            <div className="flex flex-wrap gap-1.5">
              {operadores.map((op) => {
                const sel = asignadoAIds.includes(op.id);
                return (
                  <button
                    key={op.id}
                    type="button"
                    onClick={() => toggleOp(op.id)}
                    className={`min-h-[36px] px-3 rounded-[8px] text-[12px] font-semibold transition-colors cursor-pointer border ${
                      sel
                        ? 'bg-[#0E1210] text-white border-[#0E1210]'
                        : 'bg-[#EFECE6] text-stone-700 border-[#E4E2DD] hover:bg-[#E4E2DD]'
                    }`}
                  >
                    {op.nombre}
                  </button>
                );
              })}
            </div>
          </div>

        </form>

        <div className="shrink-0 px-5 py-3.5 border-t border-[#E4E2DD] bg-white flex items-center justify-end gap-2.5 safe-bottom">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-5 rounded-[10px] bg-[#EFECE6] hover:bg-[#E4E2DD] text-[13px] font-semibold text-tinta cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            form="form-nueva-tarea"
            className="min-h-[42px] px-6 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[13px] font-semibold cursor-pointer"
          >
            Crear y asignar tarea
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 2. MODAL: CARPETAS ZERO-COPY ONEDRIVE / GOOGLE DRIVE
// ============================================================================

export function ModalNube({
  abierto,
  onClose,
}: {
  abierto: boolean;
  onClose: () => void;
}) {
  if (!abierto) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0E1210]/60 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-nube-title"
    >
      <div className="rounded-[16px] bg-white max-w-md w-full p-6 shadow-pop space-y-4 animate-fade-up border border-[#E4E2DD]">
        <div className="flex items-center justify-between gap-3 border-b border-[#E4E2DD] pb-3">
          <div>
            <h2
              id="modal-nube-title"
              className="text-[20px] font-bold text-tinta"
            >
              Documentos en la nube
            </h2>
            <p className="text-[12px] text-stone-600 mt-0.5">
              Planillas y carpetas compartidas de trabajo.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="w-9 h-9 rounded-[8px] bg-[#EFECE6] hover:bg-[#E4E2DD] text-stone-600 hover:text-tinta flex items-center justify-center cursor-pointer"
          >
            <SittoIcon name="cerrar" className="w-4 h-4" />
          </button>
        </div>

        <p className="text-[13px] text-stone-600 leading-relaxed font-normal">
          Accedé directamente a las planillas y carpetas oficiales de trabajo de tu equipo.
        </p>

        <div className="divide-y divide-[#E4E2DD]">
          {RECURSOS_NUBE.map((r) => (
            <a
              key={r.id}
              href={r.url}
              target="_blank"
              rel="noopener noreferrer"
              className="py-3.5 flex items-center justify-between gap-3 hover:bg-[#EFECE6] px-2 rounded-[8px] transition-colors"
            >
              <div>
                <p className="text-[14px] font-semibold text-tinta">{r.titulo}</p>
                <p className="text-[12px] text-stone-500 font-normal">
                  {r.proveedor}
                </p>
              </div>
              <SittoIcon
                name="ubicacion"
                className="w-4 h-4 text-[#6E8B14] shrink-0"
              />
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 3. MODAL: RESUMEN EJECUTIVO PARA JEFATURA DE OPERACIONES
// ============================================================================

export function ModalReporteOsvaldo({
  abierto,
  onClose,
}: {
  abierto: boolean;
  onClose: () => void;
}) {
  const { tareas, bloqueos, eventos } = useSittoOpsStore();
  const [copiado, setCopiado] = useState(false);

  if (!abierto) return null;

  const metricas = calcularTelemetria(tareas, bloqueos, eventos);
  const enPiso = tareas.filter((t) => t.estado === 'EN_EJECUCION').length;
  const enPack = tareas.filter(
    (t) => t.tipo === 'UBICACION_PALLET' && t.estado !== 'COMPLETADA'
  ).length;
  const bloq = tareas.filter((t) => t.estado === 'BLOQUEADA').length;

  const resumen = [
    `REPORTE DIARIO DE OPERACIONES — SITTO`,
    `Fecha: ${metricas.fechaTurno}`,
    `— Tareas terminadas y firmadas: ${metricas.totalTareasCompletadas}`,
    `— Tareas en curso: ${enPiso}`,
    `— Pallets por guardar: ${enPack}`,
    `— Avisos o desvíos resueltos: ${bloq}`,
    `— Porcentaje de cumplimiento del día: ${metricas.tasaCumplimientoCadenaFrio}%`,
  ].join('\n');

  const copiar = () => {
    navigator.clipboard.writeText(resumen);
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2000);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0E1210]/60 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-osvaldo-title"
    >
      <div className="rounded-[16px] bg-white max-w-md w-full p-6 shadow-pop space-y-4 animate-fade-up border border-[#E4E2DD]">
        <div className="flex items-center justify-between gap-3 border-b border-[#E4E2DD] pb-3">
          <div className="flex items-center gap-2.5">
            <SittoCelda tone="oliva" className="w-6 h-6 rounded-[6px]" />
            <div>
              <h2
                id="modal-osvaldo-title"
                className="text-[20px] font-bold text-tinta"
              >
                Reporte para jefatura y supervisión
              </h2>
              <p className="text-[12px] text-stone-600 mt-0.5">
                Resumen ejecutivo del turno para WhatsApp o email.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="w-9 h-9 rounded-[8px] bg-[#EFECE6] hover:bg-[#E4E2DD] text-stone-600 hover:text-tinta flex items-center justify-center cursor-pointer"
          >
            <SittoIcon name="cerrar" className="w-4 h-4" />
          </button>
        </div>

        <pre className="p-4 rounded-[12px] bg-[#243016] text-white border border-[#3B4D1F] text-[13px] whitespace-pre-wrap leading-relaxed font-sans font-normal">
          {resumen}
        </pre>

        <button
          type="button"
          onClick={copiar}
          className="w-full min-h-[46px] rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[14px] font-semibold cursor-pointer"
        >
          {copiado ? '¡Copiado con éxito!' : 'Copiar reporte para WhatsApp o Email'}
        </button>
      </div>
    </div>
  );
}
