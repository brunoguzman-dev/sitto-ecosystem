'use client';

import React, { useEffect, useState } from 'react';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';
import { SittoIcon } from '@/components/brand/SittoIcon';
import { ZONAS } from '@/data/sitto-catalog';
import { tareaActivaDeOperador } from '@/lib/ops-logic';
import { abrirInstaladorApp } from '@/components/PwaRegistrar';

interface ModalCambioRolProps {
  abierto: boolean;
  onClose: () => void;
  onOpenNuevaTarea?: () => void;
  onOpenReporteOsvaldo?: () => void;
  mostrarAccionesCompletas?: boolean;
}

/**
 * Modal accesible y centrado para alternar entre roles de Supervisión,
 * Operadores de Piso, y acceso rápido a acciones operativas globales.
 */
export function ModalCambioRol({
  abierto,
  onClose,
  onOpenNuevaTarea,
  onOpenReporteOsvaldo,
  mostrarAccionesCompletas = true,
}: ModalCambioRolProps) {
  const {
    vista,
    setVista,
    liderId,
    operadorId,
    miembros,
    tareas,
    setLider,
    irATerminalOperador,
    resetearDemo,
  } = useSittoOpsStore();

  const [redNavegador, setRedNavegador] = useState(true);
  const [simularSinConexion, setSimularSinConexion] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setRedNavegador(navigator.onLine);
    const on = () => setRedNavegador(true);
    const off = () => setRedNavegador(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  useEffect(() => {
    if (!abierto) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [abierto, onClose]);

  if (!abierto) return null;

  const estaEnLinea = redNavegador && !simularSinConexion;
  const lideres = miembros.filter(
    (m) => m.rol === 'LIDER_EQUIPO' || m.rol === 'COLIDER_PISO'
  );
  const operadores = miembros.filter((m) => m.rol === 'OPERADOR_ROCHE');

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0E1210]/75 flex items-center justify-center p-4 animate-fade-up"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-cambio-rol-titulo"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white rounded-[16px] shadow-pop border border-[#E4E2DD] p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabecera del modal */}
        <div className="flex items-center justify-between border-b border-[#E4E2DD] pb-3">
          <div>
            <h3 id="modal-cambio-rol-titulo" className="text-[18px] font-bold text-tinta">
              Cambiar de usuario y rol
            </h3>
            <p className="text-[12px] text-stone-600 mt-0.5">
              Supervisión WMS y operarios de piso ATL Logística.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-[8px] bg-[#EFECE6] hover:bg-[#E4E2DD] flex items-center justify-center text-stone-600 hover:text-tinta cursor-pointer transition-colors"
            aria-label="Cerrar selector de usuario"
          >
            <SittoIcon name="cerrar" className="w-4 h-4" />
          </button>
        </div>

        {/* Acciones directas y acceso rápido (si está habilitado) */}
        {mostrarAccionesCompletas && (
          <div className="space-y-2">
            <span className="eyebrow text-stone-500 block">VISTAS Y ACCIONES</span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setVista('DATOS');
                  onClose();
                }}
                className={`p-2.5 rounded-[10px] border text-left flex items-center gap-2 transition-colors cursor-pointer shadow-2xs ${
                  vista === 'DATOS'
                    ? 'bg-[#0E1210] text-white border-[#0E1210]'
                    : 'bg-[#EFECE6] hover:bg-[#E4E2DD] text-tinta border-[#E4E2DD]'
                }`}
              >
                <SittoIcon
                  name="afluencia"
                  className={`w-4 h-4 shrink-0 ${
                    vista === 'DATOS' ? 'text-[#B4D927]' : 'text-[#6E8B14]'
                  }`}
                />
                <span className="text-[12px] font-semibold truncate">
                  Resultados WMS
                </span>
              </button>

              {onOpenNuevaTarea && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenNuevaTarea();
                    onClose();
                  }}
                  className="p-2.5 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12px] font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs transition-colors"
                >
                  <SittoIcon name="mas" className="w-3.5 h-3.5" />
                  <span>Nueva tarea</span>
                </button>
              )}

              {onOpenReporteOsvaldo && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenReporteOsvaldo();
                    onClose();
                  }}
                  className="p-2.5 rounded-[10px] bg-white hover:bg-stone-50 border border-[#E4E2DD] text-tinta text-[12px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs transition-colors"
                >
                  <SittoIcon name="consumo" className="w-3.5 h-3.5 text-[#6E8B14]" />
                  <span>Reporte del día</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Sección Supervisión y Coordinación */}
        <div className="rounded-[12px] bg-[#0E1210] text-white p-4 space-y-3 border border-[#1F2421]">
          <span className="eyebrow text-[#B4D927] block">
            SUPERVISIÓN Y COORDINACIÓN
          </span>
          <div className="grid grid-cols-2 gap-2.5">
            {lideres.map((sup) => {
              const sel = vista === 'TORRE' && liderId === sup.id;
              return (
                <button
                  key={sup.id}
                  type="button"
                  onClick={() => {
                    setLider(sup.id);
                    setVista('TORRE');
                    onClose();
                  }}
                  className={`p-3 rounded-[10px] text-left transition-colors cursor-pointer border ${
                    sel
                      ? 'bg-[#6E8B14] text-white border-[#8FB31A] font-semibold'
                      : 'bg-[#1F2421] hover:bg-[#353734] text-white border-[#353734]'
                  }`}
                >
                  <span className="text-[13px] font-semibold block leading-tight">
                    {sup.nombre}
                  </span>
                  <span
                    className={`text-[11px] block mt-0.5 ${
                      sel ? 'text-[#ECF4CE]' : 'text-stone-300'
                    }`}
                  >
                    {sup.rol === 'LIDER_EQUIPO' ? 'Supervisora' : 'Coordinadora'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Sección Operadores en Piso */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between px-0.5">
            <span className="eyebrow text-stone-500 block">
              OPERADORES DEL EQUIPO
            </span>
            <span className="text-[11px] font-semibold text-[#556D10]">
              {operadores.length} activos
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-64 overflow-y-auto pr-1">
            {operadores.map((op) => {
              const sel = vista === 'PISO' && operadorId === op.id;
              const tAct = tareaActivaDeOperador(op.id, tareas);
              const bloq = tAct?.estado === 'BLOQUEADA';

              return (
                <button
                  key={op.id}
                  type="button"
                  onClick={() => {
                    irATerminalOperador(op.id);
                    onClose();
                  }}
                  className={`p-2.5 rounded-[10px] text-left border transition-colors cursor-pointer ${
                    sel
                      ? 'bg-[#0E1210] text-white border-[#0E1210] font-semibold'
                      : bloq
                      ? 'bg-[#FEE4E2] text-vino border-[#FDA29B]'
                      : 'bg-[#EFECE6] border-[#E4E2DD] hover:bg-[#E4E2DD] hover:border-[#CFCBC2] text-tinta'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`w-5 h-5 rounded-[5px] text-[9px] font-bold flex items-center justify-center shrink-0 ${
                          sel ? 'bg-[#1F2421] text-[#B4D927]' : 'bg-[#0E1210] text-white'
                        }`}
                      >
                        {op.iniciales}
                      </span>
                      <span
                        className={`text-[12px] font-semibold block leading-tight truncate ${
                          sel ? 'text-white' : 'text-tinta'
                        }`}
                      >
                        {op.nombre}
                      </span>
                    </div>
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        bloq
                          ? 'bg-vino'
                          : tAct
                          ? 'bg-[#6E8B14]'
                          : 'bg-stone-300'
                      }`}
                    />
                  </div>
                  <span
                    className={`text-[10px] block truncate ${
                      sel ? 'text-stone-300' : 'text-stone-600'
                    }`}
                  >
                    {ZONAS[op.zonaActual]?.corto || op.puesto}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Descarga de App PWA y Simulación */}
        <div className="pt-2 border-t border-[#E4E2DD] space-y-2.5">
          <button
            type="button"
            onClick={() => {
              onClose();
              abrirInstaladorApp();
            }}
            className="w-full min-h-[42px] px-3.5 py-2 rounded-[10px] bg-[#F7FAEB] hover:bg-[#ECF4CE] border border-[#D8E99D] text-[#243016] text-[13px] font-bold flex items-center justify-between gap-2 cursor-pointer transition-colors"
          >
            <div className="flex items-center gap-2">
              <SittoIcon name="rapido" className="w-4 h-4 text-[#6E8B14]" />
              <span>Descargar App en este dispositivo</span>
            </div>
            <span className="px-2 py-0.5 rounded-[5px] bg-white border border-[#D8E99D] text-[#6E8B14] text-[10px] font-bold">
              Celular · Tablet · PC
            </span>
          </button>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
            <button
              type="button"
              onClick={() => setSimularSinConexion(!simularSinConexion)}
              className="font-semibold text-stone-700 hover:text-tinta cursor-pointer inline-flex items-center gap-1.5"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  estaEnLinea ? 'bg-[#6E8B14]' : 'bg-vino'
                }`}
              />
              <span>{estaEnLinea ? 'Simular sin conexión' : 'Reconectar red'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                resetearDemo();
                onClose();
              }}
              className="font-semibold text-vino hover:underline cursor-pointer"
            >
              Restablecer datos de prueba
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
