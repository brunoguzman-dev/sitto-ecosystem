'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  obtenerContextosPorEmpresaUsuario,
  resolverCapacidadesUsuarioEnContexto,
  sincronizarEstadoRelacionalDesdeEquipoActual,
} from '@/lib/ops-logic';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';
import type { RolOperativo } from '@/types/sitto-ops';

function etiquetaRolCorto(rol: RolOperativo): string {
  if (rol === 'ADMIN_CORP') return 'Admin';
  if (rol === 'LIDER_EQUIPO') return 'Líder';
  return 'Miembro';
}

interface SelectorContextoDinamicoProps {
  compact?: boolean;
  collapsed?: boolean;
}

export function SelectorContextoDinamico({
  compact = false,
  collapsed = false,
}: SelectorContextoDinamicoProps) {
  const empresas = useSittoOpsStore((s) => s.empresas);
  const equipos = useSittoOpsStore((s) => s.equipos);
  const empresaLideres = useSittoOpsStore((s) => s.empresaLideres);
  const empresaMiembros = useSittoOpsStore((s) => s.empresaMiembros);
  const equipoLideres = useSittoOpsStore((s) => s.equipoLideres);
  const equipoMiembros = useSittoOpsStore((s) => s.equipoMiembros);
  const empresaActivaId = useSittoOpsStore((s) => s.empresaActivaId);
  const equipoActivoId = useSittoOpsStore((s) => s.equipoActivoId);
  const politicaModalidad = useSittoOpsStore((s) => s.politicaModalidad);
  const miembros = useSittoOpsStore((s) => s.miembros);
  const liderId = useSittoOpsStore((s) => s.liderId);
  const cuentasRegistradas = useSittoOpsStore((s) => s.cuentasRegistradas);
  const sesionAuthActiva = useSittoOpsStore((s) => s.sesionAuthActiva);
  const rolActivo = useSittoOpsStore((s) => s.rolActivo);
  const seleccionarEquipoActivo = useSittoOpsStore(
    (s) => s.seleccionarEquipoActivo
  );
  const setVista = useSittoOpsStore((s) => s.setVista);

  const [abierto, setAbierto] = useState(false);
  const [filtro, setFiltro] = useState('');
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const recalcularPosicion = useCallback(() => {
    if (typeof window === 'undefined' || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const anchoDeseado = Math.min(324, Math.max(264, window.innerWidth - 24));
    let left = compact
      ? rect.right - anchoDeseado
      : collapsed
        ? rect.right + 10
        : rect.left;
    left = Math.max(12, Math.min(left, window.innerWidth - anchoDeseado - 12));
    const top = Math.max(12, Math.min(rect.bottom + 8, window.innerHeight - 180));
    const maxHeight = Math.max(200, Math.min(430, window.innerHeight - top - 16));
    setCoords({ top, left, width: anchoDeseado, maxHeight });
  }, [compact, collapsed]);

  useEffect(() => {
    if (!abierto) return;
    recalcularPosicion();
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      const enTrigger = containerRef.current?.contains(target);
      const enPopover = popoverRef.current?.contains(target);
      if (!enTrigger && !enPopover) {
        setAbierto(false);
        setFiltro('');
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAbierto(false);
        setFiltro('');
      }
    };
    window.addEventListener('resize', recalcularPosicion);
    window.addEventListener('scroll', recalcularPosicion, true);
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('resize', recalcularPosicion);
      window.removeEventListener('scroll', recalcularPosicion, true);
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [abierto, recalcularPosicion]);

  const estadoRelacional = useMemo(() => {
    const base = {
      empresas,
      equipos,
      empresaLideres,
      empresaMiembros,
      equipoLideres,
      equipoMiembros,
    };
    if (base.equipos.length === 0 && politicaModalidad.equipoId) {
      return sincronizarEstadoRelacionalDesdeEquipoActual({
        estadoActual: base,
        politica: politicaModalidad,
        miembros,
        liderId,
        organizacionId:
          empresaActivaId || sesionAuthActiva?.organizacionId || undefined,
      });
    }
    return base;
  }, [
    empresas,
    equipos,
    empresaLideres,
    empresaMiembros,
    equipoLideres,
    equipoMiembros,
    politicaModalidad,
    miembros,
    liderId,
    empresaActivaId,
    sesionAuthActiva,
  ]);

  const usuarioId = sesionAuthActiva?.usuarioId || '';
  const cuentaBase = cuentasRegistradas.find((c) => c.idUsuario === usuarioId);
  const rolBase = cuentaBase?.rol ?? sesionAuthActiva?.rol ?? rolActivo;

  const gruposEmpresa = useMemo(() => {
    if (!usuarioId) return [];
    return obtenerContextosPorEmpresaUsuario({
      usuarioId,
      estado: estadoRelacional,
      rolBaseCuenta: rolBase,
    });
  }, [usuarioId, estadoRelacional, rolBase]);

  const totalEquipos = gruposEmpresa.reduce(
    (acc, g) => acc + g.equipos.length,
    0
  );

  const gruposFiltrados = useMemo(() => {
    const q = filtro.trim().toLowerCase();
    if (!q) return gruposEmpresa;
    return gruposEmpresa
      .map((g) => {
        const matchEmp = g.empresa.nombre.toLowerCase().includes(q);
        return {
          ...g,
          equipos: matchEmp
            ? g.equipos
            : g.equipos.filter((c) => c.equipo.nombre.toLowerCase().includes(q)),
        };
      })
      .filter((g) => g.equipos.length > 0);
  }, [gruposEmpresa, filtro]);

  const eqActivoId = equipoActivoId || politicaModalidad.equipoId;
  const equipoActivoObj = estadoRelacional.equipos.find(
    (e) => e.id === eqActivoId
  );
  const empresaActivaObj = estadoRelacional.empresas.find(
    (emp) => emp.id === (equipoActivoObj?.empresaId || empresaActivaId)
  );
  const nombreEmpresaMostrar =
    empresaActivaObj?.nombre ||
    politicaModalidad.organizacionNombre ||
    'Organización';
  const nombreEquipoMostrar =
    equipoActivoObj?.nombre || politicaModalidad.nombreEquipo || 'Sin equipo';
  const rolActualMostrar = etiquetaRolCorto(
    sesionAuthActiva?.rol ?? rolActivo
  );
  const capacidades = resolverCapacidadesUsuarioEnContexto({
    usuarioId,
    equipoId: eqActivoId,
    empresaId: equipoActivoObj?.empresaId || empresaActivaId,
    rolActivo: sesionAuthActiva?.rol ?? rolActivo,
    rolBaseCuenta: rolBase,
    estado: estadoRelacional,
  });

  if (!nombreEmpresaMostrar && !nombreEquipoMostrar) {
    return null;
  }

  const inicialesEquipo = nombreEquipoMostrar
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'EQ';

  const popoverPanel = abierto && (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label="Selector de empresas y equipos"
      style={
        coords
          ? {
              position: 'fixed',
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              maxHeight: `${coords.maxHeight}px`,
            }
          : undefined
      }
      className={`${
        coords
          ? 'z-[90]'
          : `absolute mt-2 z-50 ${
              compact ? 'right-0 w-[min(92vw,320px)]' : 'left-0 w-[316px]'
            }`
      } rounded-[16px] bg-white border border-[#E4E2DD] shadow-[0_18px_42px_rgba(14,18,16,0.20)] p-3 space-y-2.5 overflow-y-auto`}
    >
          {/* Cabecera limpia en una sola línea */}
          <div className="px-1.5 flex items-center justify-between gap-3">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-stone-500 whitespace-nowrap">
              Cambiar de equipo
            </span>
            <span className="text-[11px] font-medium text-stone-400 whitespace-nowrap">
              {gruposEmpresa.length}{' '}
              {gruposEmpresa.length === 1 ? 'empresa' : 'empresas'}
            </span>
          </div>

          {totalEquipos >= 6 && (
            <input
              type="text"
              value={filtro}
              onChange={(e) => setFiltro(e.target.value)}
              placeholder="Buscar empresa o equipo..."
              className="w-full px-3 py-1.5 rounded-[9px] bg-[#F9F8F5] border border-[#E4E2DD] text-[12px] text-tinta placeholder:text-stone-400 focus:outline-none focus:border-[#8FB31A]"
            />
          )}

          {gruposFiltrados.length === 0 ? (
            <p className="px-2 py-2.5 text-[12px] text-stone-500">
              {totalEquipos === 0
                ? 'Aún no pertenecés a otros equipos.'
                : 'No encontramos coincidencias.'}
            </p>
          ) : (
            <div className="space-y-2.5">
              {gruposFiltrados.map((grupo) => (
                <div key={grupo.empresa.id} className="space-y-1">
                  <div className="px-2 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-stone-600 truncate">
                      {grupo.empresa.nombre}
                    </span>
                    <span className="text-[10px] font-medium text-stone-400 whitespace-nowrap shrink-0">
                      {grupo.equipos.length}{' '}
                      {grupo.equipos.length === 1 ? 'equipo' : 'equipos'}
                    </span>
                  </div>

                  <div className="space-y-1">
                    {grupo.equipos.map((ctx) => {
                      const activo = ctx.equipo.id === eqActivoId;
                      const totalPersonas = ctx.totalLideres + ctx.totalMiembros;
                      return (
                        <button
                          key={ctx.equipo.id}
                          type="button"
                          onClick={() => {
                            if (!activo) {
                              const res = seleccionarEquipoActivo(ctx.equipo.id);
                              if (
                                res.ok &&
                                typeof window !== 'undefined' &&
                                /^\/(lider|colaborador|admin)/.test(
                                  window.location.pathname
                                ) &&
                                ctx.rolEfectivo !== (sesionAuthActiva?.rol ?? rolActivo)
                              ) {
                                window.location.assign('/');
                              }
                            }
                            setAbierto(false);
                            setFiltro('');
                          }}
                          className={`w-full px-3 py-2 rounded-[10px] text-left flex items-center justify-between gap-3 cursor-pointer transition-colors border ${
                            activo
                              ? 'bg-[#0E1210] text-white border-[#0E1210]'
                              : 'bg-[#FAF9F6] hover:bg-[#EFECE6] text-tinta border-[#E4E2DD]'
                          }`}
                        >
                          <div className="min-w-0">
                            <span className="text-[12.5px] font-semibold block truncate leading-snug">
                              {ctx.equipo.nombre}
                            </span>
                            <span
                              className={`text-[10.5px] block ${
                                activo ? 'text-stone-300' : 'text-stone-500'
                              }`}
                            >
                              {totalPersonas}{' '}
                              {totalPersonas === 1 ? 'persona' : 'personas'}
                            </span>
                          </div>

                          <span
                            className={`px-2 py-0.5 rounded-[6px] text-[10px] font-bold shrink-0 whitespace-nowrap ${
                              activo
                                ? 'bg-[#243016] text-[#B4D927]'
                                : ctx.rolEfectivo === 'LIDER_EQUIPO'
                                ? 'bg-[#ECF4CE] dark:bg-[#B4D927]/15 text-[#243016] dark:text-[#CBE766]'
                                : ctx.rolEfectivo === 'ADMIN_CORP'
                                ? 'bg-[#143D2E] dark:bg-[#243016] text-white dark:text-[#CBE766]'
                                : 'bg-[var(--studio-surface)] text-[var(--studio-body)] border border-[var(--studio-border)]'
                            }`}
                          >
                            {etiquetaRolCorto(ctx.rolEfectivo)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          {(capacidades.puedeOperarEquipo || capacidades.puedeGestionarEmpresa) && (
            <div className="pt-1.5 border-t border-[#EAE8E2] space-y-1">
              {capacidades.puedeOperarEquipo && (
                <button
                  type="button"
                  onClick={() => {
                    setVista('EQUIPO');
                    setAbierto(false);
                    setFiltro('');
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-[9px] text-[12px] font-semibold text-[#556D10] hover:bg-[#F7FAEB] cursor-pointer transition-colors whitespace-nowrap"
                >
                  <span>Gestionar empresas y equipos</span>
                  <span aria-hidden="true">&rarr;</span>
                </button>
              )}
              {capacidades.puedeGestionarEmpresa && (
                <button
                  type="button"
                  onClick={() => {
                    setVista('ADMIN_GOBERNANZA');
                    setAbierto(false);
                    setFiltro('');
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[9px] text-[11.5px] font-semibold text-stone-700 hover:bg-[#F4F2ED] cursor-pointer transition-colors whitespace-nowrap"
                >
                  <span>Empresa y KPIs</span>
                  <span aria-hidden="true">&rarr;</span>
                </button>
              )}
            </div>
          )}
        </div>
  );

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          setAbierto((v) => !v);
          setFiltro('');
        }}
        aria-expanded={abierto}
        aria-label="Cambiar empresa o equipo activo"
        title={
          collapsed
            ? `${nombreEmpresaMostrar} · ${nombreEquipoMostrar} (${rolActualMostrar})`
            : 'Cambiar empresa o equipo activo'
        }
        className={
          collapsed
            ? 'w-10 h-10 mx-auto rounded-[11px] border border-[#E4E2DD] bg-[#FAF9F6] hover:bg-[#F3F1EC] transition-colors cursor-pointer flex flex-col items-center justify-center'
            : `w-full text-left rounded-[12px] border border-[#E4E2DD] bg-[#F9F8F5] hover:bg-[#F3F1EC] transition-colors cursor-pointer flex items-center justify-between gap-2.5 ${
                compact ? 'px-2.5 py-1.5' : 'px-3 py-2.5'
              }`
        }
      >
        {collapsed ? (
          <span className="text-[11px] font-bold text-tinta tracking-tight">
            {inicialesEquipo}
          </span>
        ) : (
          <>
            <div className="min-w-0">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#6E8B14] block truncate leading-tight">
                {nombreEmpresaMostrar}
              </span>
              <span className="text-[12.5px] font-bold text-tinta block truncate leading-snug mt-0.5">
                {nombreEquipoMostrar}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <span className="px-2 py-0.5 rounded-[6px] bg-white border border-[#E4E2DD] text-[10px] font-bold text-stone-700">
                {rolActualMostrar}
              </span>
              <svg
                className={`w-4 h-4 text-stone-500 transition-transform ${
                  abierto ? 'rotate-180' : ''
                }`}
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
              </svg>
            </div>
          </>
        )}
      </button>

      {popoverPanel &&
        (typeof document !== 'undefined' && coords
          ? createPortal(popoverPanel, document.body)
          : popoverPanel)}
    </div>
  );
}
