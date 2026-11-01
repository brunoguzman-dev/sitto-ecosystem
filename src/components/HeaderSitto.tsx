'use client';

import React, { useState, useRef, useEffect } from 'react';
import { SittoLogo } from '@/components/brand/SittoLogo';
import { SittoIcon, IconName } from '@/components/brand/SittoIcon';
import { useSittoOpsStore, VistaSitto } from '@/store/useSittoOpsStore';
import { ZONAS } from '@/data/sitto-catalog';
import { tareaActivaDeOperador } from '@/lib/ops-logic';
import { DestinatarioNotificacion } from '@/types/sitto-ops';

interface HeaderSittoProps {
  onOpenNuevaTarea: () => void;
  onOpenNube?: () => void;
  onOpenReporteOsvaldo: () => void;
}

export function HeaderSitto({
  onOpenNuevaTarea,
  onOpenNube,
  onOpenReporteOsvaldo,
}: HeaderSittoProps) {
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
    toastActivo,
    marcarNotificacionLeida,
    marcarTodasNotificacionesLeidas,
    cerrarToast,
    navegarDesdeNotificacion,
    adelantarReloj,
    resetearDemo,
  } = useSittoOpsStore();

  const [menuAbierto, setMenuAbierto] = useState(false);
  const [notifAbierto, setNotifAbierto] = useState(false);
  const [filtroNotif, setFiltroNotif] = useState<DestinatarioNotificacion | 'TODAS'>('TODAS');
  const [redNavegador, setRedNavegador] = useState(true);
  const [simularCámaraSinSeñal, setSimularCámaraSinSeñal] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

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

  useEffect(() => {
    if (!toastActivo) return;
    const t = setTimeout(() => {
      cerrarToast();
    }, 5500);
    return () => clearTimeout(t);
  }, [toastActivo, cerrarToast]);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuAbierto(false);
        setNotifAbierto(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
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

  const tabs: {
    id: VistaSitto;
    label: string;
    shortLabel: string;
    mobileLabel: string;
    icono: IconName;
    badge?: number;
    badgeTone?: 'vino' | 'oliva';
  }[] = [
    {
      id: 'TORRE',
      label: 'Tablero y Equipo',
      shortLabel: 'Tablero',
      mobileLabel: 'Tablero',
      icono: 'encuentro',
      badge: bloqueadasCount > 0 ? bloqueadasCount : undefined,
      badgeTone: 'vino',
    },
    {
      id: 'PISO',
      label: 'Mi Tarea',
      shortLabel: 'Mi Tarea',
      mobileLabel: 'Mi Tarea',
      icono: 'foco',
    },
    {
      id: 'PACKAGING',
      label: 'Plano y Guardado',
      shortLabel: 'Plano',
      mobileLabel: 'Plano',
      icono: 'ubicacion',
      badge: palletizadoCount > 0 ? palletizadoCount : undefined,
      badgeTone: 'oliva',
    },
    {
      id: 'DATOS',
      label: 'Rendimiento',
      shortLabel: 'Rendimiento',
      mobileLabel: 'Rendimiento',
      icono: 'afluencia',
    },
  ];

  const haceMinutos = (ts: number) => {
    const diff = Math.max(1, Math.round((Date.now() - ts) / 60_000));
    return diff === 1 ? 'hace 1m' : `hace ${diff}m`;
  };

  return (
    <>
      {/* Banner superior si está activo el Modo Cámara de Frío PKC sin señal (visible en móvil y desktop) */}
      {!estaEnLinea && (
        <div className="bg-[#0E1210] text-white px-4 py-2 text-[12px] sm:text-[13px] flex flex-wrap items-center justify-center gap-2 text-center border-b border-[#1F2421] sticky top-0 z-40">
          <span className="w-2 h-2 rounded-full bg-[#B4D927] shrink-0" />
          <span className="font-normal">
            <strong className="font-semibold">Modo Cámara PKC (Sin señal):</strong>{' '}
            Los cambios se guardan localmente y sincronizan al recuperar red.
          </span>
          {simularCámaraSinSeñal && (
            <button
              type="button"
              onClick={() => setSimularCámaraSinSeñal(false)}
              className="ml-1 px-2.5 py-0.5 rounded-[6px] bg-[#1F2421] hover:bg-[#353734] border border-[#353734] text-[11px] font-semibold cursor-pointer"
            >
              Reconectar ahora
            </button>
          )}
        </div>
      )}

      {/* Header exclusivo para móvil y tablet (<1024px). En Desktop (>=1024px) la navegación es única mediante el Sidebar izquierdo */}
      <header className="lg:hidden sticky top-0 z-30 bg-white border-b border-[#E4E2DD]">
        <div className="max-w-[1400px] mx-auto px-3.5 sm:px-6 h-14 flex items-center justify-between gap-2.5 sm:gap-6">
          {/* 1. Izquierda: Logo oficial en móvil/tablet */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setVista('TORRE')}
              className="flex items-center cursor-pointer focus:outline-none shrink-0 py-1"
              title="Ir al Tablero Principal Sitto"
            >
              <SittoLogo variant="color" className="h-6 sm:h-[26px] w-auto" />
            </button>
          </div>

          {/* 2. Centro (Tablet 768px-1023px) */}
          <nav
            aria-label="Navegación tablet"
            className="hidden md:flex lg:hidden items-center bg-[#EFECE6] p-1 rounded-[10px] border border-[#E4E2DD] shrink-0"
          >
            {tabs.map((tab) => {
              const active = vista === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setVista(tab.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-[12px] whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0E1210] text-white font-semibold shadow-2xs'
                      : 'text-stone-600 hover:text-tinta hover:bg-[#F7FAEB] font-medium'
                  }`}
                >
                  <SittoIcon
                    name={tab.icono}
                    className={`w-3.5 h-3.5 shrink-0 ${
                      active ? 'text-[#B4D927]' : 'text-stone-500'
                    }`}
                  />
                  <span>{tab.shortLabel}</span>
                  {tab.badge !== undefined && (
                    <span
                      className={`px-1.5 py-0.5 rounded-[5px] text-[10px] font-bold leading-tight tabular-nums ${
                        tab.badgeTone === 'vino'
                          ? 'bg-vino text-white'
                          : 'bg-[#6E8B14] text-white'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* 3. Derecha: Grupo ordenado para Móvil y Tablet */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0" ref={menuRef}>
            {/* Estado de Conexión con píldora sólida */}
            <button
              type="button"
              onClick={() => setSimularCámaraSinSeñal(!simularCámaraSinSeñal)}
              className="min-h-[32px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] bg-[#EFECE6] border border-[#E4E2DD] text-[11px] text-tinta hover:bg-[#E4E2DD] transition-colors cursor-pointer shrink-0"
              title="Modo Cámara PKC (tocar para alternar señal)"
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  estaEnLinea ? 'bg-[#1F7A4C]' : 'bg-vino'
                }`}
              />
              <span className="font-semibold text-tinta">
                {estaEnLinea ? 'En línea' : 'Sin señal'}
              </span>
            </button>

            {/* Centro de Notificaciones */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifAbierto(!notifAbierto);
                  setMenuAbierto(false);
                }}
                aria-expanded={notifAbierto}
                aria-label="Centro de notificaciones operativas"
                className={`min-h-[32px] relative flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] border text-[12px] transition-colors cursor-pointer ${
                  notifAbierto
                    ? 'bg-[#0E1210] text-white border-[#0E1210] font-semibold'
                    : 'bg-white text-tinta border-[#E4E2DD] hover:border-[#CFCBC2] hover:bg-[#F7FAEB] font-medium'
                }`}
                title="Abrir notificaciones operativas del turno"
              >
                <SittoIcon
                  name="alerta"
                  className={`w-3.5 h-3.5 ${
                    notifAbierto
                      ? 'text-white'
                      : hayCriticaNoLeida
                      ? 'text-vino'
                      : 'text-stone-600'
                  }`}
                />
                <span className="hidden sm:inline font-semibold">Avisos</span>
                {noLeidas.length > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-[5px] text-[10px] font-bold leading-tight tabular-nums ${
                      hayCriticaNoLeida
                        ? 'bg-vino text-white'
                        : 'bg-[#6E8B14] text-white'
                    }`}
                  >
                    {noLeidas.length}
                  </span>
                )}
              </button>

              {/* Drawer Responsivo de Notificaciones (Sheet centrado en móvil, Popover en Desktop) */}
              {notifAbierto && (
                <>
                  <div
                    className="fixed inset-0 z-40 bg-[#0E1210]/40"
                    onClick={() => setNotifAbierto(false)}
                  />
                  <div className="fixed inset-x-3 top-[68px] sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[400px] rounded-[16px] bg-white border border-[#E4E2DD] shadow-pop p-4 z-50 space-y-3 animate-fade-up">
                    <div className="flex items-center justify-between border-b border-[#E4E2DD] pb-2.5">
                      <div>
                        <span className="eyebrow text-[#6E8B14] block">
                          CENTRO DE AVISOS EN VIVO
                        </span>
                        <h3 className="text-[15px] font-bold text-tinta mt-1">
                          Notificaciones del Turno ({noLeidas.length} nuevas)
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
                          onClick={() => setNotifAbierto(false)}
                          className="sm:hidden p-1.5 rounded-[8px] bg-[#EFECE6] text-stone-600"
                          aria-label="Cerrar avisos"
                        >
                          <SittoIcon name="cerrar" className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Filtro rápido por rol */}
                    <div className="grid grid-cols-4 gap-1 bg-[#EFECE6] p-1 rounded-[10px] border border-[#E4E2DD]">
                      {(
                        [
                          { id: 'TODAS', label: 'Todas' },
                          { id: 'SUPERVISION', label: 'WMS/Sup.' },
                          { id: 'PISO', label: 'Piso' },
                          { id: 'UBICACION', label: 'Ubicación' },
                        ] as { id: DestinatarioNotificacion | 'TODAS'; label: string }[]
                      ).map((f) => {
                        const sel = filtroNotif === f.id;
                        return (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setFiltroNotif(f.id)}
                            className={`py-1.5 rounded-[7px] text-[11px] font-semibold transition-colors cursor-pointer ${
                              sel
                                ? 'bg-[#0E1210] text-white'
                                : 'text-stone-600 hover:text-tinta'
                            }`}
                          >
                            {f.label}
                          </button>
                        );
                      })}
                    </div>

                    {/* Lista de notificaciones con acción en 1 toque */}
                    <div className="max-h-[60vh] sm:max-h-[340px] overflow-y-auto divide-y divide-[#E4E2DD] pr-0.5">
                      {notificacionesFiltradas.length === 0 ? (
                        <p className="py-6 text-center text-[13px] text-stone-500">
                          Sin avisos en esta categoría.
                        </p>
                      ) : (
                        notificacionesFiltradas.map((n) => {
                          const esVino = n.nivel === 'CRITICA_VINO';
                          const esOliva = n.nivel === 'OPERATIVA_OLIVA';
                          return (
                            <div
                              key={n.id}
                              className="py-3 first:pt-1 last:pb-1 space-y-2 bg-white"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span
                                    className={`w-2 h-2 rounded-full shrink-0 ${
                                      n.leida
                                        ? 'bg-stone-300'
                                        : esVino
                                        ? 'bg-vino'
                                        : esOliva
                                        ? 'bg-[#6E8B14]'
                                        : 'bg-[#0E1210]'
                                    }`}
                                  />
                                  <span
                                    className={`text-[13px] font-semibold ${
                                      n.leida ? 'text-stone-500' : 'text-tinta'
                                    }`}
                                  >
                                    {n.titulo}
                                  </span>
                                </div>
                                <span className="text-[11px] font-mono text-stone-500 shrink-0 tabular-nums">
                                  {haceMinutos(n.ts)}
                                </span>
                              </div>

                              <p className="text-[12px] text-stone-600 leading-snug">
                                {n.mensaje}
                              </p>

                              <div className="flex items-center justify-between gap-2 pt-0.5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  {n.nroPallet && (
                                    <span className="px-2 py-0.5 rounded-[5px] bg-[#0E1210] text-white font-mono text-[10px] font-semibold">
                                      {n.nroPallet}
                                    </span>
                                  )}
                                  {n.ubicacionWMS && (
                                    <span className="px-2 py-0.5 rounded-[5px] bg-[#ECF4CE] text-[#243016] font-mono text-[10px] font-semibold">
                                      {n.ubicacionWMS}
                                    </span>
                                  )}
                                </div>

                                <button
                                  type="button"
                                  onClick={() => {
                                    navegarDesdeNotificacion(n);
                                    setNotifAbierto(false);
                                  }}
                                  className={`px-2.5 py-1 rounded-[6px] text-[11px] font-semibold cursor-pointer transition-colors shrink-0 ${
                                    esVino
                                      ? 'bg-vino text-white hover:bg-[#0E1210]'
                                      : 'bg-[#6E8B14] text-white hover:bg-[#556D10]'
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
                  </div>
                </>
              )}
            </div>

            {/* Botón Corporativo de Perfil y Selector de Rol */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setMenuAbierto(!menuAbierto);
                  setNotifAbierto(false);
                }}
                aria-expanded={menuAbierto}
                className="min-h-[32px] flex items-center gap-2 p-1 sm:px-2.5 sm:py-1 rounded-[8px] border border-[#E4E2DD] hover:border-[#CFCBC2] bg-[#EFECE6] hover:bg-[#F7FAEB] transition-colors cursor-pointer shrink-0"
                title="Cambiar persona o rol activo"
              >
                <div className="w-6 h-6 rounded-[5px] bg-[#0E1210] text-white flex items-center justify-center text-[10px] font-bold shrink-0">
                  {actorActual.iniciales}
                </div>
                <div className="text-left leading-none hidden sm:block">
                  <span className="text-[12px] font-semibold text-tinta block whitespace-nowrap">
                    {actorActual.nombre}
                  </span>
                  <span className="text-[10px] text-stone-600 font-medium mt-0.5 block whitespace-nowrap">
                    {rolEtiquetaCorta}
                  </span>
                </div>
              </button>

              {/* Drawer Bento de Roles (Responsivo: centrado en móvil, alineado a derecha en desktop) */}
              {menuAbierto && (
                <>
                  <div
                    className="fixed inset-0 z-40 bg-[#0E1210]/40"
                    onClick={() => setMenuAbierto(false)}
                  />
                  <div className="fixed inset-x-3 top-[68px] sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[370px] rounded-[16px] bg-white border border-[#E4E2DD] shadow-pop p-4 z-50 space-y-3 max-h-[82vh] overflow-y-auto">
                    <div className="flex items-center justify-between border-b border-[#E4E2DD] pb-2">
                      <span className="eyebrow text-stone-500">
                        CAMBIAR ROL O TERMINAL EN 1 TOQUE
                      </span>
                      <button
                        type="button"
                        onClick={() => setMenuAbierto(false)}
                        className="text-[12px] font-semibold text-stone-600 hover:text-tinta cursor-pointer"
                      >
                        Cerrar
                      </button>
                    </div>

                    {/* Tarjeta Oscura Sitto Stone 950 (#0E1210): Supervisión Manila y Liz */}
                    <div className="rounded-[12px] bg-[#0E1210] text-white p-3.5 space-y-2.5 border border-[#1F2421]">
                      <div className="flex items-center gap-2">
                        <SittoIcon name="encuentro" className="w-4 h-4 text-[#B4D927]" />
                        <span className="eyebrow text-[#B4D927]">
                          SUPERVISIÓN Y WMS (PC / TABLET)
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {lideres.map((sup) => {
                          const sel = vista === 'TORRE' && liderId === sup.id;
                          return (
                            <button
                              key={sup.id}
                              type="button"
                              onClick={() => {
                                setLider(sup.id);
                                setMenuAbierto(false);
                              }}
                              className={`p-2.5 rounded-[9px] text-left transition-colors flex items-center justify-between cursor-pointer border ${
                                sel
                                  ? 'bg-[#6E8B14] text-white border-[#8FB31A]'
                                  : 'bg-[#1F2421] hover:bg-[#353734] text-white border-[#353734]'
                              }`}
                            >
                              <div>
                                <p className="text-[13px] font-semibold">{sup.nombre}</p>
                                <p
                                  className={`text-[11px] font-normal ${
                                    sel ? 'text-[#ECF4CE]' : 'text-stone-300'
                                  }`}
                                >
                                  {sup.id === 'usr-manila' ? 'WMS y Docs' : 'Líder Piso'}
                                </p>
                              </div>
                              <SittoIcon name="ubicacion" className="w-3.5 h-3.5 shrink-0" />
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Grilla Bento de Operadores en Piso */}
                    <div className="rounded-[12px] bg-[#EFECE6] border border-[#E4E2DD] p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <SittoIcon name="foco" className="w-4 h-4 text-[#6E8B14]" />
                          <span className="eyebrow text-stone-600">
                            OPERADORES EN PISO (MÓVIL 1-TAP)
                          </span>
                        </div>
                        <span className="text-[11px] font-semibold text-[#556D10]">
                          7 activos
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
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
                                setMenuAbierto(false);
                              }}
                              className={`p-2.5 rounded-[9px] text-left flex items-center justify-between gap-1.5 border transition-colors cursor-pointer ${
                                sel
                                  ? 'bg-[#0E1210] text-white border-[#0E1210]'
                                  : bloq
                                  ? 'bg-[#FEE4E2] text-vino border-[#FDA29B]'
                                  : 'bg-white hover:bg-[#F7FAEB] hover:border-[#CFCBC2] text-tinta border-[#E4E2DD]'
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="text-[13px] font-semibold truncate">
                                  {op.nombre}
                                </p>
                                <p
                                  className={`text-[11px] truncate font-normal ${
                                    sel ? 'text-stone-300' : 'text-stone-500'
                                  }`}
                                >
                                  {ZONAS[op.zonaActual].corto}
                                </p>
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
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Accesos Rápidos */}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onOpenNuevaTarea();
                          setMenuAbierto(false);
                        }}
                        className="min-h-[40px] p-2.5 rounded-[9px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <SittoIcon name="mas" className="w-3.5 h-3.5" />
                        <span>Cargar doc. WMS</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          onOpenReporteOsvaldo();
                          setMenuAbierto(false);
                        }}
                        className="min-h-[40px] p-2.5 rounded-[9px] bg-[#EFECE6] hover:bg-[#E4E2DD] border border-[#E4E2DD] text-tinta text-[12px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <SittoIcon name="consumo" className="w-3.5 h-3.5 text-[#6E8B14]" />
                        <span>Reporte turno</span>
                      </button>
                    </div>

                    <div className="pt-2 border-t border-[#E4E2DD] flex items-center justify-between text-[12px]">
                      {onOpenNube && (
                        <button
                          type="button"
                          onClick={() => {
                            onOpenNube();
                            setMenuAbierto(false);
                          }}
                          className="font-semibold text-[#556D10] hover:underline cursor-pointer"
                        >
                          Carpetas Drive/OneDrive
                        </button>
                      )}
                      <div className="flex items-center gap-3 ml-auto">
                        <button
                          type="button"
                          onClick={() => adelantarReloj(5)}
                          className="font-medium text-stone-600 hover:text-tinta cursor-pointer"
                        >
                          +5 min
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            resetearDemo();
                            setMenuAbierto(false);
                          }}
                          className="font-semibold text-vino hover:underline cursor-pointer"
                        >
                          Reiniciar
                        </button>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* ====================================================================
          BANNER FLOTANTE DE NOTIFICACIÓN EN VIVO (TOAST BENTO SITTO 2.0)
         ==================================================================== */}
      {toastActivo && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-20 right-3.5 sm:right-6 z-50 max-w-sm w-[calc(100%-1.75rem)] rounded-[16px] bg-[#0E1210] text-white border border-[#353734] shadow-pop p-4 animate-fade-up space-y-2.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                  toastActivo.nivel === 'CRITICA_VINO'
                    ? 'bg-vino'
                    : toastActivo.nivel === 'OPERATIVA_OLIVA'
                    ? 'bg-[#6E8B14]'
                    : 'bg-[#B4D927]'
                }`}
              />
              <span className="eyebrow text-[#B4D927]">
                NOTIFICACIÓN OPERATIVA EN VIVO
              </span>
            </div>
            <button
              type="button"
              onClick={() => marcarNotificacionLeida(toastActivo.id)}
              className="text-stone-400 hover:text-white cursor-pointer p-0.5"
              aria-label="Cerrar notificación"
            >
              <SittoIcon name="cerrar" className="w-4 h-4" />
            </button>
          </div>

          <div>
            <p className="text-[14px] font-semibold text-white">
              {toastActivo.titulo}
            </p>
            <p className="text-[12px] text-stone-300 mt-0.5 leading-snug">
              {toastActivo.mensaje}
            </p>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              {toastActivo.nroPallet && (
                <span className="px-2 py-0.5 rounded-[5px] bg-[#1F2421] border border-[#353734] font-mono text-[11px] text-white font-semibold">
                  {toastActivo.nroPallet}
                </span>
              )}
              {toastActivo.ubicacionWMS && (
                <span className="px-2 py-0.5 rounded-[5px] bg-[#ECF4CE] font-mono text-[11px] text-[#243016] font-bold">
                  {toastActivo.ubicacionWMS}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => navegarDesdeNotificacion(toastActivo)}
              className="px-3 py-1 rounded-[7px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12px] font-semibold cursor-pointer shrink-0"
            >
              {toastActivo.accionEtiqueta}
            </button>
          </div>
        </div>
      )}

      {/* Barra inferior de pestañas Móvil (<768px) con iOS Safe Area y Touch Targets >=48px */}
      <nav
        aria-label="Navegación móvil inferior"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-[#E4E2DD] px-2 pt-1.5 safe-bottom grid grid-cols-4 gap-1"
      >
        {tabs.map((tab) => {
          const active = vista === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setVista(tab.id)}
              className={`relative min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-[10px] text-[11px] transition-colors cursor-pointer ${
                active
                  ? 'bg-[#0E1210] text-white font-semibold'
                  : 'text-stone-600 hover:text-tinta hover:bg-[#F7FAEB] font-medium'
              }`}
            >
              <SittoIcon
                name={tab.icono}
                className={`w-4 h-4 ${
                  active ? 'text-[#B4D927]' : 'text-stone-500'
                }`}
              />
              <span className="leading-none">{tab.mobileLabel}</span>
              {tab.badge !== undefined && (
                <span
                  className={`absolute top-1 right-2 min-w-[16px] h-4 px-1 rounded-[5px] text-[10px] font-bold text-white flex items-center justify-center tabular-nums ${
                    tab.badgeTone === 'vino' ? 'bg-vino' : 'bg-[#6E8B14]'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </>
  );
}
