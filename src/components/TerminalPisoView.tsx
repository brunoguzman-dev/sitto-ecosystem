'use client';

import React, { useState, useRef } from 'react';
import { SittoIcon } from '@/components/brand/SittoIcon';
import { SittoCelda } from '@/components/brand/SittoLogo';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';
import {
  MOTIVOS,
  ORDEN_MOTIVOS,
  ORDEN_ZONAS,
  TIPOS,
  ZONAS,
} from '@/data/sitto-catalog';
import {
  determinarAccionesDinamicas,
  minutosBloqueoActivo,
  minutosTarea,
  siguienteEtapaOperativa,
  tareaActivaDeOperador,
  validarCierreTarea,
} from '@/lib/ops-logic';
import {
  confirmarAccionPiso,
  interpretarCodigoBarra,
} from '@/lib/operativa-feedback';
import { MotivoBloqueo, ZonaId } from '@/types/sitto-ops';
import { PlanoAlmacenView } from '@/components/PlanoAlmacenView';

type SubVistaOperador = 'PROGRESO' | 'PENDIENTES' | 'PLANO_GUIA';

export function TerminalPisoView() {
  const {
    operadorId,
    setOperador,
    miembros,
    tareas,
    notificaciones,
    marcarNotificacionLeida,
    cambiarZonaOperador,
    iniciarTarea,
    actualizarChecks,
    avanzarEtapaTarea,
    reportarBloqueo,
    destrabarTarea,
    guardarEnAcopio,
    liberarDespachoAcopio,
    completarTarea,
  } = useSittoOpsStore();

  const [subVista, setSubVista] = useState<SubVistaOperador>('PROGRESO');
  const [sheetBloqueo, setSheetBloqueo] = useState(false);
  const [motivoSel, setMotivoSel] = useState<MotivoBloqueo>(
    'DIFERENCIA_FISICA_PAPEL'
  );
  const [detalleBloqueo, setDetalleBloqueo] = useState('');
  const [fotoAdjunta, setFotoAdjunta] = useState<string | null>(null);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackExito, setFeedbackExito] = useState<string | null>(null);

  const camaraInputRef = useRef<HTMLInputElement>(null);
  const archivoInputRef = useRef<HTMLInputElement>(null);

  const operadores = miembros.filter((m) => m.rol === 'OPERADOR_ROCHE');
  const operador =
    operadores.find((o) => o.id === operadorId) ?? operadores[0];

  const activa = tareaActivaDeOperador(operador.id, tareas);

  // Tareas que le faltan (por iniciar) y completadas por este operador
  const pendientes = tareas.filter(
    (t) =>
      t.estado === 'PENDIENTE' &&
      (t.asignadoAIds.includes(operador.id) ||
        t.asignadoAIds.length === 0 ||
        t.zona === operador.zonaActual)
  );

  const completadasHoy = tareas.filter(
    (t) => t.estado === 'COMPLETADA' && t.asignadoAIds.includes(operador.id)
  );

  const enAcopio = tareas.filter((t) => t.estado === 'EN_ACOPIO');

  const validacion = activa ? validarCierreTarea(activa) : null;

  const mostrarExito = (msg: string) => {
    setFeedbackExito(msg);
    setTimeout(() => setFeedbackExito(null), 3200);
  };

  const handleCompletar = () => {
    if (!activa) return;
    const res = completarTarea(activa.id, operador.id);
    if (!res.ok) {
      confirmarAccionPiso('error');
      setFeedbackError(
        res.error || 'Revisá los 2 pasos antes de confirmar la hoja.'
      );
      return;
    }
    confirmarAccionPiso('exito');
    setFeedbackError(null);
    mostrarExito(
      `${activa.codigoDocumentoFisico} completado. Podés tomar tu próxima tarea.`
    );
  };

  const handleAvanzarEtapa = () => {
    if (!activa) return;
    if (!activa.checksFisicos.papelVerificado) {
      confirmarAccionPiso('error');
      setFeedbackError(
        'Primero tocá el Paso 1 para confirmar que tenés la hoja física en mano.'
      );
      return;
    }
    if ((activa.checksFisicos.cantidadCajasBultos ?? 0) <= 0) {
      confirmarAccionPiso('error');
      setFeedbackError(
        'Indicá la cantidad de bultos verificados (Caja 1/N) antes de avanzar.'
      );
      return;
    }
    const transicion = siguienteEtapaOperativa(activa.tipo);
    confirmarAccionPiso('exito');
    setFeedbackError(null);
    avanzarEtapaTarea(activa.id, operador.id);
    if (transicion) {
      mostrarExito(
        `${activa.codigoDocumentoFisico} avanzó a ${TIPOS[transicion.siguienteTipo].corto}.`
      );
    }
  };

  const handleGuardarEnAcopio = (tareaId: string, clienteNombre: string) => {
    if (!activa) return;
    if (!activa.checksFisicos.papelVerificado) {
      confirmarAccionPiso('error');
      setFeedbackError(
        'Confirmá primero que tenés la hoja física en mano (Paso 1).'
      );
      return;
    }
    if ((activa.checksFisicos.cantidadCajasBultos ?? 0) <= 0) {
      confirmarAccionPiso('error');
      setFeedbackError(
        'Indicá la cantidad de bultos empaquetados antes de guardar en acopio.'
      );
      return;
    }
    confirmarAccionPiso('exito');
    setFeedbackError(null);
    guardarEnAcopio(tareaId, `Pulmón Despacho - ${clienteNombre}`, operador.id);
    mostrarExito(
      `✓ ${activa.codigoDocumentoFisico} guardado en acopio para ${clienteNombre}. Puesto liberado para próxima tarea.`
    );
  };

  const handleLiberarAcopio = (tareaId: string) => {
    confirmarAccionPiso('exito');
    setFeedbackError(null);
    liberarDespachoAcopio(tareaId, operador.id);
    mostrarExito(`✓ Pedido entregado a transportista con remito firmado.`);
  };

  const handleFotoSeleccionada = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (ev) => {
        setFotoAdjunta(ev.target?.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleEnviarBloqueo = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activa) return;
    confirmarAccionPiso('bloqueo');
    const notaFoto = fotoAdjunta ? ' [Foto adjunta enviada]' : '';
    reportarBloqueo(
      activa.id,
      motivoSel,
      (detalleBloqueo.trim() || MOTIVOS[motivoSel].ayuda) + notaFoto,
      operador.id
    );
    setDetalleBloqueo('');
    setFotoAdjunta(null);
    setSheetBloqueo(false);
  };

  // Listener global de escáner de código de barras (HID Zebra / Honeywell / pistola láser)
  React.useEffect(() => {
    let buffer = '';
    let lastKeyTime = Date.now();

    const handleKeyDown = (e: KeyboardEvent) => {
      const targetTag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      if (targetTag === 'input' || targetTag === 'textarea') return;

      const currentTime = Date.now();
      const diff = currentTime - lastKeyTime;
      lastKeyTime = currentTime;

      if (e.key === 'Enter') {
        if (buffer.length >= 3) {
          const resultado = interpretarCodigoBarra(buffer);
          if (resultado.tipo === 'PALLET' && activa) {
            actualizarChecks(activa.id, { nroPalletAsignado: resultado.valorNormalizado }, operador.id);
            confirmarAccionPiso('exito');
            mostrarExito(`🏷️ Pallet escaneado: ${resultado.valorNormalizado}`);
          } else if ((resultado.tipo === 'UBICACION_AMU' || resultado.tipo === 'UBICACION_PKC') && activa) {
            actualizarChecks(activa.id, { ubicacionAsignada: resultado.valorNormalizado }, operador.id);
            confirmarAccionPiso('exito');
            mostrarExito(`📍 Ubicación escaneada: ${resultado.valorNormalizado}`);
          } else if (resultado.tipo === 'LEGAJO') {
            const tareaEncontrada = tareas.find(
              (t) => t.codigoDocumentoFisico.toUpperCase().includes(resultado.valorNormalizado)
            );
            if (tareaEncontrada && tareaEncontrada.estado === 'PENDIENTE') {
              iniciarTarea(tareaEncontrada.id, operador.id);
              confirmarAccionPiso('exito');
              mostrarExito(`⚡ Tarea tomada por escáner: ${tareaEncontrada.codigoDocumentoFisico}`);
            }
          }
        }
        buffer = '';
        return;
      }

      // Si pasaron más de 85ms entre caracteres, se descarta el buffer previo (evita tipeo manual lento)
      if (diff > 85) {
        buffer = '';
      }

      if (e.key.length === 1) {
        buffer += e.key;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activa, operador.id, tareas, actualizarChecks, iniciarTarea]);

  const totalPasos = 2;
  const pasosListos = activa
    ? (activa.checksFisicos.papelVerificado ? 1 : 0) +
      ((activa.checksFisicos.cantidadCajasBultos ?? 0) > 0 ? 1 : 0)
    : 0;
  const pctPasos = Math.round((pasosListos / totalPasos) * 100);

  const avisoSupervisionOperador = notificaciones.find(
    (n) => n.operadorDestinoId === operador.id && !n.leida
  );

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      {/* Notificación Prioritaria de Supervisión para el Operador */}
      {avisoSupervisionOperador && (
        <div className="rounded-[14px] bg-[#243016] text-white p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm border border-[#3B4D1F] animate-fade-up">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <SittoIcon name="confirmar" className="w-4 h-4 text-[#B4D927] shrink-0 mt-0.5 sm:mt-0" />
            <div className="min-w-0">
              <span className="text-[11px] font-bold text-[#B4D927] uppercase tracking-wider block">
                Supervisión respondió a tu reporte
              </span>
              <p className="text-[13px] sm:text-[14px] font-medium leading-snug mt-0.5">
                {avisoSupervisionOperador.mensaje}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => marcarNotificacionLeida(avisoSupervisionOperador.id)}
            className="w-full sm:w-auto px-3.5 py-2 sm:py-1.5 rounded-[8px] bg-white text-tinta text-[12px] font-bold hover:bg-[#EFECE6] border border-[#E4E2DD] transition-colors cursor-pointer shrink-0 text-center"
          >
            Entendido
          </button>
        </div>
      )}

      {/* ====================================================================
          1. CABECERA DEL OPERADOR Y NAVEGACIÓN DE SUB-VISTAS ENFOCADAS
         ==================================================================== */}
      <section className="card p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-[10px] bg-[#0E1210] text-white flex items-center justify-center text-[13px] font-bold shrink-0">
              {operador.iniciales}
            </div>
            <div className="min-w-0">
              <span className="eyebrow text-stone-500 block">
                MI PUESTO DE TRABAJO
              </span>
              <h1 className="text-[20px] sm:text-[22px] font-bold text-tinta tracking-tight truncate">
                {operador.nombre}
              </h1>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto">
            <div className="relative flex items-center w-full sm:w-auto">
              <select
                aria-label="Cambiar operador"
                value={operador.id}
                onChange={(e) => {
                  setOperador(e.target.value);
                  setFeedbackError(null);
                }}
                className="w-full appearance-none min-h-[38px] pl-3 pr-8 rounded-[8px] bg-[#EFECE6] hover:bg-[#E4E2DD] border border-[#E4E2DD] hover:border-[#CFCBC2] text-[12px] font-semibold text-tinta cursor-pointer transition-colors focus:outline-none focus:border-[#6E8B14] truncate"
              >
                {operadores.map((op) => (
                  <option key={op.id} value={op.id}>
                    Soy {op.nombre}
                  </option>
                ))}
              </select>
              <SittoIcon
                name="abajo"
                className="w-3.5 h-3.5 text-stone-500 absolute right-2.5 pointer-events-none"
              />
            </div>

            <div className="relative flex items-center w-full sm:w-auto">
              <select
                aria-label="Cambiar zona donde estoy"
                value={operador.zonaActual}
                onChange={(e) =>
                  cambiarZonaOperador(operador.id, e.target.value as ZonaId)
                }
                className="w-full appearance-none min-h-[38px] pl-3 pr-8 rounded-[8px] bg-[#EFECE6] hover:bg-[#E4E2DD] border border-[#E4E2DD] hover:border-[#CFCBC2] text-tinta text-[12px] font-semibold cursor-pointer transition-colors focus:outline-none focus:border-[#6E8B14] truncate"
              >
                {ORDEN_ZONAS.map((zId) => (
                  <option key={zId} value={zId}>
                    {ZONAS[zId].corto}
                  </option>
                ))}
              </select>
              <SittoIcon
                name="abajo"
                className="w-3.5 h-3.5 text-stone-500 absolute right-2.5 pointer-events-none"
              />
            </div>
          </div>
        </div>

        {/* Selector de Vistas Separadas (El usuario se concentra en 1 sola cosa a la vez) */}
        <div className="grid grid-cols-3 gap-1 bg-[#EFECE6] p-1 rounded-[10px] border border-[#E4E2DD]">
          <button
            type="button"
            onClick={() => setSubVista('PROGRESO')}
            className={`min-h-[38px] px-1.5 sm:px-2 py-1.5 rounded-[7px] text-[11px] sm:text-[12px] whitespace-nowrap transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
              subVista === 'PROGRESO'
                ? 'bg-[#0E1210] text-white font-semibold shadow-2xs'
                : 'text-stone-600 hover:text-tinta font-medium'
            }`}
          >
            <span>En curso</span>
            {activa && (
              <span
                className={`px-1.5 py-0.2 rounded-[4px] text-[10px] font-bold tabular-nums ${
                  subVista === 'PROGRESO'
                    ? 'bg-[#1F2421] text-[#B4D927]'
                    : 'bg-[#EFECE6] text-stone-700'
                }`}
              >
                1
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSubVista('PENDIENTES')}
            className={`min-h-[38px] px-1.5 sm:px-2 py-1.5 rounded-[7px] text-[11px] sm:text-[12px] whitespace-nowrap transition-colors cursor-pointer flex items-center justify-center gap-1.5 tabular-nums ${
              subVista === 'PENDIENTES'
                ? 'bg-[#0E1210] text-white font-semibold shadow-2xs'
                : 'text-stone-600 hover:text-tinta font-medium'
            }`}
          >
            <span className="sm:hidden">Pendientes</span>
            <span className="hidden sm:inline">Qué me falta</span>
            <span
              className={`px-1.5 py-0.2 rounded-[5px] text-[10px] sm:text-[11px] font-bold ${
                subVista === 'PENDIENTES'
                  ? 'bg-[#6E8B14] text-white'
                  : 'bg-white border border-[#E4E2DD] text-stone-700'
              }`}
            >
              {pendientes.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSubVista('PLANO_GUIA')}
            className={`min-h-[38px] px-1.5 sm:px-2 py-1.5 rounded-[7px] text-[11px] sm:text-[12px] whitespace-nowrap transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
              subVista === 'PLANO_GUIA'
                ? 'bg-[#0E1210] text-white font-semibold shadow-2xs'
                : 'text-stone-600 hover:text-tinta font-medium'
            }`}
          >
            <span className="sm:hidden">Estanterías</span>
            <span className="hidden sm:inline">Guía de estanterías</span>
          </button>
        </div>
      </section>

      {/* Avisos de estado */}
      {feedbackExito && (
        <div className="rounded-card bg-[#243016] text-white p-4 flex items-center gap-3 border border-[#3B4D1F]">
          <div className="w-8 h-8 rounded-[8px] bg-[#6E8B14] flex items-center justify-center shrink-0">
            <SittoIcon name="confirmar" className="w-4 h-4 text-white" />
          </div>
          <p className="text-[13px] font-medium leading-snug">{feedbackExito}</p>
        </div>
      )}

      {feedbackError && (
        <div className="rounded-card bg-[#FEE4E2] border border-[#FDA29B] p-4 text-[#B42318] text-[13px] font-semibold flex items-center justify-between gap-2">
          <span>{feedbackError}</span>
          <button
            type="button"
            onClick={() => setFeedbackError(null)}
            className="p-1.5 rounded-[6px] bg-white border border-[#FDA29B] text-[#B42318] cursor-pointer"
          >
            <SittoIcon name="cerrar" className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ====================================================================
          VISTA 1: EN CURSO (SOLO ACTUALIZAR EL PROGRESO DE LA TAREA ACTIVA)
         ==================================================================== */}
      {subVista === 'PROGRESO' && (
        <>
          {activa ? (
            <div className="space-y-5">
              {/* Tarjeta Hero Sólida del Documento Activo (#0E1210 Stone 950) */}
              <section
                className={`rounded-[16px] p-4 sm:p-6 space-y-4 bg-[#0E1210] text-white ${
                  activa.estado === 'BLOQUEADA'
                    ? 'border-2 border-[#B42318] shadow-pop'
                    : 'border border-[#1F2421] shadow-2xs'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-7 h-7 rounded-[7px] flex items-center justify-center shrink-0 border ${
                        activa.estado === 'BLOQUEADA'
                          ? 'bg-[#1F2421] border-[#7A1C1C]'
                          : 'bg-[#243016] border-[#3B4D1F]'
                      }`}
                    >
                      <SittoIcon
                        name={activa.estado === 'BLOQUEADA' ? 'alerta' : TIPOS[activa.tipo].icono}
                        className={`w-4 h-4 ${
                          activa.estado === 'BLOQUEADA' ? 'text-[#FF5C5C]' : 'text-[#B4D927]'
                        }`}
                      />
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                      <span className="eyebrow text-stone-300">
                        PASO {TIPOS[activa.tipo].etapaNumero}
                      </span>
                      <span className="text-stone-500 text-[10px]">/</span>
                      <span
                        className={`eyebrow font-bold truncate ${
                          activa.estado === 'BLOQUEADA' ? 'text-[#FF8080]' : 'text-[#B4D927]'
                        }`}
                      >
                        {TIPOS[activa.tipo].corto.toUpperCase()}
                      </span>
                    </div>
                  </div>

                  <span
                    className={`px-2.5 py-1 rounded-[7px] text-[11px] sm:text-[12px] font-semibold tabular-nums whitespace-nowrap shrink-0 border ${
                      activa.estado === 'BLOQUEADA'
                        ? 'bg-[#1F2421] border-[#7A1C1C] text-[#FF5C5C] font-bold'
                        : 'bg-[#1F2421] border-[#353734] text-stone-300'
                    }`}
                  >
                    {activa.estado === 'BLOQUEADA'
                      ? `En espera · ${minutosBloqueoActivo(activa)}m`
                      : `Activo · ${minutosTarea(activa)}m`}
                  </span>
                </div>

                {/* Sub-tarjeta Blanca: Solo el documento y su descripción clara */}
                <div className="rounded-[12px] bg-white text-tinta p-4 sm:p-5 space-y-3 border border-[#E4E2DD]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <SittoCelda
                        tone="monte"
                        className="w-6 h-6 rounded-[5px] shrink-0"
                      />
                      <h2 className="text-[18px] sm:text-[22px] font-bold tracking-tight text-tinta truncate">
                        {activa.codigoDocumentoFisico}
                      </h2>
                    </div>
                    <span className="px-2.5 py-1 rounded-[6px] bg-[#EFECE6] border border-[#E4E2DD] text-[11px] font-semibold text-stone-700 whitespace-nowrap shrink-0">
                      {activa.cliente || 'Roche Diagnostics'}
                    </span>
                  </div>

                  <p className="text-[13px] sm:text-[14px] font-normal text-tinta leading-snug">
                    {activa.titulo}
                  </p>

                  {/* Cajas de Datos (Pallet + Lugar asignado en 2 columnas con fuente única) */}
                  <div className="grid grid-cols-2 gap-2.5 pt-1">
                    <div className="p-3 rounded-[10px] bg-[#EFECE6] border border-[#E4E2DD] space-y-1 min-w-0">
                      <span className="text-[10px] sm:text-[11px] text-stone-500 font-semibold block truncate">
                        Número de pallet
                      </span>
                      <span className="font-sans tabular-nums text-[14px] sm:text-[16px] font-bold text-tinta block tracking-tight truncate">
                        {activa.checksFisicos.nroPalletAsignado || 'ROCH0118'}
                      </span>
                    </div>

                    <div className="p-3 rounded-[10px] bg-[#EFECE6] border border-[#E4E2DD] space-y-1 min-w-0">
                      <span className="text-[10px] sm:text-[11px] text-stone-500 font-semibold block truncate">
                        {activa.checksFisicos.ubicacionAsignada?.startsWith('PKC')
                          ? 'Cámara de Frío'
                          : 'Almacén Seco'}
                      </span>
                      <span className="font-sans tabular-nums text-[14px] sm:text-[16px] font-bold text-tinta block tracking-tight truncate">
                        {activa.checksFisicos.ubicacionAsignada || 'AMU-003-011-003'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Respuesta Oficial de Supervisión (Visible, Legible y Sólida) */}
                {activa.notasLiderazgo && (
                  <div className="rounded-[12px] bg-[#ECF4CE] border border-[#8FB31A] p-4 space-y-2 text-tinta">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="w-5 h-5 rounded-[5px] bg-[#6E8B14] text-white flex items-center justify-center shrink-0">
                          <SittoIcon name="confirmar" className="w-3 h-3" />
                        </span>
                        <span className="text-[11px] font-bold text-[#243016] uppercase tracking-wider">
                          Respuesta de supervisión
                        </span>
                      </div>
                      <span className="px-2 py-0.5 rounded-[5px] bg-white border border-[#D8E99D] text-[#243016] text-[11px] font-bold">
                        Confirmado
                      </span>
                    </div>
                    <div className="bg-white rounded-[8px] p-3 border border-[#D8E99D]">
                      <p className="text-[15px] sm:text-[16px] font-bold text-tinta leading-snug">
                        &ldquo;{activa.notasLiderazgo}&rdquo;
                      </p>
                    </div>
                    <p className="text-[11px] text-stone-700 font-medium">
                      Podés continuar con la tarea siguiendo esta indicación.
                    </p>
                  </div>
                )}

                {activa.estado === 'BLOQUEADA' && (
                  <div className="rounded-[14px] bg-[#FEF3F2] border border-[#FDA29B] text-tinta p-4 sm:p-5 space-y-3.5 shadow-sm animate-fade-up">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[8px] bg-[#FEE4E2] border border-[#FDA29B] text-[#B42318] text-[12px] font-bold shadow-2xs">
                        <SittoIcon name="alerta" className="w-3.5 h-3.5 text-[#B42318] shrink-0" />
                        <span>Requiere atención de supervisión</span>
                      </span>
                      <span className="text-[11px] font-semibold text-[#B42318]">
                        Tiempo de parada pausado sin penalización
                      </span>
                    </div>

                    <div className="space-y-1 bg-white p-3.5 rounded-[10px] border border-[#FDA29B]/60">
                      <p className="text-[14px] font-bold text-tinta">
                        {activa.motivoBloqueo
                          ? MOTIVOS[activa.motivoBloqueo].etiqueta
                          : 'Diferencia reportada en piso'}
                      </p>
                      <p className="text-[13px] text-stone-600 font-normal leading-relaxed">
                        {activa.detalleBloqueo ||
                          'Aviso transmitido a Manila y Liz. Podés aguardar su respuesta o tomar otra tarea disponible.'}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setSubVista('PENDIENTES')}
                        className="min-h-[44px] px-3.5 rounded-[10px] bg-white hover:bg-stone-50 border border-[#E4E2DD] text-tinta text-[13px] font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors shadow-2xs"
                      >
                        <SittoIcon name="buscar" className="w-3.5 h-3.5 text-stone-500" />
                        <span>Ver otras tareas pendientes</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          confirmarAccionPiso('exito');
                          destrabarTarea(
                            activa.id,
                            'Resuelto y verificado en piso con supervisión'
                          );
                        }}
                        className="min-h-[44px] px-3.5 rounded-[10px] bg-[#B42318] hover:bg-[#911d13] text-white text-[13px] font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors shadow-2xs"
                      >
                        <SittoIcon name="confirmar" className="w-3.5 h-3.5 text-white" />
                        <span>Ya lo resolvimos, continuar</span>
                      </button>
                    </div>
                  </div>
                )}
              </section>

              {/* Verificación Rápida Limpia (Solo los 2 pasos físicos esenciales) */}
              <section className="card p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <span className="eyebrow text-stone-500">
                      PASOS OBLIGATORIOS
                    </span>
                    <h3 className="text-[18px] font-bold text-tinta mt-1">
                      Completá estos 2 pasos
                    </h3>
                  </div>

                  <div className="w-11 h-11 rounded-[10px] bg-[#ECF4CE] border border-[#D8E99D] flex items-center justify-center shrink-0 tabular-nums">
                    <span className="text-[13px] font-bold text-[#243016]">
                      {pasosListos}/2
                    </span>
                  </div>
                </div>

                {/* PASO 1: CONFIRMAR HOJA IMPRESA EN MANO */}
                <button
                  type="button"
                  onClick={() => {
                    confirmarAccionPiso('click');
                    actualizarChecks(
                      activa.id,
                      { papelVerificado: !activa.checksFisicos.papelVerificado },
                      operador.id
                    );
                    setFeedbackError(null);
                  }}
                  className={`w-full p-4 rounded-[12px] border text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                    activa.checksFisicos.papelVerificado
                      ? 'bg-[#F7FAEB] border-[#6E8B14] text-tinta'
                      : 'bg-[#EFECE6] border-[#E4E2DD] text-tinta hover:border-[#CFCBC2]'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-7 h-7 rounded-[7px] flex items-center justify-center shrink-0 ${
                        activa.checksFisicos.papelVerificado
                          ? 'bg-[#6E8B14] text-white font-bold'
                          : 'bg-white border border-[#E4E2DD] text-transparent'
                      }`}
                    >
                      <SittoIcon name="confirmar" className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-[15px] font-semibold text-tinta">
                        1. Tengo la hoja impresa en mano
                      </p>
                      <p className="text-[12px] text-stone-600 font-normal">
                        Verificando con papel físico {activa.codigoDocumentoFisico}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`px-3 py-1 rounded-[6px] text-[11px] font-bold shrink-0 ${
                      activa.checksFisicos.papelVerificado
                        ? 'bg-[#6E8B14] text-white'
                        : 'bg-white text-stone-700 border border-[#E4E2DD]'
                    }`}
                  >
                    {activa.checksFisicos.papelVerificado ? 'Listo' : 'Tocar'}
                  </span>
                </button>

                {/* PASO 2: CANTIDAD DE BULTOS / PAQUETES (CAJA 1/N) */}
                <div className="p-4 rounded-[12px] bg-[#EFECE6] border border-[#E4E2DD] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-[15px] font-semibold text-tinta">
                        2. ¿Cuántas cajas o bultos contaste?
                      </p>
                      <p className="text-[12px] text-stone-600 font-normal">
                        Contá los paquetes o cajas físicas recibidas
                      </p>
                    </div>
                    {(activa.checksFisicos.cantidadCajasBultos ?? 0) > 0 && (
                      <span className="px-2.5 py-1 rounded-[6px] bg-white border border-[#E4E2DD] text-tinta text-[12px] font-semibold tabular-nums">
                        {activa.checksFisicos.cantidadCajasBultos} bultos
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-3 bg-white p-2 rounded-[12px] border border-[#E4E2DD]">
                    <button
                      type="button"
                      onClick={() => {
                        confirmarAccionPiso('click');
                        actualizarChecks(
                          activa.id,
                          {
                            cantidadCajasBultos: Math.max(
                              0,
                              (activa.checksFisicos.cantidadCajasBultos ?? 0) - 1
                            ),
                          },
                          operador.id
                        );
                      }}
                      aria-label="Restar 1 bulto"
                      className="w-12 h-12 rounded-[10px] bg-[#EFECE6] hover:bg-stone-200 text-tinta border border-[#E4E2DD] text-[22px] font-normal flex items-center justify-center cursor-pointer transition-colors"
                    >
                      −
                    </button>

                    <div className="text-center tabular-nums">
                      <span className="text-[30px] font-bold text-tinta leading-none block">
                        {activa.checksFisicos.cantidadCajasBultos ?? 0}
                      </span>
                      <span className="text-[11px] font-medium text-stone-500">
                        bultos contados
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        confirmarAccionPiso('click');
                        actualizarChecks(
                          activa.id,
                          {
                            cantidadCajasBultos:
                              (activa.checksFisicos.cantidadCajasBultos ?? 0) + 1,
                          },
                          operador.id
                        );
                        setFeedbackError(null);
                      }}
                      aria-label="Sumar 1 bulto"
                      className="w-12 h-12 rounded-[10px] bg-oliva hover:bg-[#556D10] text-white text-[24px] font-bold flex items-center justify-center cursor-pointer shadow-sm transition-colors"
                    >
                      +
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {[1, 4, 6, 10, 12, 18, 24].map((n) => {
                      const sel = activa.checksFisicos.cantidadCajasBultos === n;
                      return (
                        <button
                          key={n}
                          type="button"
                          onClick={() => {
                            confirmarAccionPiso('click');
                            actualizarChecks(
                              activa.id,
                              { cantidadCajasBultos: n },
                              operador.id
                            );
                            setFeedbackError(null);
                          }}
                          className={`min-h-[36px] px-3 py-1.5 rounded-[8px] text-[12px] font-semibold transition-colors cursor-pointer tabular-nums ${
                            sel
                              ? 'bg-tinta text-white'
                              : 'bg-white border border-[#E4E2DD] text-tinta hover:bg-stone-50'
                          }`}
                        >
                          {n === 1 ? '1 bulto' : `${n} bultos`}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Asignación de Pallet y Ubicación WMS con opción rápida de cambiar */}
                <div className="p-3 sm:p-3.5 rounded-[12px] bg-[#EFECE6] border border-[#E4E2DD] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
                  <div className="min-w-0">
                    <span className="text-[11px] text-stone-500 font-semibold block leading-none mb-1">
                      Pallet y lugar asignado
                    </span>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-sans tabular-nums text-[13px] sm:text-[14px] font-bold text-tinta">
                        {activa.checksFisicos.nroPalletAsignado || 'ROCH0118'}
                      </span>
                      <span className="text-stone-400 font-medium">/</span>
                      <span className="font-sans tabular-nums text-[13px] sm:text-[14px] font-bold text-tinta">
                        {activa.checksFisicos.ubicacionAsignada || 'AMU-003-011-003'}
                      </span>
                      <span className="px-2 py-0.5 rounded-[5px] text-[10px] font-semibold tracking-wide uppercase bg-white border border-[#E4E2DD] text-stone-700">
                        {activa.checksFisicos.ubicacionAsignada?.startsWith('PKC')
                          ? 'Cámara Frío'
                          : 'Almacén Seco'}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSubVista('PLANO_GUIA')}
                    className="w-full sm:w-auto min-h-[36px] sm:min-h-[32px] px-3 py-1 rounded-[7px] bg-white border border-[#E4E2DD] hover:border-stone-400 text-tinta text-[12px] font-semibold transition-colors cursor-pointer shrink-0 inline-flex items-center justify-center gap-1.5 shadow-2xs"
                  >
                    <span>Ver estantería</span>
                    <SittoIcon name="abajo" className="w-3 h-3 text-stone-500" />
                  </button>
                </div>

                {/* Barra de progreso limpia */}
                <div className="space-y-1">
                  <div className="flex justify-between text-[12px] tabular-nums">
                    <span className="text-stone-600 font-medium">
                      Pasos verificados
                    </span>
                    <span className="font-bold text-[#243016]">
                      {pasosListos} de 2 ({pctPasos}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#EFECE6] overflow-hidden">
                    <div
                      className="h-full bg-oliva rounded-full transition-all"
                      style={{ width: `${pctPasos}%` }}
                    />
                  </div>
                </div>
              </section>

              {/* Botones Dinámicos de Resolución (Bioanálisis / Acopio / Legajo / Picking) */}
              <section className="space-y-2.5">
                {determinarAccionesDinamicas(activa).map((accion) => {
                  const onClick = () => {
                    if (accion.tipoAccion === 'ACOPIO') {
                      handleGuardarEnAcopio(
                        activa.id,
                        activa.cliente || 'Bioanálisis'
                      );
                    } else if (accion.tipoAccion === 'LIBERAR') {
                      handleLiberarAcopio(activa.id);
                    } else if (accion.tipoAccion === 'AVANZAR') {
                      handleAvanzarEtapa();
                    } else {
                      handleCompletar();
                    }
                  };

                  const esPrimario = accion.tono === 'oliva';

                  return (
                    <button
                      key={accion.id}
                      type="button"
                      onClick={onClick}
                      className={`w-full min-h-[52px] rounded-[12px] text-[15px] sm:text-[16px] font-bold flex flex-col items-center justify-center p-3 transition-colors cursor-pointer ${
                        esPrimario
                          ? 'bg-[#6E8B14] hover:bg-[#556D10] text-white'
                          : validacion?.listo
                          ? 'bg-[#0E1210] hover:bg-[#243016] text-white font-semibold'
                          : 'bg-white border border-[#E4E2DD] text-stone-700 hover:bg-[#EFECE6]'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <SittoIcon
                          name={accion.icono}
                          className={`w-4 h-4 shrink-0 ${
                            esPrimario ? 'text-white' : 'text-current'
                          }`}
                        />
                        <span>{accion.etiqueta}</span>
                      </div>
                      {accion.subtitulo && (
                        <span
                          className={`text-[11px] font-normal mt-0.5 ${
                            esPrimario
                              ? 'text-[#ECF4CE]'
                              : validacion?.listo
                              ? 'text-stone-300'
                              : 'text-stone-500'
                          }`}
                        >
                          {accion.subtitulo}
                        </span>
                      )}
                    </button>
                  );
                })}

                {/* Guía Preventiva Proactiva (Poka-Yoke): qué falta para habilitar cierre */}
                {!validacion?.listo && (
                  <div className="rounded-[10px] bg-[#EFECE6] border border-[#E4E2DD] p-2.5 px-3 flex items-center justify-between gap-2 text-stone-700 text-[12px] shadow-2xs">
                    <div className="flex items-center gap-2">
                      <SittoIcon name="confirmar" className="w-3.5 h-3.5 text-[#6E8B14] shrink-0" />
                      <span>
                        Para completar:{' '}
                        <strong className="text-tinta">{validacion?.faltantes.join(' y ')}</strong>
                      </span>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setSheetBloqueo(true)}
                  className="w-full min-h-[48px] rounded-[12px] bg-white border-[1.5px] border-[#FDA29B] text-[#B42318] hover:bg-[#FEE4E2] text-[13px] sm:text-[14px] font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer px-4 shadow-2xs"
                >
                  <span className="w-5 h-5 rounded-full bg-[#B42318] text-white flex items-center justify-center text-[11px] font-bold shrink-0">
                    !
                  </span>
                  <span>¿Hay algún problema? Avisar a supervisión</span>
                </button>
              </section>
            </div>
          ) : (
            <section className="card p-6 text-center space-y-3.5 bg-white border border-[#E4E2DD] shadow-2xs">
              <div className="w-12 h-12 rounded-[12px] bg-[#EFECE6] border border-[#E4E2DD] mx-auto flex items-center justify-center">
                <SittoIcon name="confirmar" className="w-6 h-6 text-[#6E8B14]" />
              </div>
              <h2 className="text-[20px] font-bold text-tinta">Sin tarea en curso</h2>
              <p className="text-[13px] text-stone-600 font-normal max-w-sm mx-auto">
                Pasá a la pestaña de tareas pendientes para elegir tu próximo trabajo.
              </p>
              <button
                type="button"
                onClick={() => setSubVista('PENDIENTES')}
                className="min-h-[44px] px-5 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[13px] font-semibold cursor-pointer transition-colors shadow-2xs"
              >
                Ver qué tareas me faltan ({pendientes.length})
              </button>
            </section>
          )}
        </>
      )}

      {/* ====================================================================
          VISTA 2: QUÉ ME FALTA (LISTA DE PENDIENTES Y COMPLETADAS HOY)
         ==================================================================== */}
      {subVista === 'PENDIENTES' && (
        <div className="space-y-4">
          <section className="card p-4 sm:p-5 space-y-3.5">
            <div className="flex items-center justify-between">
              <div>
                <span className="eyebrow text-stone-500 block">
                  TAREAS ASIGNADAS
                </span>
                <h2 className="text-[18px] font-bold text-tinta mt-1">
                  Tareas por hacer ({pendientes.length})
                </h2>
              </div>
              <span className="px-2.5 py-1 rounded-[6px] bg-[#ECF4CE] text-[#243016] text-[11px] font-semibold">
                1 toque para comenzar
              </span>
            </div>

            {pendientes.length === 0 ? (
              <div className="rounded-[12px] bg-[#EFECE6] border border-[#E4E2DD] p-6 text-center">
                <p className="text-[13px] text-stone-500 font-normal">
                  No tenés tareas pendientes por hacer en este momento.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {pendientes.map((t) => (
                  <div
                    key={t.id}
                    className="p-4 rounded-[12px] bg-[#EFECE6] border border-[#E4E2DD] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-[14px] font-bold text-tinta">
                          {t.codigoDocumentoFisico}
                        </h4>
                        <span className="px-2 py-0.5 rounded-[5px] bg-white border border-[#E4E2DD] text-[11px] font-semibold text-tinta">
                          {TIPOS[t.tipo].corto}
                        </span>
                        {t.cliente && (
                          <span className="text-[11px] text-stone-500 font-medium">
                            ({t.cliente})
                          </span>
                        )}
                      </div>
                      <p className="text-[13px] font-normal text-tinta truncate">
                        {t.titulo}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        iniciarTarea(t.id, operador.id);
                        setSubVista('PROGRESO');
                      }}
                      className="min-h-[40px] px-4 rounded-[9px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12px] font-semibold shrink-0 cursor-pointer transition-colors"
                    >
                      Comenzar tarea
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Entregas en Acopio de Despacho (ej. Bioanálisis en espera de chofer) */}
          {enAcopio.length > 0 && (
            <section className="card p-4 sm:p-5 space-y-3 border border-[#E4E2DD] bg-white">
              <div className="flex items-center justify-between">
                <div>
                  <span className="eyebrow text-stone-500 block">
                    ZONA DE SALIDA
                  </span>
                  <h3 className="text-[16px] font-bold text-tinta mt-1">
                    Entregas listas para retirar ({enAcopio.length})
                  </h3>
                </div>
                <span className="px-2 py-0.5 rounded-[5px] bg-[#EFECE6] border border-[#E4E2DD] text-stone-700 text-[11px] font-semibold">
                  Esperando chofer
                </span>
              </div>

              <div className="space-y-2">
                {enAcopio.map((t) => (
                  <div
                    key={t.id}
                    className="p-3.5 rounded-[12px] bg-white border border-[#E4E2DD] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-[#6E8B14] shrink-0" />
                        <h4 className="text-[14px] font-bold text-tinta">
                          {t.codigoDocumentoFisico}
                        </h4>
                        <span className="px-2 py-0.5 rounded-[5px] bg-[#EFECE6] text-[11px] font-semibold text-stone-700">
                          {t.cliente || 'Bioanálisis'}
                        </span>
                      </div>
                      <p className="text-[12px] text-stone-600 mt-0.5 truncate">
                        {t.destinoAcopio || 'Zona de salida'} — {t.checksFisicos.cantidadCajasBultos || 1} bultos listos
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleLiberarAcopio(t.id)}
                      className="min-h-[36px] px-3.5 py-1.5 rounded-[8px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12px] font-semibold shrink-0 flex items-center gap-1.5 cursor-pointer"
                    >
                      <SittoIcon name="camion" className="w-3.5 h-3.5 text-white" />
                      <span>Entregar</span>
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="card p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="eyebrow text-stone-500">
                TAREAS COMPLETADAS HOY ({completadasHoy.length})
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1F7A4C]">
                <SittoIcon name="confirmar" className="w-3 h-3" />
                <span>Cerradas con firma</span>
              </span>
            </div>

            {completadasHoy.length === 0 ? (
              <p className="text-[13px] text-stone-500 py-3 font-normal">
                Aún no cerraste tareas en este turno.
              </p>
            ) : (
              <div className="divide-y divide-[#E4E2DD]">
                {completadasHoy.map((t) => (
                  <div
                    key={t.id}
                    className="py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-2"
                  >
                    <div>
                      <p className="text-[14px] font-semibold text-tinta">
                        {t.codigoDocumentoFisico} —{' '}
                        <span className="font-normal text-stone-600">
                          {TIPOS[t.tipo].corto}
                        </span>
                      </p>
                      <p className="text-[12px] text-stone-500">
                        {t.checksFisicos.cantidadCajasBultos || 1} bultos verificados
                      </p>
                    </div>
                    <span className="px-2.5 py-1 rounded-[6px] bg-[#E9F5EE] border border-[#A6DEC0] text-[#1F7A4C] text-[11px] font-semibold">
                      Completada
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ====================================================================
          VISTA 3: GUÍA VISUAL DE RACKS Y UBICACIONES (PLANO INTERACTIVO)
         ==================================================================== */}
      {subVista === 'PLANO_GUIA' && (
        <PlanoAlmacenView
          ubicacionInicial={
            activa?.checksFisicos.ubicacionAsignada || 'AMU-001-021-003'
          }
          compacto
        />
      )}

      {/* ====================================================================
          MODAL / SHEET PARA AVISAR PROBLEMA A SUPERVISIÓN
         ==================================================================== */}
      {sheetBloqueo && activa && (
        <div
          className="fixed inset-0 z-50 bg-[#0E1210]/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleEnviarBloqueo}
            className="w-full max-w-md max-h-[88dvh] sm:max-h-[88vh] rounded-t-[20px] sm:rounded-[16px] bg-white border border-[#E4E2DD] flex flex-col overflow-hidden shadow-pop animate-sheet-up"
          >
            <div className="shrink-0 px-5 pt-4 pb-3 border-b border-[#E4E2DD] flex items-center justify-between bg-white">
              <div>
                <span className="eyebrow text-vino">
                  AVISAR A SUPERVISIÓN
                </span>
                <h3 className="text-[17px] sm:text-[19px] font-bold text-tinta mt-1">
                  ¿Qué inconveniente tuviste con {activa.codigoDocumentoFisico}?
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSheetBloqueo(false)}
                className="w-8 h-8 rounded-[8px] bg-[#EFECE6] hover:bg-[#E4E2DD] flex items-center justify-center text-stone-600 hover:text-tinta cursor-pointer shrink-0"
              >
                <SittoIcon name="cerrar" className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4 space-y-4">
              <div className="space-y-2">
                {ORDEN_MOTIVOS.map((mKey) => {
                  const m = MOTIVOS[mKey];
                  const sel = motivoSel === mKey;
                  return (
                    <button
                      key={mKey}
                      type="button"
                      onClick={() => setMotivoSel(mKey)}
                      className={`w-full p-3.5 rounded-[12px] border text-left flex items-start gap-3 transition-colors cursor-pointer ${
                        sel
                          ? 'bg-vino text-white border-vino'
                          : 'bg-[#EFECE6] text-tinta border-[#E4E2DD] hover:border-[#CFCBC2]'
                      }`}
                    >
                      <SittoIcon
                        name={m.icono}
                        className={`w-5 h-5 shrink-0 mt-0.5 ${
                          sel ? 'text-white' : 'text-vino'
                        }`}
                      />
                      <div>
                        <p className="text-[14px] font-semibold">{m.etiqueta}</p>
                        <p
                          className={`text-[12px] font-normal ${
                            sel ? 'text-[#FEE4E2]' : 'text-stone-600'
                          }`}
                        >
                          {m.ayuda}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div>
                <label
                  htmlFor="input-detalle-diferencia"
                  className="block text-[12px] font-semibold text-stone-600 mb-1"
                >
                  Detalle o aclaración breve (opcional)
                </label>
                <input
                  id="input-detalle-diferencia"
                  type="text"
                  value={detalleBloqueo}
                  onChange={(e) => setDetalleBloqueo(e.target.value)}
                  placeholder="Escribí una nota para supervisión..."
                  className="w-full min-h-[44px] px-3.5 rounded-[10px] bg-[#EFECE6] focus:bg-white border border-[#E4E2DD] text-[14px] text-tinta font-normal"
                />
              </div>

              {/* Adjuntar foto de evidencia: Cámara o Galería */}
              <div className="space-y-1.5 pt-0.5">
                <span className="block text-[12px] font-semibold text-stone-600">
                  Foto del problema (opcional)
                </span>

                <input
                  ref={camaraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleFotoSeleccionada}
                  className="hidden"
                  id="input-camara-piso"
                />
                <input
                  ref={archivoInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFotoSeleccionada}
                  className="hidden"
                  id="input-archivo-piso"
                />

                {!fotoAdjunta ? (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => camaraInputRef.current?.click()}
                      className="min-h-[44px] px-3 py-2 rounded-[10px] bg-[#EFECE6] hover:bg-[#E4E2DD] border border-[#E4E2DD] hover:border-[#CFCBC2] text-[12px] font-semibold text-tinta flex items-center justify-center gap-2 cursor-pointer transition-colors"
                    >
                      <SittoIcon name="foco" className="w-4 h-4 text-stone-600" />
                      <span>Sacar foto con cámara</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => archivoInputRef.current?.click()}
                      className="min-h-[44px] px-3 py-2 rounded-[10px] bg-[#EFECE6] hover:bg-[#E4E2DD] border border-[#E4E2DD] hover:border-[#CFCBC2] text-[12px] font-semibold text-tinta flex items-center justify-center gap-2 cursor-pointer transition-colors"
                    >
                      <SittoIcon name="consumo" className="w-4 h-4 text-stone-600" />
                      <span>Elegir de la galería</span>
                    </button>
                  </div>
                ) : (
                  <div className="p-3 rounded-[12px] bg-[#ECF4CE] border border-[#8FB31A] flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={fotoAdjunta}
                        alt="Foto adjunta"
                        className="w-12 h-12 rounded-[8px] object-cover border border-[#D8E99D] shrink-0 bg-white"
                      />
                      <div className="min-w-0">
                        <span className="text-[12px] font-bold text-tinta block truncate">
                          Foto adjunta
                        </span>
                        <span className="text-[10px] text-[#243016] font-semibold block">
                          Se enviará directamente a supervisión
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setFotoAdjunta(null)}
                      className="px-2.5 py-1 rounded-[6px] bg-white border border-[#FDA29B] text-[#B42318] text-[11px] font-bold hover:bg-vino hover:text-white transition-colors cursor-pointer shrink-0"
                    >
                      Quitar
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="shrink-0 px-5 py-3.5 border-t border-[#E4E2DD] bg-white grid grid-cols-2 gap-2.5 safe-bottom">
              <button
                type="button"
                onClick={() => setSheetBloqueo(false)}
                className="min-h-[46px] rounded-[10px] bg-[#EFECE6] hover:bg-[#E4E2DD] text-tinta text-[14px] font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="min-h-[46px] rounded-[10px] bg-vino hover:bg-[#0E1210] text-white text-[14px] font-semibold cursor-pointer"
              >
                Enviar aviso
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
