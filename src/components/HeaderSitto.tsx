'use client';

import React, { useState, useRef, useEffect } from 'react';
import { SittoLogo } from '@/components/brand/SittoLogo';
import { SittoIcon, IconName } from '@/components/brand/SittoIcon';
import { useSittoOpsStore, VistaSitto } from '@/store/useSittoOpsStore';
import { ZONAS } from '@/data/sitto-catalog';
import { tareaActivaDeOperador } from '@/lib/ops-logic';
import { DestinatarioNotificacion } from '@/types/sitto-ops';
import { abrirInstaladorApp } from '@/components/PwaRegistrar';
import {
  obtenerEstadoPermisoNotificacion,
  solicitarPermisoNotificacion,
  EstadoPermisoNotificacion,
} from '@/lib/dispositivo-notificaciones';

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
    dispararNotificacionPrueba,
    adelantarReloj,
    resetearDemo,
  } = useSittoOpsStore();

  const [menuAbierto, setMenuAbierto] = useState(false);
  const [notifAbierto, setNotifAbierto] = useState(false);
  const [filtroNotif, setFiltroNotif] = useState<DestinatarioNotificacion | 'TODAS'>('TODAS');
  const [redNavegador, setRedNavegador] = useState(true);
  const [simularCámaraSinSeñal, setSimularCámaraSinSeñal] = useState(false);
  const [permisoNotif, setPermisoNotif] = useState<EstadoPermisoNotificacion>('default');
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setPermisoNotif(obtenerEstadoPermisoNotificacion());
  }, []);

  const handleActivarNotificaciones = async () => {
    const ok = await solicitarPermisoNotificacion();
    setPermisoNotif(obtenerEstadoPermisoNotificacion());
    if (ok) {
      await dispararNotificacionPrueba();
    }
  };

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
      ? 'Supervisión'
      : actorActual.rol === 'COLIDER_PISO'
      ? 'Coordinación'
      : 'Operador';

  const tabs: {
    id: VistaSitto;
    label: string;
    shortLabel: string;
    mobileLabel: string;
    icono: IconName;
    badge?: number;
  }[] = [
    {
      id: 'TORRE',
      label: 'Tablero y Tareas',
      shortLabel: 'Tablero',
      mobileLabel: 'Tablero',
      icono: 'encuentro',
    },
    {
      id: 'PISO',
      label: 'Mis Tareas',
      shortLabel: 'Mis Tareas',
      mobileLabel: 'Mis Tareas',
      icono: 'foco',
    },
    {
      id: 'PACKAGING',
      label: 'Lugares y Guardado',
      shortLabel: 'Lugares',
      mobileLabel: 'Lugares',
      icono: 'ubicacion',
      badge: palletizadoCount > 0 ? palletizadoCount : undefined,
    },
    {
      id: 'DATOS',
      label: 'Presupuesto y Resultados',
      shortLabel: 'Presupuesto',
      mobileLabel: 'Resultados',
      icono: 'afluencia',
    },
  ];

  const haceMinutos = (ts: number) => {
    const diff = Math.max(1, Math.round((Date.now() - ts) / 60_000));
    return diff === 1 ? 'hace 1 min' : `hace ${diff} min`;
  };

  return (
    <>
      {/* Banner superior si está sin conexión a internet */}
      {!estaEnLinea && (
        <div className="bg-[#0E1210] text-white px-4 py-2 text-[12px] sm:text-[13px] flex flex-wrap items-center justify-center gap-2 text-center border-b border-[#1F2421] sticky top-0 z-40">
          <span className="w-2 h-2 rounded-full bg-[#B4D927] shrink-0" />
          <span className="font-normal">
            <strong className="font-semibold">Modo sin internet:</strong>{' '}
            Podés seguir trabajando con tranquilidad. Tus cambios se guardan solos en el dispositivo y se sincronizarán al volver la conexión.
          </span>
          {simularCámaraSinSeñal && (
            <button
              type="button"
              onClick={() => setSimularCámaraSinSeñal(false)}
              className="ml-1 px-2.5 py-0.5 rounded-[6px] bg-[#1F2421] hover:bg-[#353734] border border-[#353734] text-[11px] font-semibold cursor-pointer"
            >
              Reconectar
            </button>
          )}
        </div>
      )}

      {/* Header exclusivo para tablet (768px-1023px). En móviles (<768px) no hay NAV superior; en Desktop (>=1024px) se usa el Sidebar izquierdo */}
      <header className="hidden md:flex lg:hidden sticky top-0 z-30 bg-white border-b border-[#E4E2DD]">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-5 h-14 w-full flex items-center justify-between gap-3">
          {/* 1. Izquierda: Logo oficial en tablet */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setVista('TORRE');
                setNotifAbierto(false);
                setMenuAbierto(false);
              }}
              className="flex items-center gap-1.5 cursor-pointer focus:outline-none shrink-0 py-1"
              title="Ir al Tablero Principal Sitto"
            >
              <SittoLogo variant="color" className="h-[25px] w-auto" />
            </button>
          </div>

          {/* 2. Centro: Navegación de Vistas en Tablet */}
          <nav
            aria-label="Navegación tablet"
            className="flex items-center bg-[#EFECE6] p-1 rounded-[10px] border border-[#E4E2DD] shrink-0"
          >
            {tabs.map((tab) => {
              const active = vista === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setVista(tab.id);
                    setNotifAbierto(false);
                    setMenuAbierto(false);
                  }}
                  aria-current={active ? 'page' : undefined}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] text-[12px] whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0E1210] text-white font-semibold shadow-2xs'
                      : 'text-stone-600 hover:text-tinta hover:bg-[#EFECE6] font-medium'
                  }`}
                >
                  <SittoIcon
                    name={tab.icono}
                    className={`w-3.5 h-3.5 shrink-0 ${
                      active ? 'text-[#B4D927]' : 'text-stone-500'
                    }`}
                  />
                  <span>{tab.mobileLabel}</span>
                  {tab.badge !== undefined && (
                    <span
                      className={`px-1.5 py-0.5 rounded-[5px] text-[10px] font-bold leading-tight tabular-nums ${
                        active
                          ? 'bg-[#1F2421] text-stone-200 border border-[#353734]'
                          : 'bg-[#EFECE6] text-stone-700 border border-[#E4E2DD]'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* 3. Derecha: Descargar App + Conexión + Avisos + Perfil en Tablet */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={abrirInstaladorApp}
              className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] bg-[#F7FAEB] hover:bg-[#ECF4CE] text-[#243016] border border-[#D8E99D] text-[11px] font-bold transition-colors cursor-pointer shrink-0"
              title="Descargar e instalar Sitto Ops en esta tablet o celular"
            >
              <SittoIcon name="rapido" className="w-3.5 h-3.5 text-[#6E8B14]" />
              <span>Descargar App</span>
            </button>

            <button
              type="button"
              onClick={() => setSimularCámaraSinSeñal(!simularCámaraSinSeñal)}
              className={`min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] border text-[11px] font-semibold transition-colors cursor-pointer shrink-0 ${
                estaEnLinea
                  ? 'bg-[#EFECE6] hover:bg-[#E4E2DD] text-stone-700 border-[#E4E2DD]'
                  : 'bg-[#0E1210] text-[#FF5C5C] border-[#7A1C1C] font-bold'
              }`}
              title="Estado de la conexión"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  estaEnLinea ? 'bg-[#6E8B14]' : 'bg-[#FF5C5C]'
                }`}
              />
              <span>{estaEnLinea ? 'En línea' : 'Sin red'}</span>
            </button>

            {/* Botón Avisos Tablet */}
            <button
              type="button"
              onClick={() => {
                setNotifAbierto(!notifAbierto);
                setMenuAbierto(false);
              }}
              aria-expanded={notifAbierto}
              aria-label="Avisos del equipo"
              className={`min-h-[36px] relative flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] border text-[12px] transition-colors cursor-pointer ${
                notifAbierto
                  ? 'bg-[#0E1210] text-white border-[#0E1210] font-semibold'
                  : 'bg-white text-tinta border-[#E4E2DD] hover:border-[#CFCBC2] hover:bg-[#EFECE6] font-medium'
              }`}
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
              <span className="font-semibold">Avisos</span>
              {noLeidas.length > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-[5px] text-[10px] font-bold leading-tight tabular-nums ${
                    hayCriticaNoLeida
                      ? 'bg-[#B42318] text-white'
                      : 'bg-[#0E1210] text-stone-200 border border-[#353734]'
                  }`}
                >
                  {noLeidas.length}
                </span>
              )}
            </button>

            {/* Botón Perfil Tablet */}
            <button
              type="button"
              onClick={() => {
                setMenuAbierto(!menuAbierto);
                setNotifAbierto(false);
              }}
              aria-expanded={menuAbierto}
              className="min-h-[36px] flex items-center gap-2 p-1 pl-1.5 pr-2.5 rounded-[8px] border border-[#E4E2DD] hover:border-[#CFCBC2] bg-[#EFECE6] hover:bg-[#E4E2DD] transition-colors cursor-pointer shrink-0"
              title="Cambiar de usuario"
            >
              <div className="w-6 h-6 rounded-[5px] bg-[#0E1210] text-white flex items-center justify-center text-[10px] font-bold shrink-0">
                {actorActual.iniciales}
              </div>
              <div className="text-left leading-none">
                <span className="text-[12px] font-semibold text-tinta block whitespace-nowrap">
                  {actorActual.nombre}
                </span>
                <span className="text-[10px] text-stone-600 font-medium mt-0.5 block whitespace-nowrap">
                  {rolEtiquetaCorta}
                </span>
              </div>
            </button>
          </div>
        </div>
      </header>

      {/* ====================================================================
          DRAWER / BOTTOM SHEET DE AVISOS Y NOTIFICACIONES (SITTO 2.0 BENTO)
          ==================================================================== */}
      {notifAbierto && (
        <>
          <div
            className="fixed inset-0 z-40 bg-[#0E1210]/50 backdrop-blur-xs transition-opacity"
            onClick={() => setNotifAbierto(false)}
          />
          <section
            aria-label="Panel de avisos y notificaciones"
            className="fixed inset-x-0 bottom-0 md:bottom-auto md:top-16 md:right-5 md:left-auto md:w-[440px] z-50 rounded-t-[24px] md:rounded-[18px] bg-white border-t md:border border-[#E4E2DD] shadow-sheet md:shadow-pop p-4 sm:p-5 max-h-[88vh] md:max-h-[82vh] flex flex-col animate-sheet-up md:animate-fade-up"
          >
            {/* Manija táctil de arrastre en móvil */}
            <div className="md:hidden w-12 h-1.5 rounded-full bg-stone-300 mx-auto mb-3 shrink-0" />

            {/* Cabecera del panel */}
            <div className="flex items-center justify-between border-b border-[#E4E2DD] pb-3 shrink-0">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <h3 className="text-[17px] font-bold text-tinta tracking-tight">
                    Avisos del Equipo
                  </h3>
                  {noLeidas.length > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-[#B42318] text-white text-[11px] font-bold tabular-nums">
                      {noLeidas.length} sin leer
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-stone-600">
                  Desvíos, autorizaciones y comunicación en tiempo real.
                </p>
              </div>

              <div className="flex items-center gap-2">
                {noLeidas.length > 0 && (
                  <button
                    type="button"
                    onClick={marcarTodasNotificacionesLeidas}
                    className="text-[11.5px] font-semibold text-[#556D10] hover:underline cursor-pointer px-2 py-1"
                  >
                    Marcar leídos
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setNotifAbierto(false)}
                  className="p-1.5 rounded-[8px] bg-[#EFECE6] hover:bg-[#E4E2DD] text-stone-700 cursor-pointer transition-colors"
                  aria-label="Cerrar avisos"
                >
                  <SittoIcon name="cerrar" className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Banner de Integración con Notificaciones del Dispositivo (OS / Celular / PC) */}
            <div className="my-2.5 p-2.5 rounded-[10px] bg-[#F7FAEB] border border-[#D8E99D] flex items-center justify-between gap-2.5 text-[12px] shadow-2xs">
              <div className="flex items-center gap-2 min-w-0">
                <SittoIcon name="alerta" className="w-4 h-4 text-[#6E8B14] shrink-0" />
                <div className="min-w-0">
                  <span className="font-bold text-[#243016] block leading-tight">
                    {permisoNotif === 'granted'
                      ? 'Avisos en tu dispositivo activos'
                      : permisoNotif === 'denied'
                      ? 'Avisos en dispositivo bloqueados'
                      : 'Avisos al celular o computadora'}
                  </span>
                  <span className="text-[10.5px] text-stone-600 truncate block mt-0.5">
                    {permisoNotif === 'granted'
                      ? 'Recibirás respuestas de supervisión y desvíos en el panel del sistema'
                      : permisoNotif === 'denied'
                      ? 'Permitilas desde el candado de la barra del navegador'
                      : 'Te avisará con sonido y vibración ante respuestas y asignaciones'}
                  </span>
                </div>
              </div>
              {permisoNotif !== 'denied' && (
                <button
                  type="button"
                  onClick={handleActivarNotificaciones}
                  className="px-2.5 py-1 rounded-[6px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[11px] font-bold shrink-0 cursor-pointer transition-colors shadow-2xs"
                >
                  {permisoNotif === 'granted' ? 'Probar' : 'Activar'}
                </button>
              )}
            </div>

            {/* Segmented Control por Destinatario */}
            <div className="grid grid-cols-4 gap-1 bg-[#EFECE6] p-1 rounded-[10px] border border-[#E4E2DD] my-3 shrink-0">
              {(
                [
                  { id: 'TODAS', label: 'Todos' },
                  { id: 'SUPERVISION', label: 'Supervisión' },
                  { id: 'PISO', label: 'Operadores' },
                  { id: 'UBICACION', label: 'Guardado' },
                ] as { id: DestinatarioNotificacion | 'TODAS'; label: string }[]
              ).map((f) => {
                const sel = filtroNotif === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFiltroNotif(f.id)}
                    className={`py-1.5 rounded-[7px] text-[11.5px] font-semibold transition-colors cursor-pointer text-center ${
                      sel
                        ? 'bg-[#0E1210] text-white shadow-2xs'
                        : 'text-stone-600 hover:text-tinta font-medium'
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>

            {/* Lista Scrollable con Bloques Diferenciados de Alto Contraste */}
            <div className="flex-1 overflow-y-auto space-y-3 pr-0.5">
              {notificacionesFiltradas.length === 0 ? (
                <div className="py-12 text-center space-y-1">
                  <p className="text-[14px] font-semibold text-tinta">
                    Sin avisos pendientes
                  </p>
                  <p className="text-[12px] text-stone-500">
                    No hay mensajes en esta categoría por el momento.
                  </p>
                </div>
              ) : (
                notificacionesFiltradas.map((n) => {
                  const esVino = n.nivel === 'CRITICA_VINO';
                  const esOliva = n.nivel === 'OPERATIVA_OLIVA';

                  return (
                    <article
                      key={n.id}
                      className={`rounded-[14px] p-4 space-y-3 transition-colors border shadow-2xs ${
                        n.leida
                          ? 'bg-[#F6F5F0] border-[#E4E2DD] opacity-80'
                          : esVino
                          ? 'bg-[#FFF5F5] border-[#FDA29B] border-l-[5px] border-l-[#B42318]'
                          : esOliva
                          ? 'bg-[#F7FAEB] border-[#D8E99D] border-l-[5px] border-l-[#6E8B14]'
                          : 'bg-white border-[#E4E2DD] border-l-[5px] border-l-[#353734]'
                      }`}
                    >
                      {/* Cabecera del aviso */}
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[6px] text-[10.5px] font-bold uppercase tracking-wider ${
                            n.leida
                              ? 'bg-white text-stone-600 border border-[#E4E2DD]'
                              : esVino
                              ? 'bg-[#B42318] text-white shadow-2xs'
                              : esOliva
                              ? 'bg-[#ECF4CE] text-[#243016] border border-[#8FB31A]'
                              : 'bg-[#EFECE6] text-stone-700 border border-[#E4E2DD]'
                          }`}
                        >
                          <SittoIcon
                            name={esVino ? 'alerta' : esOliva ? 'confirmar' : 'foco'}
                            className="w-3 h-3"
                          />
                          <span>
                            {esVino
                              ? 'Desvío / Prioridad Alta'
                              : esOliva
                              ? 'Respuesta de Supervisión'
                              : 'Aviso General'}
                          </span>
                        </span>
                        <span className="text-[11px] font-sans font-medium text-stone-500 shrink-0 tabular-nums">
                          {haceMinutos(n.ts)}
                        </span>
                      </div>

                      {/* Título y Mensaje */}
                      <div className="space-y-1">
                        <h4
                          className={`text-[14.5px] font-bold leading-snug ${
                            n.leida ? 'text-stone-700' : 'text-tinta'
                          }`}
                        >
                          {n.titulo}
                        </h4>

                        {/* Si es respuesta de supervisión, bloque destacado para máxima legibilidad */}
                        {esOliva ? (
                          <div className="bg-white rounded-[10px] p-3 border border-[#D8E99D] mt-2 space-y-1">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-[#6E8B14] block">
                              Indicación Oficial de Supervisión
                            </span>
                            <p className="text-[13px] sm:text-[14px] font-semibold text-tinta leading-relaxed">
                              &ldquo;{n.mensaje}&rdquo;
                            </p>
                          </div>
                        ) : (
                          <p className="text-[12.5px] text-stone-700 leading-relaxed font-normal">
                            {n.mensaje}
                          </p>
                        )}
                      </div>

                      {/* Referencias operativas (Pallet + Ubicación) + CTA de acción directa */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1.5 border-t border-[#E4E2DD]/70">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {n.codigoDocumento && (
                            <span className="px-2 py-0.5 rounded-[5px] bg-[#EFECE6] text-stone-700 border border-[#E4E2DD] font-sans tabular-nums text-[10.5px] font-bold">
                              {n.codigoDocumento}
                            </span>
                          )}
                          {n.nroPallet && (
                            <span className="px-2 py-0.5 rounded-[5px] bg-[#0E1210] text-white font-sans tabular-nums text-[10.5px] font-bold">
                              {n.nroPallet}
                            </span>
                          )}
                          {n.ubicacionWMS && (
                            <span className="px-2 py-0.5 rounded-[5px] bg-[#ECF4CE] text-[#243016] border border-[#D8E99D] font-sans tabular-nums text-[10.5px] font-bold">
                              {n.ubicacionWMS}
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            marcarNotificacionLeida(n.id);
                            navegarDesdeNotificacion(n);
                            setNotifAbierto(false);
                          }}
                          className={`min-h-[34px] px-3.5 py-1.5 rounded-[8px] text-[11.5px] font-bold cursor-pointer transition-colors shrink-0 inline-flex items-center justify-center gap-1.5 shadow-2xs whitespace-nowrap ${
                            esVino
                              ? 'bg-[#B42318] hover:bg-[#911d13] text-white'
                              : 'bg-[#6E8B14] hover:bg-[#556D10] text-white'
                          }`}
                        >
                          <span>{n.accionEtiqueta}</span>
                          <span>&rarr;</span>
                        </button>
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </section>
        </>
      )}

      {/* ====================================================================
          DRAWER / BOTTOM SHEET DE PERFIL Y CAMBIO DE USUARIO (SITTO 2.0 BENTO)
          ==================================================================== */}
      {menuAbierto && (
        <>
          <div
            className="fixed inset-0 z-40 bg-[#0E1210]/50 backdrop-blur-xs transition-opacity"
            onClick={() => setMenuAbierto(false)}
          />
          <section
            aria-label="Panel de usuario y cambio de rol"
            className="fixed inset-x-0 bottom-0 md:bottom-auto md:top-16 md:right-5 md:left-auto md:w-[400px] z-50 rounded-t-[24px] md:rounded-[18px] bg-white border-t md:border border-[#E4E2DD] shadow-sheet md:shadow-pop p-4 sm:p-5 max-h-[88vh] md:max-h-[82vh] overflow-y-auto space-y-4 animate-sheet-up md:animate-fade-up"
          >
            {/* Manija táctil de arrastre en móvil */}
            <div className="md:hidden w-12 h-1.5 rounded-full bg-stone-300 mx-auto mb-2 shrink-0" />

            {/* Cabecera del usuario activo */}
            <div className="flex items-center justify-between border-b border-[#E4E2DD] pb-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-[10px] bg-[#0E1210] text-white flex items-center justify-center text-[13px] font-bold shrink-0">
                  {actorActual.iniciales}
                </div>
                <div>
                  <h3 className="text-[15px] font-bold text-tinta leading-tight">
                    {actorActual.nombre}
                  </h3>
                  <p className="text-[11.5px] text-stone-600 font-medium mt-0.5">
                    {actorActual.rol === 'LIDER_EQUIPO'
                      ? 'Supervisora Sede Central ATL'
                      : actorActual.rol === 'COLIDER_PISO'
                      ? 'Coordinadora de Piso'
                      : 'Operador Logístico'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setMenuAbierto(false)}
                className="p-1.5 rounded-[8px] bg-[#EFECE6] hover:bg-[#E4E2DD] text-stone-700 cursor-pointer transition-colors"
                aria-label="Cerrar panel de usuario"
              >
                <SittoIcon name="cerrar" className="w-4 h-4" />
              </button>
            </div>

            {/* Acceso Rápido Móvil a Presupuesto y Resultados WMS */}
            <div className="space-y-2">
              <span className="eyebrow text-stone-500 block">VISTAS Y OPERACIÓN</span>
              <button
                type="button"
                onClick={() => {
                  setVista('DATOS');
                  setMenuAbierto(false);
                }}
                className={`w-full p-3 rounded-[12px] border text-left flex items-center justify-between gap-3 transition-colors cursor-pointer shadow-2xs ${
                  vista === 'DATOS'
                    ? 'bg-[#0E1210] text-white border-[#0E1210]'
                    : 'bg-[#EFECE6] hover:bg-[#E4E2DD] text-tinta border-[#E4E2DD]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0 ${
                      vista === 'DATOS'
                        ? 'bg-[#1F2421] text-[#B4D927]'
                        : 'bg-white text-stone-700 border border-[#E4E2DD]'
                    }`}
                  >
                    <SittoIcon name="afluencia" className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[13px] font-bold block truncate">
                      Presupuesto y Resultados WMS
                    </span>
                    <span
                      className={`text-[11px] block truncate ${
                        vista === 'DATOS' ? 'text-stone-300' : 'text-stone-600'
                      }`}
                    >
                      Tiempos SLA y volumen de bultos
                    </span>
                  </div>
                </div>
                <span className="text-[13px] font-bold shrink-0">&rarr;</span>
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onOpenNuevaTarea();
                    setMenuAbierto(false);
                  }}
                  className="min-h-[42px] px-3 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12px] font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                >
                  <SittoIcon name="mas" className="w-3.5 h-3.5" />
                  <span>Nueva tarea</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onOpenReporteOsvaldo();
                    setMenuAbierto(false);
                  }}
                  className="min-h-[42px] px-3 rounded-[10px] bg-white hover:bg-stone-50 border border-[#E4E2DD] text-tinta text-[12px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                >
                  <SittoIcon name="consumo" className="w-3.5 h-3.5 text-[#6E8B14]" />
                  <span>Reporte del día</span>
                </button>
              </div>
            </div>

            {/* Supervisión y Coordinación */}
            <div className="rounded-[12px] bg-[#0E1210] text-white p-3.5 space-y-2.5 border border-[#1F2421]">
              <div className="flex items-center gap-2">
                <SittoIcon name="encuentro" className="w-4 h-4 text-[#B4D927]" />
                <span className="eyebrow text-[#B4D927]">
                  SUPERVISIÓN Y COORDINACIÓN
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
                        setVista('TORRE');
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
                          {sup.id === 'usr-manila' ? 'Supervisora' : 'Coordinadora'}
                        </p>
                      </div>
                      <SittoIcon name="ubicacion" className="w-3.5 h-3.5 shrink-0" />
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Operadores del equipo */}
            <div className="rounded-[12px] bg-[#EFECE6] border border-[#E4E2DD] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <SittoIcon name="foco" className="w-4 h-4 text-[#6E8B14]" />
                  <span className="eyebrow text-stone-600">
                    OPERADORES DEL EQUIPO
                  </span>
                </div>
                <span className="text-[11px] font-semibold text-[#556D10]">
                  {operadores.length} activos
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
                          : 'bg-white hover:bg-[#EFECE6] hover:border-[#CFCBC2] text-tinta border-[#E4E2DD]'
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

            {/* Descarga e Instalación como App Nativa */}
            <div className="pt-2 border-t border-[#E4E2DD] space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  setMenuAbierto(false);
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
                  onClick={() => setSimularCámaraSinSeñal(!simularCámaraSinSeñal)}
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
                    setMenuAbierto(false);
                  }}
                  className="font-semibold text-vino hover:underline cursor-pointer"
                >
                  Restablecer datos
                </button>
              </div>
            </div>
          </section>
        </>
      )}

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
                AVISO DEL EQUIPO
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
                <span className="px-2 py-0.5 rounded-[5px] bg-[#1F2421] border border-[#353734] font-sans tabular-nums text-[11px] text-white font-semibold">
                  {toastActivo.nroPallet}
                </span>
              )}
              {toastActivo.ubicacionWMS && (
                <span className="px-2 py-0.5 rounded-[5px] bg-[#ECF4CE] font-sans tabular-nums text-[11px] text-[#243016] font-bold">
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

      {/* ====================================================================
          BARRA DE NAVEGACIÓN MÓVIL INFERIOR UNIFICADA (5 MÓDULOS DE PULGAR)
          ==================================================================== */}
      <nav
        aria-label="Navegación móvil inferior unificada"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-[#E4E2DD] px-1 py-1 safe-bottom grid grid-cols-5 gap-0.5 shadow-sheet"
      >
        {/* 1. Tablero de Supervisión */}
        <button
          type="button"
          onClick={() => {
            setVista('TORRE');
            setNotifAbierto(false);
            setMenuAbierto(false);
          }}
          className={`relative min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-[10px] text-[10px] sm:text-[11px] transition-colors cursor-pointer ${
            vista === 'TORRE' && !notifAbierto && !menuAbierto
              ? 'bg-[#0E1210] text-white font-semibold shadow-2xs'
              : 'text-stone-600 hover:text-tinta hover:bg-[#EFECE6] font-medium'
          }`}
        >
          <SittoIcon
            name="encuentro"
            className={`w-4 h-4 ${
              vista === 'TORRE' && !notifAbierto && !menuAbierto
                ? 'text-[#B4D927]'
                : 'text-stone-500'
            }`}
          />
          <span className="leading-none">Tablero</span>
        </button>

        {/* 2. Mis Tareas en Piso */}
        <button
          type="button"
          onClick={() => {
            setVista('PISO');
            setNotifAbierto(false);
            setMenuAbierto(false);
          }}
          className={`relative min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-[10px] text-[10px] sm:text-[11px] transition-colors cursor-pointer ${
            vista === 'PISO' && !notifAbierto && !menuAbierto
              ? 'bg-[#0E1210] text-white font-semibold shadow-2xs'
              : 'text-stone-600 hover:text-tinta hover:bg-[#EFECE6] font-medium'
          }`}
        >
          <SittoIcon
            name="foco"
            className={`w-4 h-4 ${
              vista === 'PISO' && !notifAbierto && !menuAbierto
                ? 'text-[#B4D927]'
                : 'text-stone-500'
            }`}
          />
          <span className="leading-none">Mis Tareas</span>
        </button>

        {/* 3. Lugares y Guardado */}
        <button
          type="button"
          onClick={() => {
            setVista('PACKAGING');
            setNotifAbierto(false);
            setMenuAbierto(false);
          }}
          className={`relative min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-[10px] text-[10px] sm:text-[11px] transition-colors cursor-pointer ${
            vista === 'PACKAGING' && !notifAbierto && !menuAbierto
              ? 'bg-[#0E1210] text-white font-semibold shadow-2xs'
              : 'text-stone-600 hover:text-tinta hover:bg-[#EFECE6] font-medium'
          }`}
        >
          <SittoIcon
            name="ubicacion"
            className={`w-4 h-4 ${
              vista === 'PACKAGING' && !notifAbierto && !menuAbierto
                ? 'text-[#B4D927]'
                : 'text-stone-500'
            }`}
          />
          <span className="leading-none">Lugares</span>
          {palletizadoCount > 0 && (
            <span className="absolute top-1 right-2 min-w-[16px] h-4 px-1 rounded-[5px] bg-[#EFECE6] text-stone-700 border border-[#E4E2DD] text-[10px] font-bold tabular-nums flex items-center justify-center">
              {palletizadoCount}
            </span>
          )}
        </button>

        {/* 4. Avisos del Turno con Badge Dinámico */}
        <button
          type="button"
          onClick={() => {
            setNotifAbierto(!notifAbierto);
            setMenuAbierto(false);
          }}
          className={`relative min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-[10px] text-[10px] sm:text-[11px] transition-colors cursor-pointer ${
            notifAbierto
              ? 'bg-[#0E1210] text-white font-semibold shadow-2xs'
              : 'text-stone-600 hover:text-tinta hover:bg-[#EFECE6] font-medium'
          }`}
        >
          <SittoIcon
            name="alerta"
            className={`w-4 h-4 ${
              notifAbierto
                ? 'text-[#B4D927]'
                : hayCriticaNoLeida
                ? 'text-vino animate-pulse'
                : 'text-stone-500'
            }`}
          />
          <span className="leading-none">Avisos</span>
          {noLeidas.length > 0 && (
            <span
              className={`absolute top-1 right-1.5 min-w-[16px] h-4 px-1 rounded-[5px] text-[10px] font-bold tabular-nums flex items-center justify-center ${
                hayCriticaNoLeida
                  ? 'bg-[#B42318] text-white animate-pulse'
                  : 'bg-[#0E1210] text-stone-200 border border-[#353734]'
              }`}
            >
              {noLeidas.length}
            </span>
          )}
        </button>

        {/* 5. Perfil / Switch de Rol y Acceso a Métricas */}
        <button
          type="button"
          onClick={() => {
            setMenuAbierto(!menuAbierto);
            setNotifAbierto(false);
          }}
          className={`relative min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-[10px] text-[10px] sm:text-[11px] transition-colors cursor-pointer ${
            menuAbierto || (vista === 'DATOS' && !notifAbierto)
              ? 'bg-[#0E1210] text-white font-semibold shadow-2xs'
              : 'text-stone-600 hover:text-tinta hover:bg-[#EFECE6] font-medium'
          }`}
        >
          <div className="relative">
            <div
              className={`w-5 h-5 rounded-[5px] flex items-center justify-center text-[9px] font-bold ${
                menuAbierto || (vista === 'DATOS' && !notifAbierto)
                  ? 'bg-[#243016] text-[#B4D927] border border-[#6E8B14]'
                  : 'bg-[#0E1210] text-white'
              }`}
            >
              {actorActual.iniciales}
            </div>
            <span
              className={`absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full border border-white ${
                estaEnLinea ? 'bg-[#6E8B14]' : 'bg-vino'
              }`}
            />
          </div>
          <span className="leading-none truncate max-w-[56px]">
            {actorActual.nombre.split(' ')[0]}
          </span>
        </button>
      </nav>
    </>
  );
}
