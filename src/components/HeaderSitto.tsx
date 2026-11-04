'use client';

import React, { useState, useEffect } from 'react';
import { SittoLogo } from '@/components/brand/SittoLogo';
import { SittoIcon, IconName } from '@/components/brand/SittoIcon';
import { useSittoOpsStore, VistaSitto } from '@/store/useSittoOpsStore';
import { abrirInstaladorApp } from '@/components/PwaRegistrar';
import { ModalCambioRol } from '@/components/common/ModalCambioRol';
import { NotificacionesDrawer } from '@/components/common/NotificacionesDrawer';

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
    operadorId,
    miembros,
    tareas,
    notificaciones,
    adelantarReloj,
  } = useSittoOpsStore();

  const [menuAbierto, setMenuAbierto] = useState(false);
  const [notifAbierto, setNotifAbierto] = useState(false);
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

  const estaEnLinea = redNavegador && !simularCámaraSinSeñal;
  const bloqueadasCount = tareas.filter((t) => t.estado === 'BLOQUEADA').length;
  const palletizadoCount = tareas.filter(
    (t) =>
      (t.zona === 'ZONA_PACKAGING' || t.tipo === 'UBICACION_PALLET') &&
      (t.estado === 'EN_EJECUCION' || t.estado === 'PENDIENTE')
  ).length;

  const noLeidas = notificaciones.filter((n) => !n.leida);
  const hayCriticaNoLeida = noLeidas.some((n) => n.nivel === 'CRITICA_VINO');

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

      {/* Header móvil (<768px): Zona segura anti-notch y barra de estado con fondo sólido */}
      <header className="md:hidden sticky top-0 z-30 bg-white border-b border-[#E4E2DD] pt-[env(safe-area-inset-top)] px-3.5 h-[calc(48px+env(safe-area-inset-top))] flex items-center justify-between shadow-2xs">
        <button
          type="button"
          onClick={() => {
            setVista('TORRE');
            setNotifAbierto(false);
            setMenuAbierto(false);
          }}
          className="flex items-center cursor-pointer focus:outline-none py-1"
          title="Ir al Tablero Principal Sitto"
        >
          <SittoLogo variant="color" className="h-5 w-auto" />
        </button>

        <div className="flex items-center gap-2.5">
          {/* Indicador de conexión */}
          <span className="flex items-center gap-1.5 text-[11px] font-semibold text-stone-600">
            <span
              className={`w-2 h-2 rounded-full ${
                estaEnLinea ? 'bg-[#6E8B14]' : 'bg-[#B42318]'
              }`}
            />
            <span>{estaEnLinea ? 'En línea' : 'Sin red'}</span>
          </span>

          {/* Botón rápido perfil / cambio de usuario */}
          <button
            type="button"
            onClick={() => setMenuAbierto(true)}
            className="w-7 h-7 rounded-[7px] bg-[#0E1210] text-white flex items-center justify-center text-[10.5px] font-bold cursor-pointer transition-colors shadow-2xs"
            aria-label="Cambiar usuario"
          >
            {actorActual.iniciales}
          </button>
        </div>
      </header>

      {/* Header exclusivo para tablet (768px-1023px). Sólido, sin transparencias */}
      <header className="hidden md:flex lg:hidden sticky top-0 z-30 bg-white border-b border-[#E4E2DD]">
        <div className="w-full px-3 sm:px-5 h-14 flex items-center justify-between gap-2 overflow-hidden">
          {/* 1. Izquierda: Logo oficial en tablet */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setVista('TORRE');
                setNotifAbierto(false);
                setMenuAbierto(false);
              }}
              className="flex items-center cursor-pointer focus:outline-none shrink-0 py-1"
              title="Ir al Tablero Principal Sitto"
            >
              <SittoLogo variant="color" className="h-6 w-auto" />
            </button>
          </div>

          {/* 2. Centro: Navegación de Vistas en Tablet */}
          <nav
            aria-label="Navegación tablet"
            className="flex items-center bg-[#EFECE6] p-0.5 sm:p-1 rounded-[10px] border border-[#E4E2DD] shrink-0 overflow-x-auto no-scrollbar max-w-[420px]"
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
                  className={`flex items-center gap-1 px-2 py-1 rounded-[7px] text-[11px] whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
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
                      className={`px-1 py-0.2 rounded-[4px] text-[9.5px] font-bold leading-tight tabular-nums ${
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
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={abrirInstaladorApp}
              className="min-h-[32px] inline-flex items-center gap-1 px-2 py-1 rounded-[7px] bg-[#F7FAEB] hover:bg-[#ECF4CE] text-[#243016] border border-[#D8E99D] text-[11px] font-bold transition-colors cursor-pointer shrink-0"
              title="Descargar e instalar Sitto en este equipo"
            >
              <SittoIcon name="rapido" className="w-3.5 h-3.5 text-[#6E8B14]" />
              <span className="hidden xl:inline">Descargar App</span>
              <span className="inline xl:hidden">App</span>
            </button>

            <button
              type="button"
              onClick={() => setSimularCámaraSinSeñal(!simularCámaraSinSeñal)}
              className={`min-h-[32px] inline-flex items-center gap-1.5 px-2 py-1 rounded-[7px] border text-[11px] font-semibold transition-colors cursor-pointer shrink-0 ${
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
              <span className="hidden xl:inline">{estaEnLinea ? 'En línea' : 'Sin red'}</span>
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
              className={`min-h-[32px] relative flex items-center gap-1 px-2 py-1 rounded-[7px] border text-[11px] transition-colors cursor-pointer shrink-0 ${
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
              <span className="hidden xl:inline font-semibold">Avisos</span>
              {noLeidas.length > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-bold leading-tight tabular-nums ${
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
              className="min-h-[32px] flex items-center gap-1.5 p-1 px-1.5 rounded-[7px] border border-[#E4E2DD] hover:border-[#CFCBC2] bg-[#EFECE6] hover:bg-[#E4E2DD] transition-colors cursor-pointer shrink-0"
              title="Cambiar de usuario"
            >
              <div className="w-5 h-5 rounded-[4px] bg-[#0E1210] text-white flex items-center justify-center text-[9px] font-bold shrink-0">
                {actorActual.iniciales}
              </div>
              <span className="text-[11px] font-semibold text-tinta hidden xl:inline whitespace-nowrap">
                {actorActual.nombre}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Modales y Drawers compartidos */}
      <NotificacionesDrawer
        abierto={notifAbierto}
        onClose={() => setNotifAbierto(false)}
      />

      <ModalCambioRol
        abierto={menuAbierto}
        onClose={() => setMenuAbierto(false)}
        onOpenNuevaTarea={onOpenNuevaTarea}
        onOpenReporteOsvaldo={onOpenReporteOsvaldo}
      />

      {/* ====================================================================
          BARRA DE NAVEGACIÓN MÓVIL INFERIOR UNIFICADA (ZONA SEGURA Y ERGONOMÍA 48PX+)
          ==================================================================== */}
      <nav
        aria-label="Navegación móvil inferior unificada"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-[#E4E2DD] px-2 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] grid grid-cols-5 gap-1 shadow-sheet"
      >
        {/* 1. Tablero de Supervisión */}
        <button
          type="button"
          onClick={() => {
            setVista('TORRE');
            setNotifAbierto(false);
            setMenuAbierto(false);
          }}
          className={`relative min-h-[50px] py-1 flex flex-col items-center justify-center gap-1 rounded-[10px] text-[11px] transition-colors cursor-pointer ${
            vista === 'TORRE' && !notifAbierto && !menuAbierto
              ? 'bg-[#0E1210] text-white font-bold shadow-2xs'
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
          <span className="leading-none text-[10.5px]">Tablero</span>
        </button>

        {/* 2. Mis Tareas en Piso */}
        <button
          type="button"
          onClick={() => {
            setVista('PISO');
            setNotifAbierto(false);
            setMenuAbierto(false);
          }}
          className={`relative min-h-[50px] py-1 flex flex-col items-center justify-center gap-1 rounded-[10px] text-[11px] transition-colors cursor-pointer ${
            vista === 'PISO' && !notifAbierto && !menuAbierto
              ? 'bg-[#0E1210] text-white font-bold shadow-2xs'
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
          <span className="leading-none text-[10.5px]">Mis Tareas</span>
        </button>

        {/* 3. Lugares y Guardado */}
        <button
          type="button"
          onClick={() => {
            setVista('PACKAGING');
            setNotifAbierto(false);
            setMenuAbierto(false);
          }}
          className={`relative min-h-[50px] py-1 flex flex-col items-center justify-center gap-1 rounded-[10px] text-[11px] transition-colors cursor-pointer ${
            vista === 'PACKAGING' && !notifAbierto && !menuAbierto
              ? 'bg-[#0E1210] text-white font-bold shadow-2xs'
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
          <span className="leading-none text-[10.5px]">Lugares</span>
          {palletizadoCount > 0 && (
            <span className="absolute top-1 right-1.5 min-w-[16px] h-4 px-1 rounded-[5px] bg-[#EFECE6] text-stone-700 border border-[#E4E2DD] text-[10px] font-bold tabular-nums flex items-center justify-center">
              {palletizadoCount}
            </span>
          )}
        </button>

        {/* 4. Avisos del Turno con Badge Sólido de Alto Contraste (sin transparencias) */}
        <button
          type="button"
          onClick={() => {
            setNotifAbierto(!notifAbierto);
            setMenuAbierto(false);
          }}
          className={`relative min-h-[50px] py-1 flex flex-col items-center justify-center gap-1 rounded-[10px] text-[11px] transition-colors cursor-pointer ${
            notifAbierto
              ? 'bg-[#0E1210] text-white font-bold shadow-2xs'
              : 'text-stone-600 hover:text-tinta hover:bg-[#EFECE6] font-medium'
          }`}
        >
          <SittoIcon
            name="alerta"
            className={`w-4 h-4 ${
              notifAbierto
                ? 'text-[#B4D927]'
                : hayCriticaNoLeida
                ? 'text-[#B42318]'
                : 'text-stone-500'
            }`}
          />
          <span className="leading-none text-[10.5px]">Avisos</span>
          {noLeidas.length > 0 && (
            <span
              className={`absolute top-1 right-1 min-w-[17px] h-4 px-1 rounded-full text-[10px] font-bold tabular-nums flex items-center justify-center ${
                hayCriticaNoLeida
                  ? 'bg-[#B42318] text-white shadow-2xs'
                  : 'bg-[#0E1210] text-white'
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
          className={`relative min-h-[50px] py-1 flex flex-col items-center justify-center gap-1 rounded-[10px] text-[11px] transition-colors cursor-pointer ${
            menuAbierto || (vista === 'DATOS' && !notifAbierto)
              ? 'bg-[#0E1210] text-white font-bold shadow-2xs'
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
                estaEnLinea ? 'bg-[#6E8B14]' : 'bg-[#B42318]'
              }`}
            />
          </div>
          <span className="leading-none truncate max-w-[56px] text-[10.5px]">
            {actorActual.nombre.split(' ')[0]}
          </span>
        </button>
      </nav>
    </>
  );
}
