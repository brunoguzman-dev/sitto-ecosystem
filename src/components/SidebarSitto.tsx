'use client';

import React, { useState, useEffect } from 'react';
import { useSittoOpsStore, VistaSitto } from '@/store/useSittoOpsStore';
import { SittoLogo } from '@/components/brand/SittoLogo';
import { SittoIcon, IconName } from '@/components/brand/SittoIcon';
import { DestinatarioNotificacion } from '@/types/sitto-ops';

interface SidebarSittoProps {
  onOpenNuevaTarea?: () => void;
  onOpenNube?: () => void;
  onOpenReporteOsvaldo?: () => void;
}

export function SidebarSitto({
  onOpenNuevaTarea,
  onOpenNube,
  onOpenReporteOsvaldo,
}: SidebarSittoProps) {
  const {
    vista,
    setVista,
    liderId,
    setLider,
    operadorId,
    irATerminalOperador,
    miembros,
    tareas,
    notificaciones,
    marcarNotificacionLeida,
    marcarTodasNotificacionesLeidas,
    navegarDesdeNotificacion,
    resetearDemo,
  } = useSittoOpsStore();

  const [modalRolAbierto, setModalRolAbierto] = useState(false);
  const [drawerNotifAbierto, setDrawerNotifAbierto] = useState(false);
  const [filtroNotif, setFiltroNotif] = useState<DestinatarioNotificacion | 'TODAS'>('TODAS');
  const [redNavegador, setRedNavegador] = useState(true);
  const [simularCámaraSinSeñal, setSimularCámaraSinSeñal] = useState(false);

  useEffect(() => {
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

  // Cerrar modales con tecla Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModalRolAbierto(false);
        setDrawerNotifAbierto(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const estaEnLinea = redNavegador && !simularCámaraSinSeñal;
  const bloqueadasCount = tareas.filter((t) => t.estado === 'BLOQUEADA').length;
  const palletizadoCount = tareas.filter(
    (t) =>
      (t.zona === 'ZONA_PACKAGING' || t.tipo === 'UBICACION_PALLET') &&
      (t.estado === 'EN_EJECUCION' || t.estado === 'PENDIENTE')
  ).length;

  const noLeidas = notificaciones.filter((n) => !n.leida);
  const hayCriticaNoLeida = noLeidas.some((n) => n.nivel === 'CRITICA_VINO');

  const notificacionesFiltradas = notificaciones.filter((n) => {
    if (filtroNotif === 'TODAS') return true;
    return n.destinatario === filtroNotif;
  });

  const operadores = miembros.filter((m) => m.rol === 'OPERADOR_ROCHE');
  const lideres = miembros.filter(
    (m) => m.rol === 'LIDER_EQUIPO' || m.rol === 'COLIDER_PISO'
  );

  const actorActual =
    vista === 'TORRE'
      ? miembros.find((m) => m.id === liderId) ?? miembros[0]
      : vista === 'PISO'
      ? miembros.find((m) => m.id === operadorId) ?? operadores[0]
      : miembros.find((m) => m.id === liderId) ?? miembros[0];

  const rolEtiquetaCorta =
    actorActual.rol === 'LIDER_EQUIPO'
      ? 'Supervisión WMS'
      : actorActual.rol === 'COLIDER_PISO'
      ? 'Líder Piso'
      : 'Piso 1-Tap';

  const menuItems: {
    id: VistaSitto;
    label: string;
    sublabel: string;
    icono: IconName;
    badge?: number;
    badgeTone?: 'vino' | 'oliva';
  }[] = [
    {
      id: 'TORRE',
      label: 'Tablero y Equipo',
      sublabel: 'Supervisión WMS',
      icono: 'encuentro',
      badge: bloqueadasCount > 0 ? bloqueadasCount : undefined,
      badgeTone: 'vino',
    },
    {
      id: 'PISO',
      label: 'Mi Tarea en Piso',
      sublabel: 'Piso 1-Tap',
      icono: 'foco',
    },
    {
      id: 'PACKAGING',
      label: 'Plano y Guardado',
      sublabel: 'Racks y Ubicaciones',
      icono: 'ubicacion',
      badge: palletizadoCount > 0 ? palletizadoCount : undefined,
      badgeTone: 'oliva',
    },
    {
      id: 'DATOS',
      label: 'Rendimiento',
      sublabel: 'Telemetría y Turno',
      icono: 'afluencia',
    },
  ];

  return (
    <>
      {/* 
        ASIDE PRINCIPAL FIJO A LA IZQUIERDA
        - Ancho óptimo: w-60 (240px) para máxima compatibilidad sin recortar el Kanban
        - Altura 100vh compacta sin scroll vertical innecesario
      */}
      <aside
        aria-label="Navegación lateral de escritorio"
        className="hidden lg:flex fixed top-0 left-0 h-screen w-60 bg-white border-r border-[#E4E2DD] flex-col justify-between p-3.5 z-30 select-none"
      >
        {/* BLOQUE SUPERIOR: Marca + Menú + Sistema */}
        <div className="space-y-4">
          {/* 1. Logotipo oficial Sitto Web */}
          <div>
            <button
              type="button"
              onClick={() => setVista('TORRE')}
              className="flex items-center cursor-pointer focus:outline-none p-0.5"
              title="Ir al Tablero Principal Sitto"
            >
              <SittoLogo variant="color" className="h-7 w-auto" />
            </button>

            {/* Celda Bento de Cuenta Activa */}
            <div className="mt-3 px-2.5 py-2 rounded-[10px] bg-[#EFECE6] border border-[#E4E2DD] flex items-center justify-between">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2 h-2 rounded-full bg-[#6E8B14] shrink-0" />
                <span className="text-[11px] font-semibold text-tinta truncate">
                  Roche Diagnostics
                </span>
              </div>
              <span className="font-mono text-[9px] font-bold text-stone-700 bg-white px-1.5 py-0.5 rounded-[5px] border border-[#E4E2DD] shrink-0">
                ATL WMS
              </span>
            </div>
          </div>

          {/* 2. Menú de Vistas (Bento SaaS Layout) */}
          <div className="space-y-1.5">
            <span className="eyebrow text-stone-500 px-2 block">
              MENÚ OPERATIVO
            </span>

            <nav className="space-y-1">
              {menuItems.map((item) => {
                const active = vista === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setVista(item.id)}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-[10px] text-[12px] transition-colors cursor-pointer text-left group border ${
                      active
                        ? 'bg-[#0E1210] text-white border-[#0E1210] font-semibold shadow-2xs'
                        : 'bg-white text-stone-700 border-transparent hover:text-tinta hover:bg-[#F7FAEB] hover:border-[#D8E99D] font-medium'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-6 h-6 rounded-[6px] flex items-center justify-center shrink-0 transition-colors ${
                          active
                            ? 'bg-[#1F2421] text-[#B4D927]'
                            : 'bg-[#EFECE6] text-stone-600 group-hover:bg-[#ECF4CE] group-hover:text-[#243016]'
                        }`}
                      >
                        <SittoIcon name={item.icono} className="w-3.5 h-3.5" />
                      </div>
                      <div className="truncate leading-tight">
                        <span className="block font-semibold truncate">{item.label}</span>
                        <span
                          className={`text-[10px] block truncate mt-0.5 ${
                            active ? 'text-stone-300' : 'text-stone-500 group-hover:text-stone-700'
                          }`}
                        >
                          {item.sublabel}
                        </span>
                      </div>
                    </div>

                    {item.badge !== undefined && (
                      <span
                        className={`px-1.5 py-0.5 rounded-[6px] text-[10px] font-bold tabular-nums shrink-0 ${
                          item.badgeTone === 'vino'
                            ? 'bg-vino text-white'
                            : active
                            ? 'bg-[#6E8B14] text-white'
                            : 'bg-[#ECF4CE] text-[#243016]'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* 3. Control y Estado del Sistema */}
          <div className="space-y-1.5 pt-3 border-t border-[#E4E2DD]">
            <span className="eyebrow text-stone-500 px-2 block">
              CONTROL Y SISTEMA
            </span>

            {/* Avisos del Turno */}
            <button
              type="button"
              onClick={() => setDrawerNotifAbierto(true)}
              className={`w-full flex items-center justify-between px-2.5 py-2 rounded-[10px] text-[12px] transition-colors cursor-pointer text-left group border ${
                drawerNotifAbierto
                  ? 'bg-[#0E1210] text-white border-[#0E1210] font-semibold shadow-2xs'
                  : 'bg-white text-stone-700 border-transparent hover:text-tinta hover:bg-[#F7FAEB] hover:border-[#D8E99D] font-medium'
              }`}
            >
              <div className="flex items-center gap-2">
                <SittoIcon
                  name="alerta"
                  className={`w-3.5 h-3.5 ${
                    hayCriticaNoLeida ? 'text-vino' : 'text-stone-500 group-hover:text-[#6E8B14]'
                  }`}
                />
                <span className="font-semibold">Avisos del Turno</span>
              </div>
              {noLeidas.length > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-[6px] text-[10px] font-bold tabular-nums ${
                    hayCriticaNoLeida ? 'bg-vino text-white' : 'bg-[#6E8B14] text-white'
                  }`}
                >
                  {noLeidas.length}
                </span>
              )}
            </button>

            {/* Toggle de Modo Cámara sin señal */}
            <button
              type="button"
              onClick={() => setSimularCámaraSinSeñal(!simularCámaraSinSeñal)}
              className="w-full flex items-center justify-between px-2.5 py-2 rounded-[10px] text-[12px] bg-white text-stone-700 border border-transparent hover:text-tinta hover:bg-[#F7FAEB] hover:border-[#D8E99D] transition-colors cursor-pointer"
              title="Alternar señal (Modo Cámara PKC)"
            >
              <div className="flex items-center gap-2">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    estaEnLinea ? 'bg-[#1F7A4C]' : 'bg-vino'
                  }`}
                />
                <span className="font-medium">Conexión de Red</span>
              </div>
              <span
                className={`text-[11px] font-semibold px-1.5 py-0.5 rounded-[5px] ${
                  estaEnLinea
                    ? 'bg-[#E9F5EE] text-[#1F7A4C]'
                    : 'bg-[#FEE4E2] text-[#B42318]'
                }`}
              >
                {estaEnLinea ? 'En línea' : 'Sin señal'}
              </span>
            </button>
          </div>
        </div>

        {/* BLOQUE INFERIOR: Botón de Acción WMS + Tarjeta de Perfil */}
        <div className="space-y-2.5 pt-3 border-t border-[#E4E2DD]">
          <button
            type="button"
            onClick={onOpenNuevaTarea}
            className="w-full min-h-[40px] px-3.5 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12px] font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-2xs"
            title="Cargar nuevo documento impreso WMS"
          >
            <SittoIcon name="mas" className="w-3.5 h-3.5 shrink-0" />
            <span>Nuevo documento WMS</span>
          </button>

          {/* Tarjeta de Usuario Actual: Abre el Modal de Selección */}
          <button
            type="button"
            onClick={() => setModalRolAbierto(true)}
            className="w-full p-2.5 rounded-[10px] border border-[#E4E2DD] hover:border-[#CFCBC2] hover:bg-[#F7FAEB] flex items-center justify-between transition-colors cursor-pointer text-left group bg-[#EFECE6]"
            title="Cambiar persona o puesto activo"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-[7px] bg-[#0E1210] text-white flex items-center justify-center text-[10px] font-bold shrink-0">
                {actorActual.iniciales}
              </div>
              <div className="min-w-0 leading-tight">
                <span className="text-[12px] font-semibold text-tinta block truncate">
                  {actorActual.nombre}
                </span>
                <span className="text-[10px] text-stone-600 font-medium block truncate mt-0.5">
                  {rolEtiquetaCorta}
                </span>
              </div>
            </div>
            <SittoIcon name="abajo" className="w-3.5 h-3.5 text-stone-500 group-hover:text-tinta transition-colors shrink-0" />
          </button>
        </div>
      </aside>

      {/* =====================================================================
          MODAL CENTRADO: CAMBIAR PERSONA O TERMINAL (Z-INDEX 50)
         ===================================================================== */}
      {modalRolAbierto && (
        <div
          className="fixed inset-0 z-50 bg-[#0E1210]/60 flex items-center justify-center p-4 animate-fade-up"
          onClick={() => setModalRolAbierto(false)}
        >
          <div
            className="w-full max-w-lg bg-white rounded-[16px] shadow-pop border border-[#E4E2DD] p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E4E2DD] pb-3">
              <div>
                <span className="eyebrow text-[#6E8B14] block">
                  SELECTOR DE PUESTO Y ROL
                </span>
                <h3 className="text-[18px] font-bold text-tinta mt-1">
                  Cambiar Persona o Terminal
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalRolAbierto(false)}
                className="w-8 h-8 rounded-[8px] bg-[#EFECE6] hover:bg-[#E4E2DD] flex items-center justify-center text-stone-600 hover:text-tinta cursor-pointer"
                aria-label="Cerrar selector de puesto"
              >
                <SittoIcon name="cerrar" className="w-4 h-4" />
              </button>
            </div>

            {/* Sección Supervisión y WMS (Superficie Sitto Stone 950 #0E1210 con celdas sólidas #1F2421) */}
            <div className="rounded-[12px] bg-[#0E1210] text-white p-4 space-y-3 border border-[#1F2421]">
              <span className="eyebrow text-[#B4D927] block">
                SUPERVISIÓN Y WMS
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
                        setModalRolAbierto(false);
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
                        {sup.rol === 'LIDER_EQUIPO' ? 'WMS Central' : 'Líder Piso'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Sección Operarios en Piso */}
            <div className="space-y-2.5">
              <span className="eyebrow text-stone-500 block px-0.5">
                OPERARIOS EN PISO (TERMINAL 1-TAP)
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-64 overflow-y-auto pr-1">
                {operadores.map((op) => {
                  const sel = vista === 'PISO' && operadorId === op.id;
                  return (
                    <button
                      key={op.id}
                      type="button"
                      onClick={() => {
                        irATerminalOperador(op.id);
                        setModalRolAbierto(false);
                      }}
                      className={`p-2.5 rounded-[10px] text-left border transition-colors cursor-pointer ${
                        sel
                          ? 'bg-[#ECF4CE] border-[#6E8B14] text-tinta font-semibold'
                          : 'bg-[#EFECE6] border-[#E4E2DD] hover:bg-[#F7FAEB] hover:border-[#CFCBC2] text-tinta'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 mb-1">
                        <span className="w-5 h-5 rounded-[5px] bg-[#0E1210] text-white text-[9px] font-bold flex items-center justify-center shrink-0">
                          {op.iniciales}
                        </span>
                        <span className="text-[12px] font-semibold block leading-tight truncate">
                          {op.nombre}
                        </span>
                      </div>
                      <span className="text-[10px] text-stone-600 block truncate">
                        {op.puesto}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Pie del modal */}
            <div className="pt-3 border-t border-[#E4E2DD] flex items-center justify-between text-[12px]">
              <button
                type="button"
                onClick={() => {
                  resetearDemo();
                  setModalRolAbierto(false);
                }}
                className="text-vino hover:underline cursor-pointer font-semibold"
              >
                Reiniciar datos demo del turno
              </button>
              <span className="text-stone-500 font-mono text-[11px]">
                Sitto Ops v2.0 | ATL
              </span>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          DRAWER LATERAL DERECHO: CENTRO DE AVISOS EN VIVO (Z-INDEX 50)
         ===================================================================== */}
      {drawerNotifAbierto && (
        <div
          className="fixed inset-0 z-50 bg-[#0E1210]/60 flex justify-end animate-fade-up"
          onClick={() => setDrawerNotifAbierto(false)}
        >
          <div
            className="w-full max-w-md h-full bg-white shadow-pop border-l border-[#E4E2DD] p-5 space-y-4 flex flex-col justify-between"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header del Drawer */}
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-[#E4E2DD] pb-3">
                <div>
                  <span className="eyebrow text-[#6E8B14] block">AVISOS EN VIVO</span>
                  <h3 className="text-[16px] font-bold text-tinta mt-1">
                    Centro de Notificaciones ({noLeidas.length} nuevas)
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  {noLeidas.length > 0 && (
                    <button
                      type="button"
                      onClick={marcarTodasNotificacionesLeidas}
                      className="text-[11px] font-semibold text-[#556D10] hover:underline cursor-pointer"
                    >
                      Marcar leídas
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setDrawerNotifAbierto(false)}
                    className="w-8 h-8 rounded-[8px] bg-[#EFECE6] hover:bg-[#E4E2DD] flex items-center justify-center text-stone-600 hover:text-tinta cursor-pointer"
                    aria-label="Cerrar panel de notificaciones"
                  >
                    <SittoIcon name="cerrar" className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Filtro rápido por destinatario */}
              <div className="grid grid-cols-4 gap-1 bg-[#EFECE6] p-1 rounded-[10px] border border-[#E4E2DD]">
                {(
                  [
                    { id: 'TODAS', label: 'Todas' },
                    { id: 'SUPERVISION', label: 'WMS' },
                    { id: 'PISO', label: 'Piso' },
                    { id: 'UBICACION', label: 'Racks' },
                  ] as { id: DestinatarioNotificacion | 'TODAS'; label: string }[]
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFiltroNotif(f.id)}
                    className={`py-1.5 rounded-[7px] text-[11px] font-semibold transition-colors cursor-pointer ${
                      filtroNotif === f.id
                        ? 'bg-[#0E1210] text-white'
                        : 'text-stone-600 hover:text-tinta'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Lista scrollable de notificaciones */}
            <div className="flex-1 overflow-y-auto divide-y divide-[#E4E2DD] pr-1 space-y-1">
              {notificacionesFiltradas.length === 0 ? (
                <p className="py-12 text-center text-[13px] text-stone-500">
                  Sin avisos en esta categoría.
                </p>
              ) : (
                notificacionesFiltradas.map((n) => {
                  const esVino = n.nivel === 'CRITICA_VINO';
                  return (
                    <div
                      key={n.id}
                      className={`py-3 space-y-1.5 ${
                        n.leida ? 'bg-white text-stone-500' : 'bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span
                          className={`font-bold ${
                            n.leida
                              ? 'text-stone-500'
                              : esVino
                              ? 'text-vino'
                              : 'text-[#556D10]'
                          }`}
                        >
                          {n.titulo}
                        </span>
                        <span className="text-stone-500 font-mono tabular-nums">
                          {new Date(n.ts).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <p className="text-[12px] text-stone-700 leading-snug">
                        {n.mensaje}
                      </p>
                      <div className="flex justify-end pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            navegarDesdeNotificacion(n);
                            setDrawerNotifAbierto(false);
                          }}
                          className={`px-3 py-1 rounded-[6px] text-[11px] font-semibold text-white cursor-pointer ${
                            esVino
                              ? 'bg-vino hover:bg-[#0E1210]'
                              : 'bg-[#6E8B14] hover:bg-[#556D10]'
                          }`}
                        >
                          {n.accionEtiqueta}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Footer del drawer */}
            <div className="pt-3 border-t border-[#E4E2DD] flex items-center justify-between text-[11px] text-stone-500">
              <span>Notificaciones sincronizadas</span>
              <button
                type="button"
                onClick={() => setDrawerNotifAbierto(false)}
                className="font-semibold text-stone-700 hover:underline cursor-pointer"
              >
                Cerrar panel
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
