'use client';

import React, { useState } from 'react';
import { SittoIcon } from '@/components/brand/SittoIcon';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';
import {
  ORDEN_TIPOS,
  TIPOS,
  ZONAS,
} from '@/data/sitto-catalog';
import { calcularTelemetria } from '@/lib/ops-logic';

export function TelemetriaSittoView() {
  const { tareas, bloqueos, eventos, miembros, irATerminalOperador } =
    useSittoOpsStore();
  const [verJson, setVerJson] = useState(false);

  const metricas = calcularTelemetria(tareas, bloqueos, eventos);

  const totalDocumentos = tareas.length;
  const completadas = tareas.filter((t) => t.estado === 'COMPLETADA');
  const enEjecucion = tareas.filter((t) => t.estado === 'EN_EJECUCION');
  const bloqueadas = tareas.filter((t) => t.estado === 'BLOQUEADA');

  const pctCompletados =
    totalDocumentos > 0
      ? Math.round((completadas.length / totalDocumentos) * 100)
      : 0;

  const cerradasSinDiferencia = completadas.filter(
    (t) => (t.bloqueoTotalMs || 0) === 0
  );
  const cerradasConAjusteWms = completadas.filter(
    (t) => (t.bloqueoTotalMs || 0) > 0
  );

  const exitosasCount = tareas.filter((t) => !t.bloqueada).length;
  const pctExitosoGlobal =
    totalDocumentos > 0
      ? Math.round((exitosasCount / totalDocumentos) * 100)
      : 100;

  const totalBultos = tareas.reduce(
    (acc, t) => acc + (t.checksFisicos.cantidadCajasBultos || 0),
    0
  );

  const operadores = miembros.filter((m) => m.rol === 'OPERADOR_ROCHE');

  const payloadExport = {
    meta: {
      sistema: 'Sitto Ops v1.0 - Rendimiento y Telemetría',
      cuenta: 'ATL Logística Paraguay - Roche Diagnostics y Cuentas ATL',
      nomenclaturaUbicaciones: {
        afueraAlmacenImpar: 'AMU-001-021-003',
        adentroCamaraPar: 'PKC-001-065-004',
        pallets: 'ROCHXXXX',
      },
      generadoEn: new Date().toISOString(),
    },
    resumenTurno: {
      documentosTotales: totalDocumentos,
      documentosCompletados: completadas.length,
      porcentajeCompletado: pctCompletados,
      porcentajeExitosoSinBloqueo: pctExitosoGlobal,
      bultosTotalesVerificados: totalBultos,
    },
    metricaTelemetriaSitto: metricas,
  };

  const descargarJSON = () => {
    const blob = new Blob([JSON.stringify(payloadExport, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sitto-rendimiento-${metricas.fechaTurno}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const descargarCSV = () => {
    const header = [
      'TipoOperacion',
      'Etapa',
      'TotalDocumentos',
      'Completados',
      'PorcentajeExitoso',
      'PromedioMinutos',
      'MetaMinutos',
    ];
    const rows = ORDEN_TIPOS.map((tKey) => {
      const info = TIPOS[tKey];
      const delTipo = tareas.filter((t) => t.tipo === tKey);
      const compTipo = delTipo.filter((t) => t.estado === 'COMPLETADA');
      const sinBloq = delTipo.filter((t) => !t.bloqueada);
      const pctExito =
        delTipo.length > 0
          ? Math.round((sinBloq.length / delTipo.length) * 100)
          : 100;
      return [
        tKey,
        `"${info.nombre}"`,
        delTipo.length,
        compTipo.length,
        `${pctExito}%`,
        metricas.tiempoPromedioPorTipo[tKey],
        info.metaMin,
      ].join(',');
    });
    const blob = new Blob([[header.join(','), ...rows].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sitto-rendimiento-${metricas.fechaTurno}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4 animate-fade-up">
      {/* Cabecera Bento Sitto 2.0 */}
      <section className="card p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center px-2.5 py-1 rounded-[6px] bg-[#0E1210] text-white text-[10px] font-bold tracking-wider uppercase">
              TELEMETRÍA Y AUDITORÍA DE TURNO
            </span>
            <span className="px-2 py-0.5 rounded-[5px] bg-[#ECF4CE] text-[#243016] text-[11px] font-semibold">
              Turno {metricas.fechaTurno}
            </span>
          </div>
          <h1 className="text-[24px] sm:text-[28px] font-bold tracking-[-0.03em] text-tinta leading-tight">
            Rendimiento Operativo del Turno
          </h1>
          <p className="text-[12px] sm:text-[13px] text-stone-600 font-normal">
            Documentos completados, porcentaje exitoso por tarea y productividad del equipo en piso
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setVerJson(!verJson)}
            className="min-h-[38px] px-3.5 py-1.5 rounded-[9px] bg-[#EFECE6] hover:bg-[#E4E2DD] border border-[#E4E2DD] text-[12px] font-semibold text-tinta cursor-pointer transition-colors"
          >
            {verJson ? 'Ocultar JSON' : 'Ver JSON'}
          </button>
          <button
            type="button"
            onClick={descargarCSV}
            className="min-h-[38px] px-3.5 py-1.5 rounded-[9px] bg-[#EFECE6] hover:bg-[#E4E2DD] border border-[#E4E2DD] text-[12px] font-semibold text-tinta cursor-pointer transition-colors"
          >
            Exportar CSV
          </button>
          <button
            type="button"
            onClick={descargarJSON}
            className="min-h-[38px] px-4 py-1.5 rounded-[9px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12px] font-semibold cursor-pointer transition-colors shadow-2xs"
          >
            Exportar Reporte
          </button>
        </div>
      </section>

      {verJson && (
        <pre className="rounded-card bg-[#0E1210] text-[#EFECE6] border border-[#1F2421] p-4 text-[12px] overflow-x-auto max-h-64 font-mono">
          {JSON.stringify(payloadExport, null, 2)}
        </pre>
      )}

      {/* =====================================================================
          FILA 1 BENTO GRID: TARJETA HÉROE OBSIDIAN (#0E1210) + 4 CELDAS KPI SÓLIDAS
          ===================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Tarjeta Héroe Sitto Stone 950 (#0E1210) con acento Lime Pulse (#B4D927) */}
        <div className="lg:col-span-5 rounded-card bg-[#0E1210] text-white border border-[#1F2421] p-5 sm:p-6 flex flex-col justify-between min-w-0 shadow-2xs">
          <div>
            <div className="flex items-center justify-between">
              <div className="w-8 h-8 rounded-[8px] bg-[#243016] border border-[#3B4D1F] flex items-center justify-center">
                <SittoIcon name="consumo" className="w-4 h-4 text-[#B4D927]" />
              </div>
              <span className="px-2.5 py-1 rounded-[6px] bg-[#1F2421] border border-[#353734] text-[11px] font-mono font-semibold text-stone-300">
                ATL WMS v2.0
              </span>
            </div>
            <span className="block eyebrow text-[#B4D927] mt-4">
              DOCUMENTOS COMPLETADOS EN EL TURNO
            </span>
            <p className="swiss-kpi text-white mt-1.5">
              {completadas.length} / {totalDocumentos}{' '}
              <span className="text-[20px] font-semibold text-stone-300">
                ({pctCompletados}%)
              </span>
            </p>
            <p className="text-[12px] text-stone-300 mt-1.5 font-normal">
              Turno {metricas.fechaTurno} (Con respaldo físico firmado a bolígrafo)
            </p>

            <div className="mt-4 h-2.5 w-full rounded-full bg-[#1F2421] overflow-hidden">
              <div
                className="h-full bg-[#B4D927] rounded-full transition-all duration-300"
                style={{ width: `${pctCompletados}%` }}
              />
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-[#1F2421] space-y-2 text-[12px] tabular-nums">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-stone-300 font-normal">
                <span className="w-2.5 h-2.5 rounded-[3px] bg-[#B4D927] inline-block" />
                <span>Cerrados directos sin diferencias</span>
              </span>
              <span className="font-semibold text-white">
                {cerradasSinDiferencia.length} docs
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-stone-300 font-normal">
                <span className="w-2.5 h-2.5 rounded-[3px] bg-[#6E8B14] inline-block" />
                <span>Con ajuste gestionado en WMS (Manila)</span>
              </span>
              <span className="font-semibold text-white">
                {cerradasConAjusteWms.length} docs
              </span>
            </div>
          </div>
        </div>

        {/* Grilla 2x2 de KPIs Bento Sólidos */}
        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4 min-w-0">
          <div className="bento-cell">
            <div className="flex items-center justify-between">
              <span className="eyebrow text-stone-500">
                ÉXITO OPERATIVO
              </span>
              <SittoIcon name="confirmado" className="w-4 h-4 text-[#1F7A4C]" />
            </div>
            <div className="mt-3">
              <p className="swiss-kpi text-tinta">{pctExitosoGlobal}%</p>
              <span className="inline-flex items-center mt-2 px-2 py-0.5 rounded-[5px] bg-[#E9F5EE] border border-[#A6DEC0] text-[#1F7A4C] text-[11px] font-semibold">
                Sin desvíos críticos
              </span>
            </div>
          </div>

          <div className="bento-cell">
            <div className="flex items-center justify-between">
              <span className="eyebrow text-stone-500">
                TIEMPO PROMEDIO
              </span>
              <SittoIcon name="permanencia" className="w-4 h-4 text-[#6E8B14]" />
            </div>
            <div className="mt-3">
              <p className="swiss-kpi text-tinta">
                {metricas.tiempoPromedioPorTipo.PICKING_LISTADO}{' '}
                <span className="text-[16px] font-semibold text-stone-500">min</span>
              </p>
              <span className="inline-flex items-center mt-2 px-2 py-0.5 rounded-[5px] bg-[#EFECE6] text-stone-600 text-[11px] font-semibold">
                Inicio en piso a firma
              </span>
            </div>
          </div>

          <div className="rounded-card bg-[#243016] text-white border border-[#3B4D1F] p-5 flex flex-col justify-between shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="eyebrow text-[#ECF4CE]">
                BULTOS Y PALLETS ROCHXXXX
              </span>
              <SittoIcon name="caja" className="w-4 h-4 text-[#B4D927]" />
            </div>
            <div className="mt-3">
              <p className="swiss-kpi text-white">
                {totalBultos}{' '}
                <span className="text-[16px] font-semibold text-[#D8E99D]">
                  bultos
                </span>
              </p>
              <p className="text-[12px] text-[#ECF4CE] mt-1 font-normal">
                Ubicados en AMU (Impar) y PKC (Par)
              </p>
            </div>
          </div>

          <div className="rounded-card bg-white border border-[#E4E2DD] p-5 flex flex-col justify-between shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="eyebrow text-stone-500">
                AJUSTES GESTIONADOS WMS
              </span>
              <SittoIcon name="alerta" className="w-4 h-4 text-vino" />
            </div>
            <div className="mt-3">
              <p className="swiss-kpi text-tinta">
                {bloqueos.length}{' '}
                <span className="text-[16px] font-semibold text-stone-500">
                  {bloqueos.length === 1 ? 'reporte' : 'reportes'}
                </span>
              </p>
              <span
                className={`inline-flex items-center mt-2 px-2 py-0.5 rounded-[5px] text-[11px] font-semibold ${
                  bloqueadas.length > 0
                    ? 'bg-[#FEE4E2] border border-[#FDA29B] text-[#B42318]'
                    : 'bg-[#E9F5EE] border border-[#A6DEC0] text-[#1F7A4C]'
                }`}
              >
                {bloqueadas.length} pendiente — {bloqueos.length - bloqueadas.length} resuelto
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* =====================================================================
          FILA 2 BENTO GRID: MAPA DE CALOR MONOCROMÁTICO SITTO OLIVE + DISTRIBUCIÓN NODOS
          ===================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Mapa de Calor Monocromático (5 pasos oficiales: #EFECE6 -> #243016) */}
        <section className="lg:col-span-7 card p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="eyebrow text-stone-500 block">
                DENSIDAD OPERATIVA POR FRANJA HORARIA
              </span>
              <h2 className="text-[16px] font-bold text-tinta mt-0.5">
                Mapa de Actividad en Pasillos y Racks
              </h2>
            </div>

            <div className="flex items-center gap-1.5 text-[10px] font-semibold text-stone-500">
              <span>Sin actividad</span>
              <span className="w-3.5 h-3.5 rounded-[3px] bg-[#EFECE6] border border-[#E4E2DD]" />
              <span className="w-3.5 h-3.5 rounded-[3px] bg-[#D8E99D]" />
              <span className="w-3.5 h-3.5 rounded-[3px] bg-[#8FB31A]" />
              <span className="w-3.5 h-3.5 rounded-[3px] bg-[#556D10]" />
              <span className="w-3.5 h-3.5 rounded-[3px] bg-[#243016]" />
              <span>Pico máximo</span>
            </div>
          </div>

          <div className="grid grid-cols-6 sm:grid-cols-12 gap-1.5 pt-1">
            {[
              { hora: '07h', bg: 'bg-[#D8E99D]', text: 'text-[#243016]', val: '14' },
              { hora: '08h', bg: 'bg-[#8FB31A]', text: 'text-[#0E1210]', val: '28' },
              { hora: '09h', bg: 'bg-[#556D10]', text: 'text-white', val: '42' },
              { hora: '10h', bg: 'bg-[#243016]', text: 'text-white', val: '56' },
              { hora: '11h', bg: 'bg-[#243016]', text: 'text-white', val: '51' },
              { hora: '12h', bg: 'bg-[#8FB31A]', text: 'text-[#0E1210]', val: '24' },
              { hora: '13h', bg: 'bg-[#D8E99D]', text: 'text-[#243016]', val: '18' },
              { hora: '14h', bg: 'bg-[#556D10]', text: 'text-white', val: '39' },
              { hora: '15h', bg: 'bg-[#243016]', text: 'text-white', val: '49' },
              { hora: '16h', bg: 'bg-[#8FB31A]', text: 'text-[#0E1210]', val: '31' },
              { hora: '17h', bg: 'bg-[#D8E99D]', text: 'text-[#243016]', val: '15' },
              { hora: '18h', bg: 'bg-[#EFECE6]', text: 'text-stone-600', val: '04' },
            ].map((slot) => (
              <div
                key={slot.hora}
                className={`rounded-[8px] p-2 flex flex-col items-center justify-between h-16 border border-[#E4E2DD] ${slot.bg} ${slot.text}`}
              >
                <span className="text-[10px] font-mono font-semibold">
                  {slot.hora}
                </span>
                <span className="text-[13px] font-mono font-bold tabular-nums">
                  {slot.val}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Distribución Categórica Multi-Serie (Nodos Sitto 2.0) */}
        <section className="lg:col-span-5 card p-5 space-y-3.5 flex flex-col justify-between">
          <div>
            <span className="eyebrow text-stone-500 block">
              DISTRIBUCIÓN POR SECTOR OPERATIVO
            </span>
            <h2 className="text-[16px] font-bold text-tinta mt-0.5">
              Volumen de Bultos por Nodo Físico
            </h2>
          </div>

          <div className="space-y-2.5">
            {[
              { label: 'Almacén Seco AMU (Impar)', pct: 42, color: 'bg-[#3B4D1F]' },
              { label: 'Hub Packaging y Etiquetado', pct: 26, color: 'bg-[#8FB31A]' },
              { label: 'Cámara de Frío PKC (2°C–8°C)', pct: 20, color: 'bg-[#2E6F73]' },
              { label: 'Pulmón Acopio y Despacho', pct: 12, color: 'bg-[#C87D28]' },
            ].map((serie) => (
              <div key={serie.label} className="space-y-1">
                <div className="flex justify-between text-[12px] font-medium">
                  <span className="text-tinta">{serie.label}</span>
                  <span className="font-mono font-bold text-tinta tabular-nums">
                    {serie.pct}%
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[#EFECE6] overflow-hidden">
                  <div
                    className={`h-full rounded-full ${serie.color}`}
                    style={{ width: `${serie.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* =====================================================================
          FILA 3 BENTO GRID: COMPLETADOS Y % EXITOSO POR TAREA + RENDIMIENTO DEL EQUIPO
          ===================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <section
          aria-labelledby="heading-exito-tareas"
          className="lg:col-span-7 card p-5 space-y-4 min-w-0"
        >
          <div className="flex items-center justify-between">
            <span id="heading-exito-tareas" className="eyebrow text-stone-500">
              COMPLETADOS Y PORCENTAJE EXITOSO POR CADA PROCESO
            </span>
            <span className="text-[12px] font-semibold text-[#243016]">
              Tiempo real vs. meta
            </span>
          </div>

          <div className="space-y-2.5">
            {ORDEN_TIPOS.map((tKey) => {
              const info = TIPOS[tKey];
              const delTipo = tareas.filter((t) => t.tipo === tKey);
              const compTipo = delTipo.filter((t) => t.estado === 'COMPLETADA');
              const sinBloq = delTipo.filter((t) => !t.bloqueada);
              const pctExito =
                delTipo.length > 0
                  ? Math.round((sinBloq.length / delTipo.length) * 100)
                  : 100;
              const realMin = metricas.tiempoPromedioPorTipo[tKey];

              return (
                <div
                  key={tKey}
                  className="p-3.5 rounded-[12px] bg-[#EFECE6] border border-[#E4E2DD] space-y-2 tabular-nums"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <SittoIcon
                        name={info.icono}
                        className="w-4 h-4 text-[#6E8B14] shrink-0"
                      />
                      <span className="text-[14px] font-semibold text-tinta">
                        {info.nombre}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="px-2.5 py-0.5 rounded-[6px] bg-white border border-[#E4E2DD] text-[11px] font-semibold text-tinta">
                        {compTipo.length}/{delTipo.length} completados
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-[6px] text-[11px] font-bold ${
                          pctExito === 100
                            ? 'bg-[#E9F5EE] text-[#1F7A4C] border border-[#A6DEC0]'
                            : 'bg-[#FEE4E2] text-[#B42318] border border-[#FDA29B]'
                        }`}
                      >
                        {pctExito}% exitoso
                      </span>
                    </div>
                  </div>

                  <div className="h-2 w-full rounded-full bg-white border border-[#E4E2DD] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        pctExito === 100 ? 'bg-[#1F7A4C]' : 'bg-vino'
                      }`}
                      style={{ width: `${pctExito}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-stone-600 font-normal">
                    <span>
                      Etapa {info.etapaNumero} ({ZONAS[info.zonaSugerida].nombre})
                    </span>
                    <span>
                      Promedio:{' '}
                      <strong className="text-tinta font-semibold">
                        {realMin} min
                      </strong>{' '}
                      (meta {info.metaMin} min)
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Columna Derecha: Rendimiento por Operador del Equipo */}
        <section
          aria-labelledby="heading-rendimiento-equipo"
          className="lg:col-span-5 card p-5 space-y-4 min-w-0"
        >
          <div className="flex items-center justify-between">
            <span id="heading-rendimiento-equipo" className="eyebrow text-stone-500">
              RENDIMIENTO DEL EQUIPO EN PISO
            </span>
            <span className="px-2 py-0.5 rounded-[5px] bg-[#ECF4CE] text-[#243016] text-[11px] font-semibold tabular-nums">
              {enEjecucion.length} activos ahora
            </span>
          </div>

          <div className="divide-y divide-[#E4E2DD]">
            {operadores.map((op, index) => {
              const misTareas = tareas.filter((t) =>
                t.asignadoAIds.includes(op.id)
              );
              const misCompletadas = misTareas.filter(
                (t) => t.estado === 'COMPLETADA'
              );
              const misBultos = misTareas.reduce(
                (acc, t) => acc + (t.checksFisicos.cantidadCajasBultos || 0),
                0
              );
              const tieneBloqueo = misTareas.some((t) => t.bloqueada);
              const pctOp =
                misTareas.length > 0
                  ? Math.round((misCompletadas.length / misTareas.length) * 100)
                  : 100;

              const avatarBg = tieneBloqueo
                ? 'bg-vino'
                : index % 2 === 0
                ? 'bg-[#0E1210]'
                : 'bg-[#243016]';

              return (
                <div
                  key={op.id}
                  className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3 tabular-nums"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-[9px] ${avatarBg} text-white flex items-center justify-center text-[12px] font-bold shrink-0`}
                    >
                      {op.iniciales}
                    </div>
                    <div className="min-w-0">
                      <p className="text-[14px] font-semibold text-tinta truncate">
                        {op.nombre}
                      </p>
                      <p className="text-[12px] text-stone-600 font-normal">
                        <span className="font-semibold text-tinta">{ZONAS[op.zonaActual].corto}</span> —{' '}
                        <strong className="text-tinta font-semibold">
                          {misBultos} bultos
                        </strong>{' '}
                        verificados
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right">
                      <span className="block text-[13px] font-bold text-tinta">
                        {misCompletadas.length}/{misTareas.length} docs
                      </span>
                      <span
                        className={`text-[11px] font-semibold ${
                          tieneBloqueo ? 'text-vino' : 'text-[#243016]'
                        }`}
                      >
                        {tieneBloqueo ? '1 con aviso' : `${pctOp}% completado`}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => irATerminalOperador(op.id)}
                      className="w-8 h-8 rounded-[8px] bg-[#EFECE6] hover:bg-[#0E1210] hover:text-white text-tinta border border-[#E4E2DD] flex items-center justify-center cursor-pointer transition-colors"
                      title={`Abrir terminal móvil de ${op.nombre}`}
                    >
                      <SittoIcon name="ubicacion" className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
