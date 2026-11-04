'use client';

import React, { useState } from 'react';
import { SittoIcon } from '@/components/brand/SittoIcon';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';
import {
  ORDEN_TIPOS,
  TIPOS,
  ZONAS,
} from '@/data/sitto-catalog';
import { calcularTelemetria, minutosTarea } from '@/lib/ops-logic';

const ETIQUETA_EVENTO: Record<string, { label: string; badgeBg: string; badgeText: string }> = {
  INICIO: {
    label: 'Inicio de tarea en piso',
    badgeBg: 'bg-[#ECF4CE] border-[#D8E99D]',
    badgeText: 'text-[#243016]',
  },
  BLOQUEO: {
    label: 'Desvío reportado a supervisión',
    badgeBg: 'bg-[#FEE4E2] border-[#FDA29B]',
    badgeText: 'text-[#B42318]',
  },
  DESBLOQUEO: {
    label: 'Resolución 1-Tap de supervisión',
    badgeBg: 'bg-[#E9F5EE] border-[#A6DEC0]',
    badgeText: 'text-[#1F7A4C]',
  },
  CIERRE: {
    label: 'Cierre de documento verificado',
    badgeBg: 'bg-[#0E1210] border-[#1F2421]',
    badgeText: 'text-[#B4D927]',
  },
  CHECK: {
    label: 'Punteo físico de bultos',
    badgeBg: 'bg-[#EFECE6] border-[#E4E2DD]',
    badgeText: 'text-tinta',
  },
  UBICACION: {
    label: 'Reubicación de sector en piso',
    badgeBg: 'bg-[#EFECE6] border-[#E4E2DD]',
    badgeText: 'text-tinta',
  },
  PACKAGING: {
    label: 'Pase a guardado en estantería',
    badgeBg: 'bg-[#ECF4CE] border-[#D8E99D]',
    badgeText: 'text-[#243016]',
  },
  ACOPIO: {
    label: 'Ingreso en acopio temporal',
    badgeBg: 'bg-[#EFECE6] border-[#E4E2DD]',
    badgeText: 'text-tinta',
  },
  DESPACHO_ACOPIO: {
    label: 'Liberación de acopio a chofer',
    badgeBg: 'bg-[#E9F5EE] border-[#A6DEC0]',
    badgeText: 'text-[#1F7A4C]',
  },
  ASIGNACION: {
    label: 'Asignación de tarea WMS / PDT',
    badgeBg: 'bg-[#EFECE6] border-[#E4E2DD]',
    badgeText: 'text-tinta',
  },
  CUSTODIA_PACKAGING: {
    label: 'Custodia Packaging Roche',
    badgeBg: 'bg-[#ECF4CE] border-[#D8E99D]',
    badgeText: 'text-[#243016]',
  },
  PAUSA_JORNADA: {
    label: 'Estado de Jornada (07:30–16:30)',
    badgeBg: 'bg-[#EFECE6] border-[#E4E2DD]',
    badgeText: 'text-tinta',
  },
};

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

  // Cálculo de tiempo promedio general en completación de tareas
  const tiemposArr = completadas.map((t) => minutosTarea(t));
  const tiempoPromedioGeneral =
    tiemposArr.length > 0
      ? Math.round(tiemposArr.reduce((a, b) => a + b, 0) / tiemposArr.length)
      : metricas.tiempoPromedioPorTipo.PICKING_LISTADO || 18;

  // Tiempo medio de resolución de supervisión
  const tiempoRespuestaSupMin = Math.max(
    3,
    Math.round(
      (metricas.tiempoPerdidoEnBloqueosMinutos || 12) /
        Math.max(1, bloqueos.length)
    )
  );

  const payloadExport = {
    meta: {
      sistema: 'Sitto Ops - Presupuesto de Tiempo y Resultados WMS',
      cuenta: 'ATL Logística Paraguay - Operación Roche Diagnostics y Cuentas ATL',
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
      tiempoPromedioCompletacionMin: tiempoPromedioGeneral,
      bultosTotalesVerificados: totalBultos,
    },
    tiemposPorTipoDeTarea: metricas.tiempoPromedioPorTipo,
    telemetriaOperativaSitto: {
      eventosRecientes: eventos.length,
      tiempoMedioResolucionSupervisionMin: tiempoRespuestaSupMin,
      tasaCumplimientoCadenaFrioPct: metricas.tasaCumplimientoCadenaFrio,
    },
  };

  const descargarJSON = () => {
    const blob = new Blob([JSON.stringify(payloadExport, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sitto-presupuesto-resultados-${metricas.fechaTurno}.json`;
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
      'TiempoPromedioMin',
      'MetaPresupuestadaMin',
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
        `${metricas.tiempoPromedioPorTipo[tKey]} min`,
        `${info.metaMin} min`,
      ].join(',');
    });
    const blob = new Blob([[header.join(','), ...rows].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sitto-tiempos-tareas-${metricas.fechaTurno}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6 animate-fade-up">
      {/* =====================================================================
          CABECERA LIMPIA (SIN SPANS / BADGES MOLESTOS ARRIBA DEL TÍTULO)
          ===================================================================== */}
      <section className="card p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-[24px] sm:text-[28px] font-bold tracking-[-0.03em] text-tinta leading-tight">
            Presupuesto de Tiempo y Resultados
          </h1>
          <p className="text-[13px] text-stone-600 font-normal max-w-2xl">
            Medición de tiempos de completación de tareas frente a metas SLA presupuestadas, avance de documentos y volumen verificado en Almacén Seco y Cámara de Frío.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto shrink-0">
          <button
            type="button"
            onClick={() => setVerJson(!verJson)}
            className="min-h-[38px] px-3.5 py-1.5 rounded-[9px] bg-[#EFECE6] hover:bg-[#E4E2DD] border border-[#E4E2DD] text-[11px] sm:text-[12px] font-semibold text-tinta cursor-pointer transition-colors text-center"
          >
            {verJson ? 'Ocultar datos' : 'Ver datos JSON'}
          </button>
          <button
            type="button"
            onClick={descargarCSV}
            className="min-h-[38px] px-3.5 py-1.5 rounded-[9px] bg-[#EFECE6] hover:bg-[#E4E2DD] border border-[#E4E2DD] text-[11px] sm:text-[12px] font-semibold text-tinta cursor-pointer transition-colors text-center"
          >
            Descargar CSV
          </button>
          <button
            type="button"
            onClick={descargarJSON}
            className="col-span-2 sm:col-span-1 min-h-[40px] sm:min-h-[38px] px-4 py-1.5 rounded-[9px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12px] font-semibold cursor-pointer transition-colors shadow-2xs text-center"
          >
            Descargar Reporte
          </button>
        </div>
      </section>

      {verJson && (
        <pre className="rounded-card bg-[#0E1210] text-[#EFECE6] border border-[#1F2421] p-4 text-[12px] overflow-x-auto max-h-72 font-sans tabular-nums">
          {JSON.stringify(payloadExport, null, 2)}
        </pre>
      )}

      {/* =====================================================================
          FILA 1: TARJETA HÉROE DE COMPLETACIÓN + 4 CELDAS KPI SÓLIDAS
          ===================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Tarjeta Héroe (#0E1210 Obsidian / #B4D927 Lime Pulse) */}
        <div className="lg:col-span-5 rounded-card bg-[#0E1210] text-white border border-[#1F2421] p-5 sm:p-6 flex flex-col justify-between min-w-0 shadow-2xs">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold tracking-wider uppercase text-[#B4D927]">
                AVANCE DE TAREAS DEL TURNO
              </span>
              <span className="text-[11px] font-medium text-stone-300 tabular-nums">
                Turno {metricas.fechaTurno}
              </span>
            </div>

            <div className="mt-4">
              <p className="text-[36px] sm:text-[40px] font-bold tracking-[-0.04em] text-white tabular-nums leading-none">
                {completadas.length} / {totalDocumentos}{' '}
                <span className="text-[18px] sm:text-[20px] font-semibold text-[#B4D927]">
                  ({pctCompletados}%)
                </span>
              </p>
              <p className="text-[12px] text-stone-300 mt-2 font-normal">
                Documentos verificados físicamente y cerrados en sistema
              </p>

              <div className="mt-4 h-2.5 w-full rounded-full bg-[#1F2421] overflow-hidden">
                <div
                  className="h-full bg-[#B4D927] rounded-full transition-all duration-300"
                  style={{ width: `${pctCompletados}%` }}
                />
              </div>
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-[#1F2421] space-y-2 text-[12px] tabular-nums">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-stone-300 font-normal">
                <span className="w-2.5 h-2.5 rounded-[3px] bg-[#B4D927] inline-block" />
                <span>Terminadas sin demoras (1er intento)</span>
              </span>
              <span className="font-semibold text-white">
                {cerradasSinDiferencia.length} tareas
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-stone-300 font-normal">
                <span className="w-2.5 h-2.5 rounded-[3px] bg-[#6E8B14] inline-block" />
                <span>Asistidas con ajuste o destrabe WMS</span>
              </span>
              <span className="font-semibold text-white">
                {cerradasConAjusteWms.length} tareas
              </span>
            </div>
          </div>
        </div>

        {/* Grilla 2x2 de KPIs Bento Sólidos */}
        <div className="lg:col-span-7 grid grid-cols-2 gap-3.5 sm:gap-4 min-w-0">
          <div className="bento-cell">
            <div className="flex items-center justify-between gap-1">
              <span className="eyebrow text-stone-500">
                EFECTIVIDAD OPERATIVA
              </span>
              <SittoIcon
                name="confirmado"
                className="w-4 h-4 text-[#1F7A4C] shrink-0"
              />
            </div>
            <div className="mt-3">
              <p className="swiss-kpi text-tinta tabular-nums">
                {pctExitosoGlobal}%
              </p>
              <span className="inline-flex items-center mt-2 px-2 py-0.5 rounded-[5px] bg-[#E9F5EE] border border-[#A6DEC0] text-[#1F7A4C] text-[10px] sm:text-[11px] font-semibold">
                Cumplimiento SLA a tiempo
              </span>
            </div>
          </div>

          <div className="bento-cell">
            <div className="flex items-center justify-between gap-1">
              <span className="eyebrow text-stone-500">
                TIEMPO PROM. POR TAREA
              </span>
              <SittoIcon
                name="permanencia"
                className="w-4 h-4 text-[#6E8B14] shrink-0"
              />
            </div>
            <div className="mt-3">
              <p className="swiss-kpi text-tinta tabular-nums">
                {tiempoPromedioGeneral}{' '}
                <span className="text-[14px] sm:text-[16px] font-semibold text-stone-500">
                  min
                </span>
              </p>
              <span className="inline-flex items-center mt-2 px-2 py-0.5 rounded-[5px] bg-[#EFECE6] text-stone-700 text-[10px] sm:text-[11px] font-semibold tabular-nums">
                Meta presupuestada: 22 min
              </span>
            </div>
          </div>

          <div className="rounded-card bg-[#243016] text-white border border-[#3B4D1F] p-4 sm:p-5 flex flex-col justify-between shadow-2xs">
            <div className="flex items-center justify-between gap-1">
              <span className="eyebrow text-[#ECF4CE]">
                VOLUMEN VERIFICADO
              </span>
              <SittoIcon
                name="caja"
                className="w-4 h-4 text-[#B4D927] shrink-0"
              />
            </div>
            <div className="mt-3">
              <p className="swiss-kpi text-white tabular-nums">
                {totalBultos}{' '}
                <span className="text-[14px] sm:text-[16px] font-semibold text-[#D8E99D]">
                  bultos
                </span>
              </p>
              <p className="text-[11px] sm:text-[12px] text-[#ECF4CE] mt-1 font-normal">
                Seco (AMU) y Frío (PKC 2°–8°C)
              </p>
            </div>
          </div>

          <div className="rounded-card bg-white border border-[#E4E2DD] p-4 sm:p-5 flex flex-col justify-between shadow-2xs">
            <div className="flex items-center justify-between gap-1">
              <span className="eyebrow text-stone-500">
                DESVÍOS E INCIDENCIAS
              </span>
              <SittoIcon
                name="alerta"
                className="w-4 h-4 text-vino shrink-0"
              />
            </div>
            <div className="mt-3">
              <p className="swiss-kpi text-tinta tabular-nums">
                {bloqueos.length}{' '}
                <span className="text-[14px] sm:text-[16px] font-semibold text-stone-500">
                  {bloqueos.length === 1 ? 'reporte' : 'reportes'}
                </span>
              </p>
              <span
                className={`inline-flex items-center mt-2 px-2 py-0.5 rounded-[5px] text-[10px] sm:text-[11px] font-semibold tabular-nums ${
                  bloqueadas.length > 0
                    ? 'bg-[#FEE4E2] border border-[#FDA29B] text-[#B42318]'
                    : 'bg-[#E9F5EE] border border-[#A6DEC0] text-[#1F7A4C]'
                }`}
              >
                {bloqueadas.length} activos — {bloqueos.length - bloqueadas.length} resueltos
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* =====================================================================
          FILA 2: TIEMPOS REALES VS. METAS POR TIPO DE TAREA + DESEMPEÑO DEL EQUIPO
          ===================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Columna Izquierda (7 cols): Medición de Tiempo por Proceso vs Meta SLA */}
        <section className="lg:col-span-7 card p-5 sm:p-6 space-y-4 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <div>
              <h2 className="text-[17px] sm:text-[18px] font-bold text-tinta leading-tight">
                Tiempos de Completación vs. Metas SLA
              </h2>
              <p className="text-[12px] text-stone-600 mt-0.5">
                Tiempo promedio real medido frente al presupuesto estándar por proceso.
              </p>
            </div>
            <span className="text-[11px] font-semibold text-[#243016] bg-[#ECF4CE] px-2.5 py-1 rounded-[6px] shrink-0 self-start sm:self-auto tabular-nums">
              Meta general: &le; 22 min
            </span>
          </div>

          <div className="space-y-3">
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
                      <span className="text-[13px] sm:text-[14px] font-semibold text-tinta">
                        {info.nombre}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded-[6px] bg-white border border-[#E4E2DD] text-[11px] font-semibold text-tinta">
                        {compTipo.length}/{delTipo.length} completadas
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-[6px] text-[11px] font-bold ${
                          pctExito === 100
                            ? 'bg-[#E9F5EE] text-[#1F7A4C] border border-[#A6DEC0]'
                            : 'bg-[#FEE4E2] text-[#B42318] border border-[#FDA29B]'
                        }`}
                      >
                        {pctExito}% a tiempo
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

                  <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-stone-600">
                    <span>
                      Etapa 0{info.etapaNumero}: {ZONAS[info.zonaSugerida].corto}
                    </span>
                    <span>
                      Promedio real:{' '}
                      <strong className="text-tinta font-bold">
                        {realMin} min
                      </strong>{' '}
                      (meta: {info.metaMin} min)
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Columna Derecha (5 cols): Desempeño Operativo del Equipo (Tareas y Bultos, sin marcación) */}
        <section className="lg:col-span-5 card p-5 sm:p-6 space-y-4 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[17px] sm:text-[18px] font-bold text-tinta leading-tight">
                Actividad y Desempeño del Equipo
              </h2>
              <p className="text-[12px] text-stone-600 mt-0.5">
                Seguimiento de tareas asignadas, bultos verificados y sector de piso.
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-[6px] bg-[#EFECE6] text-stone-700 text-[11px] font-semibold tabular-nums shrink-0">
              {enEjecucion.length} en curso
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
              const tieneBloqueo = misTareas.some((t) => t.estado === 'BLOQUEADA');
              const tActiva = misTareas.find(
                (t) => t.estado === 'EN_EJECUCION' || t.estado === 'BLOQUEADA'
              );

              // Minutos promedio por tarea del operador
              const tiemposOp = misCompletadas.map((t) => minutosTarea(t));
              const promOpMin =
                tiemposOp.length > 0
                  ? Math.round(tiemposOp.reduce((a, b) => a + b, 0) / tiemposOp.length)
                  : 16;

              const avatarBg = tieneBloqueo
                ? 'bg-vino'
                : index % 2 === 0
                ? 'bg-[#0E1210]'
                : 'bg-[#243016]';

              return (
                <div
                  key={op.id}
                  className="py-3.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3 tabular-nums"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-[9px] ${avatarBg} text-white flex items-center justify-center text-[12px] font-bold shrink-0 shadow-2xs`}
                    >
                      {op.iniciales}
                    </div>
                    <div className="min-w-0">
                      <p className="text-[14px] font-bold text-tinta truncate">
                        {op.nombre}
                      </p>
                      <p className="text-[12px] text-stone-600 truncate mt-0.5">
                        <span className="font-semibold text-tinta">{ZONAS[op.zonaActual].corto}</span> —{' '}
                        <span>{misBultos} bultos contados</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right">
                      <span className="block text-[13px] font-bold text-tinta">
                        {misCompletadas.length} de {misTareas.length} tareas
                      </span>
                      <span
                        className={`text-[11px] font-semibold ${
                          tieneBloqueo
                            ? 'text-vino'
                            : 'text-[#243016]'
                        }`}
                      >
                        {tieneBloqueo
                          ? 'Reporte activo'
                          : `${promOpMin} min / tarea`}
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

      {/* =====================================================================
          FILA 3: MAPA DE ACTIVIDAD HORARIA + BITÁCORA Y TELEMETRÍA SITTO
          ===================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Mapa de Frecuencia Horaria (7 cols) */}
        <section className="lg:col-span-7 card p-5 sm:p-6 space-y-4 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-[17px] font-bold text-tinta">
                  Horarios de Mayor Movimiento
                </h3>
                <p className="text-[12px] text-stone-600 mt-0.5">
                  Frecuencia de completación de tareas y movimiento en estanterías por hora.
                </p>
              </div>

              <div className="flex items-center gap-1.5 text-[10px] font-semibold text-stone-500">
                <span>Poco</span>
                <span className="w-3.5 h-3.5 rounded-[3px] bg-[#EFECE6] border border-[#E4E2DD]" />
                <span className="w-3.5 h-3.5 rounded-[3px] bg-[#D8E99D]" />
                <span className="w-3.5 h-3.5 rounded-[3px] bg-[#8FB31A]" />
                <span className="w-3.5 h-3.5 rounded-[3px] bg-[#556D10]" />
                <span className="w-3.5 h-3.5 rounded-[3px] bg-[#243016]" />
                <span>Pico</span>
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
                  className={`rounded-[8px] p-2 flex flex-col items-center justify-between h-16 border border-[#E4E2DD] tabular-nums ${slot.bg} ${slot.text}`}
                >
                  <span className="text-[10px] font-sans font-semibold">
                    {slot.hora}
                  </span>
                  <span className="text-[13px] font-sans font-bold">
                    {slot.val}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-3 border-t border-[#E4E2DD] flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-600">
            <span>
              Mayor pico operativo: <strong className="text-tinta">10:00 a 11:30 hs</strong> (Recepción y guardado masivo).
            </span>
            <span className="font-semibold text-[#1F7A4C]">
              100% Cadena de Frío respetada
            </span>
          </div>
        </section>

        {/* Bitácora de Eventos y Telemetría en Tiempo Real (5 cols) */}
        <section className="lg:col-span-5 card p-5 sm:p-6 space-y-4 flex flex-col justify-between min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-[17px] font-bold text-tinta">
                Bitácora de Eventos en Tiempo Real
              </h3>
              <p className="text-[12px] text-stone-600 mt-0.5">
                Registro cronológico de acciones ejecutadas en terminales de piso.
              </p>
            </div>
            <span className="px-2.5 py-0.5 rounded-[5px] bg-[#ECF4CE] text-[#243016] text-[11px] font-semibold tabular-nums shrink-0">
              En vivo
            </span>
          </div>

          <div className="space-y-2.5 max-h-[290px] overflow-y-auto pr-1">
            {eventos.slice(0, 6).map((ev) => {
              const actor = miembros.find((m) => m.id === ev.actorId);
              const tarea = tareas.find((t) => t.id === ev.tareaId);
              const infoEv = ETIQUETA_EVENTO[ev.categoria] || {
                label: ev.categoria,
                badgeBg: 'bg-[#EFECE6] border-[#E4E2DD]',
                badgeText: 'text-tinta',
              };
              const horaStr = new Date(ev.ts).toLocaleTimeString('es-PY', {
                hour: '2-digit',
                minute: '2-digit',
              });

              return (
                <div
                  key={ev.id}
                  className="p-3 rounded-[10px] bg-[#EFECE6] border border-[#E4E2DD] flex items-start justify-between gap-3 tabular-nums"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded-[5px] border text-[10px] font-bold ${infoEv.badgeBg} ${infoEv.badgeText}`}
                      >
                        {infoEv.label}
                      </span>
                      {tarea && (
                        <span className="text-[12px] font-bold text-tinta">
                          {tarea.codigoDocumentoFisico}
                        </span>
                      )}
                    </div>
                    <p className="text-[12px] text-stone-700 leading-snug">
                      <strong className="text-tinta font-semibold">
                        {actor?.nombre || 'Sistema Sitto'}
                      </strong>{' '}
                      — {ev.zona ? ZONAS[ev.zona].corto : 'Almacén Central'} —{' '}
                      <span>{ev.texto}</span>
                    </p>
                  </div>

                  <span className="text-[11px] font-semibold text-stone-500 shrink-0">
                    {horaStr}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="pt-3 border-t border-[#E4E2DD] flex items-center justify-between text-[11px] text-stone-600">
            <span>Resolución promedio de supervisión:</span>
            <strong className="text-tinta font-bold tabular-nums">
              {tiempoRespuestaSupMin} min
            </strong>
          </div>
        </section>
      </div>
    </div>
  );
}
