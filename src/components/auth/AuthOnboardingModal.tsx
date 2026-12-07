'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Check } from 'lucide-react';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';
import {
  buscarCuentaRegistradaPorIdentificador,
  normalizarUsernameSitto,
  type IdPlantillaEquipo,
  type MiembroPorIdentificadorInput,
} from '@/lib/ops-logic';
import { ORDEN_ZONAS, ZONAS } from '@/data/sitto-catalog';
import type {
  DiaSemana,
  ModalidadUbicacion,
  RolOperativo,
} from '@/types/sitto-ops';
import { SittoIcon } from '@/components/brand/SittoIcon';
import { SittoLogo } from '@/components/brand/SittoLogo';
import { SittoIdCompanyRolesPanel } from '@/components/auth/SittoIdCompanyRolesPanel';

interface AuthOnboardingModalProps {
  abierto: boolean;
  modoPantallaCompleta?: boolean;
  onCerrar?: () => void;
  initialTab?: 'LOGIN' | 'REGISTRO' | 'CUENTA';
  initialInviteCode?: string;
  initialPlantillaId?: IdPlantillaEquipo;
  initialRol?: RolOperativo;
  initialPilotoRef?: string;
  targetProduct?: 'HOME' | 'ERP' | 'WORKSPACES';
}

type ModoOnboarding = 'INVITACION' | 'CREAR_ESPACIO' | 'CUENTA_SOLA';

const DIAS_LABORALES: DiaSemana[] = ['LUN', 'MAR', 'MIE', 'JUE', 'VIE'];

const ETIQUETA_ROL: Record<RolOperativo, string> = {
  LIDER_EQUIPO: 'Líder de Equipo',
  COLABORADOR: 'Colaborador',
  ADMIN_CORP: 'Administrador Corp.',
};

const INPUT_CLASS =
  'w-full px-3.5 py-2.5 rounded-[11px] bg-white border border-[#DEDBD4] text-[13px] text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-[#5A7500] focus:ring-2 focus:ring-[#5A7500]/15 transition-colors';

const SELECT_CLASS =
  'w-full appearance-none pl-3.5 pr-9 py-2.5 rounded-[11px] bg-white border border-[#DEDBD4] text-[13px] font-medium text-stone-900 focus:outline-none focus:border-[#5A7500] focus:ring-2 focus:ring-[#5A7500]/15 cursor-pointer transition-colors';

function SelectChevron() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      className="w-4 h-4 text-stone-500 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2"
    >
      <path
        d="M5.5 7.5L10 12L14.5 7.5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function EyeToggleIcon({ visible }: { visible: boolean }) {
  return visible ? (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      className="w-4 h-4"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 3l18 18" />
      <path d="M10.58 10.58a2 2 0 002.83 2.83" />
      <path d="M9.88 5.09A9.77 9.77 0 0112 4.88c5.05 0 9.27 3.11 10.5 7.12a10.48 10.48 0 01-2.61 4.19" />
      <path d="M6.61 6.61A10.52 10.52 0 001.5 12c1.23 4.01 5.45 7.12 10.5 7.12 1.79 0 3.48-.44 4.94-1.22" />
    </svg>
  ) : (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      className="w-4 h-4"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M1.5 12C2.73 7.99 6.95 4.88 12 4.88c5.05 0 9.27 3.11 10.5 7.12-1.23 4.01-5.45 7.12-10.5 7.12-5.05 0-9.27-3.11-10.5-7.12z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export function AuthOnboardingModal({
  abierto,
  modoPantallaCompleta = false,
  onCerrar,
  initialTab,
  initialInviteCode = '',
  initialPlantillaId,
  initialRol,
  initialPilotoRef,
  targetProduct = 'HOME',
}: AuthOnboardingModalProps) {
  const {
    sesionAuthActiva,
    cuentasRegistradas,
    invitacionesEquipo,
    equipos,
    empresas,
    miembros,
    politicaModalidad,
    iniciarSesionAuth,
    hidratarSesionDesdeServidor,
    registrarCuentaPersonal,
    registrarCuentaYEquipo,
    cerrarSesionAuth,
  } = useSittoOpsStore();

  const tabPorDefecto =
    initialTab ?? (sesionAuthActiva ? 'CUENTA' : 'LOGIN');
  const [tab, setTab] = useState<'LOGIN' | 'REGISTRO' | 'CUENTA'>(tabPorDefecto);

  // Estado Login
  const [loginIdentificador, setLoginIdentificador] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [mostrarLoginPass, setMostrarLoginPass] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginSubmitting, setLoginSubmitting] = useState(false);

  // Estado Registro Secuencial
  // Paso 1: Tu identidad personal (4 campos)
  // Paso 2: Tu espacio en Sitto (Invitación / Crear Empresa-Equipo / Solo cuenta)
  // Paso 3: Sumar integrantes iniciales (opcional, solo al crear espacio)
  const [pasoWizard, setPasoWizard] = useState<1 | 2 | 3>(1);
  const [regNombre, setRegNombre] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [usernameEditadoManual, setUsernameEditadoManual] = useState(false);
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [mostrarRegPass, setMostrarRegPass] = useState(false);

  const modoInicialPorProps: ModoOnboarding = initialInviteCode
    ? 'INVITACION'
    : initialRol === 'COLABORADOR'
      ? 'CUENTA_SOLA'
      : 'CREAR_ESPACIO';

  const [modoOnboarding, setModoOnboarding] =
    useState<ModoOnboarding>(modoInicialPorProps);
  const [regRolCreador, setRegRolCreador] = useState<'LIDER_EQUIPO' | 'ADMIN_CORP'>(
    initialRol === 'ADMIN_CORP' ? 'ADMIN_CORP' : 'LIDER_EQUIPO'
  );
  const [regCodigoInvitacion, setRegCodigoInvitacion] = useState(initialInviteCode);
  const [regEspecialidad, setRegEspecialidad] = useState('');
  const [regZonaPreferida, setRegZonaPreferida] =
    useState<ModalidadUbicacion>('OFICINA_PROPIA');

  // Configuración del nuevo espacio (Paso 2 - Crear espacio)
  const plantillaId: IdPlantillaEquipo = initialPlantillaId ?? 'STARTUP_TECH';
  const [organizacionNombre, setOrganizacionNombre] = useState('');
  const [nombreEquipo, setNombreEquipo] = useState('');
  const [mostrarAjustesAvanzados, setMostrarAjustesAvanzados] = useState(false);
  const [horarioPersonalizado, setHorarioPersonalizado] = useState('09:30 a 16:30');
  const [diasMinimosPresenciales, setDiasMinimosPresenciales] = useState(3);
  const [presupuestoSugerido, setPresupuestoSugerido] = useState(500_000);
  const [matrizCustom, setMatrizCustom] = useState<Record<DiaSemana, ModalidadUbicacion>>({
    LUN: 'HOME',
    MAR: 'COWORKING',
    MIE: 'COWORKING',
    JUE: 'CAFETERIA',
    VIE: 'HOME',
  });

  // Paso 3: Integrantes a vincular por @usuario / correo (opcional)
  const [miembrosDraft, setMiembrosDraft] = useState<
    (MiembroPorIdentificadorInput & {
      idUsuario: string;
      nombre: string;
      username: string;
      email: string;
      especialidad: string;
      rol: RolOperativo;
    })[]
  >([]);
  const [busquedaIdentificador, setBusquedaIdentificador] = useState('');
  const [mZona, setMZona] = useState<ModalidadUbicacion>('COWORKING');
  const [mHorario, setMHorario] = useState('09:30 a 16:30');
  const [regError, setRegError] = useState<string | null>(null);

  useEffect(() => {
    if (initialTab) {
      setTab(initialTab);
    }
  }, [initialTab]);

  useEffect(() => {
    if (initialInviteCode) {
      setTab('REGISTRO');
      setModoOnboarding('INVITACION');
      setRegCodigoInvitacion(initialInviteCode);
    }
  }, [initialInviteCode]);

  useEffect(() => {
    if (initialRol && !initialInviteCode) {
      if (initialRol === 'COLABORADOR') {
        setModoOnboarding('CUENTA_SOLA');
      } else {
        setModoOnboarding('CREAR_ESPACIO');
        setRegRolCreador(initialRol === 'ADMIN_CORP' ? 'ADMIN_CORP' : 'LIDER_EQUIPO');
      }
    }
  }, [initialRol, initialInviteCode]);

  useEffect(() => {
    if (!sesionAuthActiva && tab === 'CUENTA') {
      setTab(initialTab && initialTab !== 'CUENTA' ? initialTab : 'LOGIN');
    }
  }, [sesionAuthActiva, tab, initialTab]);

  const usernameNormalizadoPreview = useMemo(
    () => normalizarUsernameSitto(regUsername),
    [regUsername]
  );

  const usernameDuplicado = useMemo(() => {
    if (!usernameNormalizadoPreview || usernameNormalizadoPreview.length < 3) {
      return false;
    }
    return cuentasRegistradas.some(
      (c) => c.username.toLowerCase() === usernameNormalizadoPreview.toLowerCase()
    );
  }, [cuentasRegistradas, usernameNormalizadoPreview]);

  const emailDuplicado = useMemo(() => {
    const emailLimpio = regEmail.trim().toLowerCase();
    if (!emailLimpio.includes('@')) return false;
    return cuentasRegistradas.some((c) => c.email.toLowerCase() === emailLimpio);
  }, [cuentasRegistradas, regEmail]);

  const invitacionDetectada = useMemo(() => {
    const code = regCodigoInvitacion.trim().toUpperCase();
    if (!code) return null;
    const inv = invitacionesEquipo.find(
      (i) => i.codigo.toUpperCase() === code && i.estado === 'PENDIENTE'
    );
    if (!inv) return null;
    const eq = equipos.find((e) => e.id === inv.equipoId);
    const emp = eq ? empresas.find((em) => em.id === eq.empresaId) : undefined;
    return {
      invitacion: inv,
      equipoNombre: eq?.nombre || politicaModalidad.nombreEquipo || 'Equipo Sitto',
      empresaNombre:
        emp?.nombre || politicaModalidad.organizacionNombre || 'Organización Sitto',
    };
  }, [equipos, empresas, invitacionesEquipo, politicaModalidad, regCodigoInvitacion]);

  const cuentaCoincidentePaso3 = useMemo(() => {
    if (!busquedaIdentificador.trim()) return undefined;
    return buscarCuentaRegistradaPorIdentificador(
      busquedaIdentificador,
      cuentasRegistradas
    );
  }, [busquedaIdentificador, cuentasRegistradas]);

  if (!abierto) return null;

  const handleCambioNombre = (valor: string) => {
    setRegNombre(valor);
    if (!usernameEditadoManual) {
      const sugerido = normalizarUsernameSitto(valor.trim().replace(/\s+/g, '.'));
      setRegUsername(sugerido);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginSubmitting(true);
    try {
      const response = await fetch('/api/v1/iam/db-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: loginIdentificador,
          password: loginPassword,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        account?: Parameters<typeof hidratarSesionDesdeServidor>[0]['account'];
        companies?: Parameters<typeof hidratarSesionDesdeServidor>[0]['companies'];
        teammates?: Parameters<typeof hidratarSesionDesdeServidor>[0]['teammates'];
      };

      if (response.ok && data.ok && data.account) {
        hidratarSesionDesdeServidor({
          account: data.account,
          companies: data.companies ?? [],
          teammates: data.teammates ?? [],
        });
        onCerrar?.();
        return;
      }

      // Nunca omitir bloqueos de seguridad o rate limiting con fallback local
      if (response.status === 423 || response.status === 429) {
        setLoginError(data.error ?? 'Acceso bloqueado temporalmente por seguridad.');
        return;
      }

      const localRes = iniciarSesionAuth(loginIdentificador, loginPassword);
      if (localRes.ok) {
        onCerrar?.();
        return;
      }

      setLoginError(
        data.error ??
          localRes.error ??
          'Credenciales inválidas. Verificá tu usuario/correo y contraseña.'
      );
    } catch {
      const localRes = iniciarSesionAuth(loginIdentificador, loginPassword);
      if (localRes.ok) {
        onCerrar?.();
        return;
      }
      setLoginError(
        localRes.error ??
          'No se pudo validar las credenciales con el servidor. Verificá tu conexión.'
      );
    } finally {
      setLoginSubmitting(false);
    }
  };

  const handlePaso1Continuar = (e: React.FormEvent) => {
    e.preventDefault();
    setRegError(null);
    if (regNombre.trim().length < 2) {
      setRegError('Ingresá tu nombre y apellido completos.');
      return;
    }
    if (!usernameNormalizadoPreview || usernameNormalizadoPreview.length < 3) {
      setRegError(
        'Definí un @usuario único de al menos 3 caracteres alfanuméricos (ej. carlos.vega).'
      );
      return;
    }
    if (usernameDuplicado) {
      setRegError(
        `El usuario @${usernameNormalizadoPreview} ya existe. Elegí otro identificador.`
      );
      return;
    }
    if (!regEmail.includes('@') || regEmail.trim().length < 5) {
      setRegError('Ingresá un correo electrónico válido.');
      return;
    }
    if (emailDuplicado) {
      setRegError('Ya existe una cuenta registrada con ese correo electrónico.');
      return;
    }
    if (regPassword.length < 10) {
      setRegError('La contraseña debe tener mínimo 10 caracteres.');
      return;
    }
    if (regPassword.length > 128) {
      setRegError('La contraseña no puede superar los 128 caracteres.');
      return;
    }
    setPasoWizard(2);
  };

  const handleFinalizarCuentaPersonal = async (conInvitacion: boolean) => {
    setRegError(null);
    if (conInvitacion) {
      const codigoLimpio = regCodigoInvitacion.trim().toUpperCase();
      if (!codigoLimpio) {
        setRegError(
          'Ingresá tu código de invitación o elegí "Solo crear mi cuenta personal".'
        );
        return;
      }
    }

    // 1. Intentar persistencia real en PostgreSQL (Sitto ID) si no es una invitación local únicamente en navegador
    const usarSoloLocalInvite = Boolean(conInvitacion && invitacionDetectada);
    if (!usarSoloLocalInvite) {
      try {
        const resDb = await fetch('/api/v1/iam/db-register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: regNombre,
            handle: usernameNormalizadoPreview,
            email: regEmail,
            password: regPassword,
            especialidad: regEspecialidad.trim() || 'Colaborador operativo',
            rolOperativo: 'COLABORADOR',
            zonaPreferida: regZonaPreferida,
            horarioHabitual: '09:00 a 17:00',
            mode: conInvitacion ? 'INVITACION' : 'CUENTA_SOLA',
            inviteToken: conInvitacion ? regCodigoInvitacion.trim() : undefined,
          }),
        });
        const dataDb = (await resDb.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          account?: Parameters<typeof hidratarSesionDesdeServidor>[0]['account'];
          companies?: Parameters<typeof hidratarSesionDesdeServidor>[0]['companies'];
          teammates?: Parameters<typeof hidratarSesionDesdeServidor>[0]['teammates'];
        };

        if (resDb.ok && dataDb.ok && dataDb.account) {
          hidratarSesionDesdeServidor({
            account: dataDb.account,
            companies: dataDb.companies ?? [],
            teammates: dataDb.teammates ?? [],
          });
          onCerrar?.();
          return;
        }

        if (resDb.status >= 400 && resDb.status < 500 && dataDb.error) {
          setRegError(dataDb.error);
          return;
        }
      } catch {
        // Fallback local si el backend de BD no está disponible
      }
    }

    if (conInvitacion && !invitacionDetectada) {
      setRegError(
        'Ese código no corresponde a una invitación activa. Verificalo o elegí "Solo crear mi cuenta personal".'
      );
      return;
    }

    const res = registrarCuentaPersonal({
      nombreUsuario: regNombre,
      username: usernameNormalizadoPreview,
      email: regEmail,
      password: regPassword,
      especialidad: regEspecialidad.trim() || 'Colaborador operativo',
      rol: 'COLABORADOR',
      dedicacion: 'FULL_TIME',
      zonaPreferida: regZonaPreferida,
      horarioHabitual: '09:00 a 17:00',
      codigoInvitacion: conInvitacion ? regCodigoInvitacion.trim() : undefined,
    });
    if (!res.ok) {
      setRegError(res.error ?? 'No se pudo crear tu cuenta personal.');
      return;
    }
    onCerrar?.();
  };

  const validarEspacioPaso2 = () => {
    setRegError(null);
    if (organizacionNombre.trim().length < 2 || nombreEquipo.trim().length < 2) {
      setRegError('Ingresá el nombre de tu empresa/organización y del primer equipo.');
      return false;
    }
    return true;
  };

  const handlePaso2ASumarMiembros = () => {
    if (!validarEspacioPaso2()) return;
    setPasoWizard(3);
  };

  const handleSumarMiembroRegistrado = () => {
    setRegError(null);
    const limpio = busquedaIdentificador.trim();
    if (!limpio) {
      setRegError('Ingresá el @usuario único o correo del integrante registrado.');
      return;
    }
    const cuenta = buscarCuentaRegistradaPorIdentificador(
      limpio,
      cuentasRegistradas
    );
    if (!cuenta) {
      setRegError(
        'No encontramos ninguna cuenta registrada con ese @usuario o correo en este dispositivo. Podés crear el equipo ahora e invitarlo luego con un enlace.'
      );
      return;
    }
    if (
      cuenta.email.toLowerCase() === regEmail.trim().toLowerCase() ||
      cuenta.username.toLowerCase() === usernameNormalizadoPreview
    ) {
      setRegError('Tu propia cuenta ya se incorpora automáticamente como titular.');
      return;
    }
    if (miembrosDraft.some((m) => m.idUsuario === cuenta.idUsuario)) {
      setRegError(`@${cuenta.username} ya está en la lista.`);
      return;
    }

    setMiembrosDraft((prev) => [
      ...prev,
      {
        idUsuario: cuenta.idUsuario,
        nombre: cuenta.nombre,
        username: cuenta.username,
        email: cuenta.email,
        especialidad: cuenta.especialidad,
        rol: cuenta.rol,
        identificador: cuenta.username,
        zonaActual: mZona,
        horarioHabitual: mHorario || horarioPersonalizado,
      },
    ]);
    setBusquedaIdentificador('');
  };

  const handleFinalizarRegistroEquipo = async () => {
    if (!validarEspacioPaso2()) return;
    try {
      const resDb = await fetch('/api/v1/iam/db-register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: regNombre,
          handle: usernameNormalizadoPreview,
          email: regEmail,
          password: regPassword,
          especialidad:
            regEspecialidad.trim() ||
            (regRolCreador === 'ADMIN_CORP'
              ? 'Administrador Corporativo'
              : 'Líder de Equipo'),
          rolOperativo: regRolCreador,
          zonaPreferida: regZonaPreferida,
          horarioHabitual: horarioPersonalizado,
          mode: 'CREAR_ESPACIO',
          organizationName: organizacionNombre,
          teamName: nombreEquipo,
        }),
      });
      const dataDb = (await resDb.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        account?: Parameters<typeof hidratarSesionDesdeServidor>[0]['account'];
        companies?: Parameters<typeof hidratarSesionDesdeServidor>[0]['companies'];
        teammates?: Parameters<typeof hidratarSesionDesdeServidor>[0]['teammates'];
      };
      if (resDb.ok && dataDb.ok && dataDb.account) {
        hidratarSesionDesdeServidor({
          account: dataDb.account,
          companies: dataDb.companies ?? [],
          teammates: dataDb.teammates ?? [],
        });
        onCerrar?.();
        return;
      }
      if (resDb.status >= 400 && resDb.status < 500 && dataDb.error) {
        setRegError(dataDb.error);
        return;
      }
    } catch {
      // Fallback local si no hay PostgreSQL disponible
    }

    const res = registrarCuentaYEquipo({
      nombreUsuario: regNombre,
      username: usernameNormalizadoPreview,
      email: regEmail,
      password: regPassword,
      especialidad:
        regEspecialidad.trim() ||
        (regRolCreador === 'ADMIN_CORP'
          ? 'Administrador Corporativo'
          : 'Líder de Equipo'),
      dedicacion: 'FULL_TIME',
      zonaPreferida: regZonaPreferida,
      horarioHabitual: horarioPersonalizado,
      rolCreador: regRolCreador,
      organizacionNombre,
      nombreEquipo,
      plantillaId,
      horarioNucleoSincrono: horarioPersonalizado,
      diasMinimosPresenciales,
      matrizDiasSemana: matrizCustom,
      presupuestoAutorizadoGuaranies: presupuestoSugerido,
      identificadoresMiembros: miembrosDraft.map((m) => ({
        identificador: m.identificador,
        zonaActual: m.zonaActual,
        horarioHabitual: m.horarioHabitual,
      })),
    });

    if (!res.ok) {
      setRegError(res.error ?? 'No se pudo crear la cuenta y el equipo.');
      return;
    }
    onCerrar?.();
  };

  const totalPasosRegistro = modoOnboarding === 'CREAR_ESPACIO' ? 3 : 2;
  const subtituloCabecera =
    tab === 'LOGIN'
      ? 'Ingresá con tu cuenta personal de Sitto'
      : tab === 'CUENTA' && sesionAuthActiva
        ? `Sesión activa: ${ETIQUETA_ROL[sesionAuthActiva.rol]}`
        : pasoWizard === 1
          ? `Paso 1 de ${totalPasosRegistro}: Tu identidad Sitto ID`
          : pasoWizard === 2
            ? `Paso 2 de ${totalPasosRegistro}: ¿Cómo empezás en Sitto?`
            : 'Paso 3 de 3: Sumar integrantes (opcional)';

  const anchoModalClass = modoPantallaCompleta
    ? 'max-w-[1040px]'
    : tab === 'LOGIN' || (tab === 'REGISTRO' && pasoWizard === 1)
      ? 'max-w-lg'
      : 'max-w-2xl';

  const contenedorClase = modoPantallaCompleta
    ? 'flex-1 studio-canvas flex items-start sm:items-center justify-center px-4 pt-[calc(env(safe-area-inset-top,0px)+1rem)] pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)] sm:p-8'
    : 'fixed inset-0 z-50 bg-[#0E1210]/65 flex items-start sm:items-center justify-center px-4 pt-[calc(env(safe-area-inset-top,0px)+1rem)] pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] overflow-y-auto';

  const pasoVisualActual = tab === 'REGISTRO' ? pasoWizard : 1;

  return (
    <div className={contenedorClase}>
      <div
        className={`w-full ${anchoModalClass} bg-white rounded-[22px] border border-[#E4E2DD] shadow-sm overflow-hidden my-auto transition-all ${
          modoPantallaCompleta ? 'grid grid-cols-1 lg:grid-cols-[0.92fr_1.08fr]' : ''
        }`}
      >
        {modoPantallaCompleta && (
          <aside
            aria-label="Presentación de plataforma Sitto"
            className="hidden lg:flex flex-col justify-between p-8 xl:p-10 text-white border-r border-[#364720]"
            style={{
              background:
                'linear-gradient(155deg, #243016 0%, #1B2410 55%, #141C0B 100%)',
            }}
          >
            <div className="space-y-6">
              <Link href="/" aria-label="Sitto Inicio" className="inline-block">
                <SittoLogo variant="inverso" className="h-7 w-auto" />
              </Link>

              <div className="space-y-3 pt-4">
                <h2 className="text-[28px] xl:text-[32px] font-bold leading-[1.1] tracking-[-0.03em] text-white">
                  {targetProduct === 'ERP'
                    ? 'Accedé a Sitto ERP para tu MiPyME'
                    : targetProduct === 'WORKSPACES'
                      ? 'Accedé a tu Workspace ideal en Central'
                      : 'Empezá en minutos con tu equipo'}
                </h2>
                <p
                  className="text-[14px] leading-relaxed max-w-[38ch]"
                  style={{ color: '#CFE0D6' }}
                >
                  {targetProduct === 'ERP'
                    ? 'Operá finanzas, contabilidad, compras, ventas, inventario y localización PY_SIFEN en una plataforma ERP ágil y trazable.'
                    : targetProduct === 'WORKSPACES'
                      ? 'Check-in en Cafeterías sin Wallet, reservas en Coworkings, Oficinas Privadas y Otros administrados por Sitto.'
                      : 'Elegí Sitto ERP para gestionar tu empresa o Sitto Workspaces para acceder a espacios administrados por Sitto.'}
                </p>
              </div>
            </div>

            <div className="space-y-4 pt-8">
              <div className="grid grid-cols-3 gap-2.5">
                {[
                  { n: 1, title: 'Creá tu cuenta', sub: 'Acceso personal' },
                  { n: 2, title: 'Tu espacio', sub: 'ERP y Workspaces' },
                  { n: 3, title: 'Tu equipo', sub: 'Asientos y roles' },
                ].map((step) => {
                  const active = pasoVisualActual === step.n;
                  return (
                    <div
                      key={step.n}
                      className="p-3.5 rounded-[14px] border flex flex-col justify-between min-h-[104px] transition-colors"
                      style={
                        active
                          ? {
                              backgroundColor: '#FFFFFF',
                              borderColor: '#FFFFFF',
                              color: '#0E1210',
                            }
                          : {
                              backgroundColor: 'rgba(255, 255, 255, 0.08)',
                              borderColor: 'rgba(255, 255, 255, 0.14)',
                              color: '#EBF1DC',
                            }
                      }
                    >
                      <span
                        className="w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center tabular-nums"
                        style={
                          active
                            ? { backgroundColor: '#0E1210', color: '#FFFFFF' }
                            : {
                                backgroundColor: 'rgba(255, 255, 255, 0.14)',
                                color: '#FFFFFF',
                              }
                        }
                      >
                        {step.n}
                      </span>
                      <div className="pt-3">
                        <p className="text-[12.5px] font-bold leading-tight">
                          {step.title}
                        </p>
                        <p
                          className="text-[11px] mt-0.5 leading-tight"
                          style={{ color: active ? '#4B5563' : '#B8C9BF' }}
                        >
                          {step.sub}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div
                className="flex flex-wrap items-center gap-2 text-[11.5px]"
                style={{ color: '#B8C9BF' }}
              >
                <span>Sitto ERP · MiPyMEs Paraguay</span>
                <span>·</span>
                <span>Sitto Workspaces &amp; Wallet</span>
              </div>
            </div>
          </aside>
        )}

        <div className="flex flex-col min-w-0">
          {/* Cabecera limpia de marca y selector de acceso */}
          <div className="px-5 sm:px-6 py-4 sm:py-5 bg-[#FAF9F6] border-b border-[#E4E2DD] flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              {modoPantallaCompleta ? (
                <Link
                  href="/"
                  aria-label="Sitto Inicio"
                  className="inline-block lg:hidden"
                >
                  <SittoLogo variant="color" className="h-6 sm:h-7 w-auto" />
                </Link>
              ) : (
                <SittoLogo variant="color" className="h-6 sm:h-7 w-auto" />
              )}
              <p className="text-[12px] text-stone-500 truncate">{subtituloCabecera}</p>
              {initialPilotoRef && !sesionAuthActiva && (
                <p className="inline-block px-2.5 py-0.5 rounded-[6px] bg-[#ECF4CE] text-[11px] font-bold text-[#243016] tabular-nums">
                  Piloto activo: {initialPilotoRef}
                </p>
              )}
            </div>

          <div className="flex items-center gap-3">
            {modoPantallaCompleta && !sesionAuthActiva && (
              <Link
                href="/"
                className="text-[12px] font-semibold text-stone-500 hover:text-stone-900 transition-colors"
              >
                Inicio
              </Link>
            )}
            <div className="inline-flex rounded-[12px] bg-[#EFECE6] p-1">
              <button
                type="button"
                onClick={() => {
                  setTab('LOGIN');
                  setLoginError(null);
                }}
                className={`px-3 py-1.5 rounded-[9px] text-[12px] font-semibold cursor-pointer transition-colors ${
                  tab === 'LOGIN'
                    ? 'bg-white text-stone-900 shadow-sm'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Iniciar sesión
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('REGISTRO');
                  setRegError(null);
                }}
                className={`px-3 py-1.5 rounded-[9px] text-[12px] font-semibold cursor-pointer transition-colors ${
                  tab === 'REGISTRO'
                    ? 'bg-white text-stone-900 shadow-sm'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Crear cuenta
              </button>
              {sesionAuthActiva && (
                <button
                  type="button"
                  onClick={() => setTab('CUENTA')}
                  className={`px-3 py-1.5 rounded-[9px] text-[12px] font-semibold cursor-pointer transition-colors ${
                    tab === 'CUENTA'
                      ? 'bg-white text-stone-900 shadow-sm'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  Mi cuenta
                </button>
              )}
            </div>

            {onCerrar && !modoPantallaCompleta && sesionAuthActiva && (
              <button
                type="button"
                onClick={onCerrar}
                className="w-8 h-8 rounded-[10px] border border-[#E4E2DD] bg-white text-stone-500 hover:text-stone-900 flex items-center justify-center cursor-pointer"
                aria-label="Cerrar"
              >
                ✕
              </button>
            )}
          </div>
        </div>

        {/* Contenido Principal */}
        <div
          className={`p-5 sm:p-6 space-y-5 ${
            modoPantallaCompleta ? '' : 'max-h-[82vh] overflow-y-auto'
          }`}
        >
          {/* TAB 1: MI CUENTA ACTUAL */}
          {tab === 'CUENTA' && sesionAuthActiva && (
            <div className="space-y-5">
              <div className="p-4 rounded-[16px] bg-[#FAF9F6] border border-[#E4E2DD] flex flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#EEF5D3] text-[#4C6400] text-[11px] font-bold">
                    Sesión verificada · {ETIQUETA_ROL[sesionAuthActiva.rol]}
                  </span>
                  <h3 className="text-[18px] font-bold text-stone-900 mt-2">
                    {sesionAuthActiva.nombre}
                  </h3>
                  <p className="text-[13px] text-stone-600">
                    <span className="font-semibold text-stone-800">
                      @{sesionAuthActiva.username}
                    </span>{' '}
                    · {sesionAuthActiva.email}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    void fetch('/api/v1/iam/db-logout', { method: 'POST' }).catch(() => {});
                    cerrarSesionAuth();
                    setTab('LOGIN');
                  }}
                  className="px-4 py-2 rounded-[11px] border border-red-200 bg-red-50 text-red-700 text-[12px] font-semibold hover:bg-red-100 cursor-pointer"
                >
                  Cerrar sesión
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px]">
                <div className="p-3.5 rounded-[14px] border border-[#E4E2DD] bg-white">
                  <p className="text-stone-400 font-medium">Organización y Equipo</p>
                  <p className="font-bold text-stone-900 mt-1">
                    {politicaModalidad.organizacionNombre || 'Sin organización asignada'}
                  </p>
                  <p className="text-stone-600">
                    {politicaModalidad.nombreEquipo
                      ? `${politicaModalidad.nombreEquipo} · ${miembros.length} integrante(s)`
                      : 'Aún no estás vinculado a un equipo'}
                  </p>
                </div>
                <div className="p-3.5 rounded-[14px] border border-[#E4E2DD] bg-white">
                  <p className="text-stone-400 font-medium">Token de sesión</p>
                  <p className="font-mono text-[11px] text-stone-700 truncate mt-1">
                    {sesionAuthActiva.tokenId}
                  </p>
                  <p className="text-stone-500 mt-0.5">
                    Expira: {new Date(sesionAuthActiva.expiraEnTs).toLocaleDateString()}
                  </p>
                </div>
              </div>

              <SittoIdCompanyRolesPanel fallbackUsername={sesionAuthActiva.username} />
            </div>
          )}

          {/* TAB 2: INICIAR SESIÓN (Limpio y enfocado) */}
          {tab === 'LOGIN' && (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              {cuentasRegistradas.length === 0 && (
                <div className="px-3.5 py-2.5 rounded-[12px] bg-[#FAF9F6] border border-[#E4E2DD] flex items-center justify-between gap-3 text-[12px]">
                  <span className="text-stone-600">
                    Aún no hay cuentas registradas en este espacio.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('REGISTRO');
                      setPasoWizard(1);
                    }}
                    className="font-semibold text-[#5A7500] hover:underline shrink-0 cursor-pointer"
                  >
                    Crear la primera →
                  </button>
                </div>
              )}

              <div className="space-y-3.5">
                <div>
                  <label
                    htmlFor="sitto-login-identificador"
                    className="block text-[11px] font-semibold text-stone-600 mb-1.5"
                  >
                    Usuario único (@handle) o correo electrónico
                  </label>
                  <input
                    id="sitto-login-identificador"
                    type="text"
                    autoComplete="username"
                    value={loginIdentificador}
                    onChange={(e) => setLoginIdentificador(e.target.value)}
                    placeholder="@usuario o nombre@empresa.com"
                    required
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor="sitto-login-password"
                    className="block text-[11px] font-semibold text-stone-600 mb-1.5"
                  >
                    Contraseña
                  </label>
                  <div className="relative">
                    <input
                      id="sitto-login-password"
                      type={mostrarLoginPass ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Ingresá tu contraseña"
                      required
                      className={`${INPUT_CLASS} pr-10`}
                    />
                    <button
                      type="button"
                      onClick={() => setMostrarLoginPass((v) => !v)}
                      aria-label={
                        mostrarLoginPass
                          ? 'Ocultar contraseña'
                          : 'Mostrar contraseña'
                      }
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-700 cursor-pointer"
                    >
                      <EyeToggleIcon visible={mostrarLoginPass} />
                    </button>
                  </div>
                </div>
              </div>

              {loginError && (
                <div className="p-3 rounded-[12px] bg-red-50 border border-red-200 text-red-700 text-[12px] font-medium">
                  {loginError}
                </div>
              )}

              <button
                type="submit"
                disabled={loginSubmitting}
                className="w-full py-2.5 px-5 rounded-[12px] bg-[#668400] hover:bg-[#556E00] text-white text-[13px] font-semibold cursor-pointer transition-colors disabled:opacity-60"
              >
                {loginSubmitting ? 'Verificando en Sitto ID...' : 'Iniciar sesión'}
              </button>

              <div className="px-3 py-2 rounded-[10px] bg-[#FAF9F6] border border-[#E4E2DD] text-[11px] text-stone-500">
                <strong className="text-stone-700">Sitto ID único:</strong>{' '}
                {targetProduct === 'WORKSPACES'
                  ? 'Iniciá sesión con tu cuenta única para reservar y hacer check-in en tus espacios.'
                  : targetProduct === 'ERP'
                    ? 'Primero verificá tu Sitto ID; luego ingresarás con tu código o token de empresa.'
                    : 'Una sola cuenta global segura con aislamiento total entre soluciones.'}
              </div>

              <div className="pt-2 border-t border-[#EAE8E2] flex items-center justify-between gap-2 text-[12px]">
                <span className="text-stone-500">¿Primera vez en Sitto?</span>
                <button
                  type="button"
                  onClick={() => {
                    setTab('REGISTRO');
                    setPasoWizard(1);
                    setRegError(null);
                  }}
                  className="font-semibold text-[#5A7500] hover:underline cursor-pointer"
                >
                  Creá tu cuenta →
                </button>
              </div>
            </form>
          )}

          {/* TAB 3: REGISTRO SECUENCIAL */}
          {tab === 'REGISTRO' && (
            <div className="space-y-5">
              {/* Indicador secuencial limpio */}
              <div
                aria-label="Progreso de registro"
                className={`grid gap-2 ${
                  modoOnboarding === 'CREAR_ESPACIO' ? 'grid-cols-3' : 'grid-cols-2'
                }`}
              >
                {(modoOnboarding === 'CREAR_ESPACIO'
                  ? [
                      { n: 1 as const, label: '1. Tu cuenta' },
                      { n: 2 as const, label: '2. Tu espacio' },
                      { n: 3 as const, label: '3. Miembros' },
                    ]
                  : [
                      { n: 1 as const, label: '1. Tu cuenta' },
                      { n: 2 as const, label: '2. Tu espacio' },
                    ]
                ).map((s) => {
                  const activo = pasoWizard === s.n;
                  const completado = pasoWizard > s.n;
                  return (
                    <button
                      key={s.n}
                      type="button"
                      disabled={!completado}
                      onClick={() => {
                        if (completado) {
                          setRegError(null);
                          setPasoWizard(s.n);
                        }
                      }}
                      className={`py-2 px-3 rounded-[10px] text-[12px] font-semibold text-left border transition-colors inline-flex items-center gap-1.5 ${
                        activo
                          ? 'bg-[#243016] text-[#EBF1DC] border-[#364720]'
                          : completado
                            ? 'bg-[#ECF4CE] dark:bg-[#B4D927]/15 text-[#3B4F08] dark:text-[#CBE766] border-[#C5DE7A] dark:border-[#6E8B14]/45 cursor-pointer hover:brightness-95'
                            : 'studio-elevated text-[var(--studio-muted)]'
                      }`}
                    >
                      {completado && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                      <span>{s.label}</span>
                    </button>
                  );
                })}
              </div>

              {regError && (
                <div className="p-3 rounded-[12px] bg-red-50 border border-red-200 text-red-700 text-[12px] font-medium">
                  {regError}
                </div>
              )}

              {/* PASO 1: IDENTIDAD PERSONAL ÚNICA (SIN ROLES NI EMPRESA TODAVÍA) */}
              {pasoWizard === 1 && (
                <form onSubmit={handlePaso1Continuar} className="space-y-4">
                  <div className="space-y-3.5">
                    <div>
                      <label
                        htmlFor="sitto-reg-nombre"
                        className="block text-[11px] font-semibold text-stone-600 mb-1.5"
                      >
                        Nombre y apellido
                      </label>
                      <input
                        id="sitto-reg-nombre"
                        type="text"
                        autoComplete="name"
                        value={regNombre}
                        onChange={(e) => handleCambioNombre(e.target.value)}
                        placeholder="Ej. Carlos Vega"
                        className={INPUT_CLASS}
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label
                          htmlFor="sitto-reg-username"
                          className="text-[11px] font-semibold text-stone-600"
                        >
                          Usuario único (@handle)
                        </label>
                        {usernameNormalizadoPreview.length >= 3 && (
                          <span
                            className={`text-[10.5px] font-semibold ${
                              usernameDuplicado ? 'text-red-600' : 'text-[#5A7500]'
                            }`}
                          >
                            {usernameDuplicado
                              ? `@${usernameNormalizadoPreview} ya está en uso`
                              : `Disponible: @${usernameNormalizadoPreview}`}
                          </span>
                        )}
                      </div>
                      <div className="relative">
                        <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[13px] font-bold text-stone-400">
                          @
                        </span>
                        <input
                          id="sitto-reg-username"
                          type="text"
                          autoComplete="username"
                          value={regUsername}
                          onChange={(e) => {
                            setUsernameEditadoManual(true);
                            setRegUsername(e.target.value);
                          }}
                          placeholder="carlos.vega"
                          className={`${INPUT_CLASS} pl-8`}
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label
                          htmlFor="sitto-reg-email"
                          className="text-[11px] font-semibold text-stone-600"
                        >
                          Correo electrónico
                        </label>
                        {emailDuplicado && (
                          <span className="text-[10.5px] font-semibold text-red-600">
                            Correo ya registrado
                          </span>
                        )}
                      </div>
                      <input
                        id="sitto-reg-email"
                        type="email"
                        autoComplete="email"
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        placeholder="carlos@empresa.com"
                        className={INPUT_CLASS}
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="sitto-reg-password"
                        className="block text-[11px] font-semibold text-stone-600 mb-1.5"
                      >
                        Contraseña (mínimo 10 caracteres)
                      </label>
                      <div className="relative">
                        <input
                          id="sitto-reg-password"
                          type={mostrarRegPass ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={regPassword}
                          onChange={(e) => setRegPassword(e.target.value)}
                          placeholder="Creá una clave segura"
                          className={`${INPUT_CLASS} pr-10`}
                        />
                        <button
                          type="button"
                          onClick={() => setMostrarRegPass((v) => !v)}
                          aria-label={
                            mostrarRegPass
                              ? 'Ocultar contraseña'
                              : 'Mostrar contraseña'
                          }
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-700 cursor-pointer"
                        >
                          <EyeToggleIcon visible={mostrarRegPass} />
                        </button>
                      </div>
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="w-full py-2.5 px-5 rounded-[12px] bg-[#668400] hover:bg-[#556E00] text-white text-[13px] font-semibold cursor-pointer transition-colors"
                  >
                    Continuar →
                  </button>

                  <div className="pt-2 border-t border-[#EAE8E2] flex items-center justify-between gap-2 text-[12px]">
                    <span className="text-stone-500">¿Ya tenés una cuenta?</span>
                    <button
                      type="button"
                      onClick={() => {
                        setTab('LOGIN');
                        setRegError(null);
                      }}
                      className="font-semibold text-[#5A7500] hover:underline cursor-pointer"
                    >
                      Iniciar sesión →
                    </button>
                  </div>
                </form>
              )}

              {/* PASO 2: ¿CÓMO QUERÉS EMPEZAR EN SITTO? */}
              {pasoWizard === 2 && (
                <div className="space-y-4">
                  {/* Resumen compacto de identidad verificada en Paso 1 */}
                  <div className="px-3.5 py-2.5 rounded-[12px] bg-[#FAF9F6] border border-[#E4E2DD] flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[12px] font-bold text-stone-900 truncate">
                        {regNombre} ·{' '}
                        <span className="text-[#5A7500]">
                          @{usernameNormalizadoPreview}
                        </span>
                      </p>
                      <p className="text-[11px] text-stone-500 truncate">{regEmail}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setRegError(null);
                        setPasoWizard(1);
                      }}
                      className="text-[11.5px] font-semibold text-stone-600 hover:text-stone-900 underline shrink-0 cursor-pointer"
                    >
                      Editar datos
                    </button>
                  </div>

                  <div className="space-y-2.5">
                    {/* OPCIÓN A: UNIRME CON INVITACIÓN */}
                    <div
                      className={`rounded-[15px] border transition-colors ${
                        modoOnboarding === 'INVITACION'
                          ? 'border-[#668400] bg-[#FAFDF2]'
                          : 'border-[#E4E2DD] bg-white'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setModoOnboarding('INVITACION');
                          setRegError(null);
                        }}
                        className="w-full p-3.5 text-left flex items-start justify-between gap-3 cursor-pointer"
                      >
                        <div>
                          <p className="text-[13px] font-bold text-stone-900">
                            Tengo un código de invitación
                          </p>
                          <p className="text-[11.5px] text-stone-500 mt-0.5">
                            Unite directo a una empresa o equipo existente en Sitto.
                          </p>
                        </div>
                        <span
                          className={`mt-0.5 w-4 h-4 rounded-full border-2 shrink-0 ${
                            modoOnboarding === 'INVITACION'
                              ? 'border-[#668400] bg-[#668400] ring-2 ring-[#EEF5D3]'
                              : 'border-stone-300'
                          }`}
                        />
                      </button>

                      {modoOnboarding === 'INVITACION' && (
                        <div className="px-3.5 pb-3.5 pt-1 space-y-3 border-t border-[#EAE8E2]/80">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                            <div>
                              <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                                Código de invitación
                              </label>
                              <input
                                type="text"
                                value={regCodigoInvitacion}
                                onChange={(e) => setRegCodigoInvitacion(e.target.value)}
                                placeholder="Ej. SITTO-A1B2C3D4"
                                className={INPUT_CLASS}
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                                Cargo o especialidad (opcional)
                              </label>
                              <input
                                type="text"
                                value={regEspecialidad}
                                onChange={(e) => setRegEspecialidad(e.target.value)}
                                placeholder="Ej. Diseño UX, Backend"
                                className={INPUT_CLASS}
                              />
                            </div>
                          </div>

                          {invitacionDetectada ? (
                            <div className="px-3 py-2 rounded-[10px] bg-[#EEF5D3] border border-[#D8E99D] text-[12px] text-[#3E5200]">
                              Invitación activa para{' '}
                              <strong>{invitacionDetectada.empresaNombre}</strong> ·{' '}
                              <strong>{invitacionDetectada.equipoNombre}</strong>
                            </div>
                          ) : regCodigoInvitacion.trim().length > 0 ? (
                            <div className="px-3 py-2 rounded-[10px] bg-amber-50 border border-amber-200 text-[11.5px] text-amber-800">
                              Código no detectado entre las invitaciones activas de este navegador.
                            </div>
                          ) : null}

                          <div className="flex items-center justify-between gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => setPasoWizard(1)}
                              className="px-3.5 py-2 rounded-[10px] border border-[#E4E2DD] bg-white text-[12px] font-semibold text-stone-700 hover:bg-stone-50 cursor-pointer"
                            >
                              ← Atrás
                            </button>
                            <button
                              type="button"
                              onClick={() => handleFinalizarCuentaPersonal(true)}
                              className="px-4 py-2.5 rounded-[11px] bg-[#668400] hover:bg-[#556E00] text-white text-[12.5px] font-semibold cursor-pointer"
                            >
                              Crear cuenta y unirme →
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* OPCIÓN B: CREAR EMPRESA O EQUIPO */}
                    <div
                      className={`rounded-[15px] border transition-colors ${
                        modoOnboarding === 'CREAR_ESPACIO'
                          ? 'border-[#668400] bg-[#FAFDF2]'
                          : 'border-[#E4E2DD] bg-white'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setModoOnboarding('CREAR_ESPACIO');
                          setRegError(null);
                        }}
                        className="w-full p-3.5 text-left flex items-start justify-between gap-3 cursor-pointer"
                      >
                        <div>
                          <p className="text-[13px] font-bold text-stone-900">
                            Crear mi empresa o equipo
                          </p>
                          <p className="text-[11.5px] text-stone-500 mt-0.5">
                            Iniciá una organización nueva y configurá tu primer espacio de trabajo.
                          </p>
                        </div>
                        <span
                          className={`mt-0.5 w-4 h-4 rounded-full border-2 shrink-0 ${
                            modoOnboarding === 'CREAR_ESPACIO'
                              ? 'border-[#668400] bg-[#668400] ring-2 ring-[#EEF5D3]'
                              : 'border-stone-300'
                          }`}
                        />
                      </button>

                      {modoOnboarding === 'CREAR_ESPACIO' && (
                        <div className="px-3.5 pb-3.5 pt-2 space-y-3.5 border-t border-[#EAE8E2]/80">
                          <div>
                            <label className="block text-[11px] font-semibold text-stone-600 mb-1.5">
                              Tu rol en esta organización
                            </label>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {(
                                [
                                  {
                                    rol: 'LIDER_EQUIPO' as const,
                                    titulo: 'Líder de Equipo',
                                    desc: 'Crea sesiones, tareas, objetivos y coordina personas.',
                                  },
                                  {
                                    rol: 'ADMIN_CORP' as const,
                                    titulo: 'Administrador Corp.',
                                    desc: 'Gobernanza multi-equipo, presupuestos y BI ejecutivo.',
                                  },
                                ] as const
                              ).map((item) => {
                                const activo = regRolCreador === item.rol;
                                return (
                                  <button
                                    key={item.rol}
                                    type="button"
                                    onClick={() => setRegRolCreador(item.rol)}
                                    className={`p-2.5 rounded-[11px] border text-left cursor-pointer transition-colors ${
                                      activo
                                        ? 'border-[#668400] bg-white ring-1 ring-[#668400]'
                                        : 'border-[#E4E2DD] bg-white hover:bg-[#FAF9F6]'
                                    }`}
                                  >
                                    <p className="text-[12px] font-bold text-stone-900">
                                      {item.titulo}
                                    </p>
                                    <p className="text-[10.5px] text-stone-500 mt-0.5 leading-snug">
                                      {item.desc}
                                    </p>
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                                Empresa u organización
                              </label>
                              <input
                                type="text"
                                value={organizacionNombre}
                                onChange={(e) => setOrganizacionNombre(e.target.value)}
                                placeholder="Ej. Estudio Norte S.A."
                                className={INPUT_CLASS}
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                                Primer equipo
                              </label>
                              <input
                                type="text"
                                value={nombreEquipo}
                                onChange={(e) => setNombreEquipo(e.target.value)}
                                placeholder="Ej. Producto Core"
                                className={INPUT_CLASS}
                              />
                            </div>
                          </div>

                          {/* Ajustes avanzados colapsados para evitar sobrecarga */}
                          <div>
                            <button
                              type="button"
                              onClick={() => setMostrarAjustesAvanzados((v) => !v)}
                              className="text-[11.5px] font-semibold text-[#5A7500] hover:underline cursor-pointer"
                            >
                              {mostrarAjustesAvanzados
                                ? 'Ocultar configuración semanal y presupuesto'
                                : 'Personalizar días de trabajo, horario y presupuesto (opcional)'}
                            </button>

                            {mostrarAjustesAvanzados && (
                              <div className="mt-2.5 p-3.5 rounded-[13px] bg-white border border-[#E4E2DD] space-y-3">
                                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                                  {DIAS_LABORALES.map((d) => (
                                    <div key={d}>
                                      <label className="block text-[10px] font-bold text-stone-500 uppercase mb-1">
                                        {d}
                                      </label>
                                      <div className="relative">
                                        <select
                                          value={matrizCustom[d]}
                                          onChange={(e) =>
                                            setMatrizCustom((prev) => ({
                                              ...prev,
                                              [d]: e.target.value as ModalidadUbicacion,
                                            }))
                                          }
                                          className="w-full appearance-none pl-2.5 pr-7 py-1.5 rounded-[8px] bg-white border border-[#DEDBD4] text-[11px] font-semibold text-stone-800 cursor-pointer"
                                        >
                                          {ORDEN_ZONAS.map((z) => (
                                            <option key={z} value={z}>
                                              {ZONAS[z].corto}
                                            </option>
                                          ))}
                                        </select>
                                        <SelectChevron />
                                      </div>
                                    </div>
                                  ))}
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                  <div>
                                    <label className="block text-[10.5px] font-semibold text-stone-600 mb-1">
                                      Horario núcleo
                                    </label>
                                    <input
                                      type="text"
                                      value={horarioPersonalizado}
                                      onChange={(e) =>
                                        setHorarioPersonalizado(e.target.value)
                                      }
                                      className={INPUT_CLASS}
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10.5px] font-semibold text-stone-600 mb-1">
                                      Días presenciales / sem
                                    </label>
                                    <input
                                      type="number"
                                      min={0}
                                      max={5}
                                      value={diasMinimosPresenciales}
                                      onChange={(e) =>
                                        setDiasMinimosPresenciales(Number(e.target.value))
                                      }
                                      className={INPUT_CLASS}
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10.5px] font-semibold text-stone-600 mb-1">
                                      Presupuesto sesión (Gs.)
                                    </label>
                                    <input
                                      type="number"
                                      min={0}
                                      step={50000}
                                      value={presupuestoSugerido}
                                      onChange={(e) =>
                                        setPresupuestoSugerido(Number(e.target.value))
                                      }
                                      className={INPUT_CLASS}
                                    />
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => setPasoWizard(1)}
                              className="px-3.5 py-2 rounded-[10px] border border-[#E4E2DD] bg-white text-[12px] font-semibold text-stone-700 hover:bg-stone-50 cursor-pointer"
                            >
                              ← Atrás
                            </button>
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={handleFinalizarRegistroEquipo}
                                className="px-3.5 py-2 rounded-[10px] border border-[#D8E99D] bg-white text-[#4C6400] text-[12px] font-semibold hover:bg-[#FAFDF2] cursor-pointer"
                              >
                                Crear espacio ahora
                              </button>
                              <button
                                type="button"
                                onClick={handlePaso2ASumarMiembros}
                                className="px-4 py-2.5 rounded-[11px] bg-[#668400] hover:bg-[#556E00] text-white text-[12.5px] font-semibold cursor-pointer"
                              >
                                Sumar miembros (opcional) →
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* OPCIÓN C: SOLO CUENTA PERSONAL */}
                    <div
                      className={`rounded-[15px] border transition-colors ${
                        modoOnboarding === 'CUENTA_SOLA'
                          ? 'border-[#668400] bg-[#FAFDF2]'
                          : 'border-[#E4E2DD] bg-white'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setModoOnboarding('CUENTA_SOLA');
                          setRegError(null);
                        }}
                        className="w-full p-3.5 text-left flex items-start justify-between gap-3 cursor-pointer"
                      >
                        <div>
                          <p className="text-[13px] font-bold text-stone-900">
                            Solo crear mi cuenta personal
                          </p>
                          <p className="text-[11.5px] text-stone-500 mt-0.5">
                            Activá tu perfil @{usernameNormalizadoPreview || 'usuario'} para que tu líder te sume luego.
                          </p>
                        </div>
                        <span
                          className={`mt-0.5 w-4 h-4 rounded-full border-2 shrink-0 ${
                            modoOnboarding === 'CUENTA_SOLA'
                              ? 'border-[#668400] bg-[#668400] ring-2 ring-[#EEF5D3]'
                              : 'border-stone-300'
                          }`}
                        />
                      </button>

                      {modoOnboarding === 'CUENTA_SOLA' && (
                        <div className="px-3.5 pb-3.5 pt-2 space-y-3 border-t border-[#EAE8E2]/80">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                                Cargo o especialidad (opcional)
                              </label>
                              <input
                                type="text"
                                value={regEspecialidad}
                                onChange={(e) => setRegEspecialidad(e.target.value)}
                                placeholder="Ej. Producto, QA, Ventas"
                                className={INPUT_CLASS}
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                                Modalidad habitual
                              </label>
                              <div className="relative">
                                <select
                                  value={regZonaPreferida}
                                  onChange={(e) =>
                                    setRegZonaPreferida(
                                      e.target.value as ModalidadUbicacion
                                    )
                                  }
                                  className={SELECT_CLASS}
                                >
                                  {ORDEN_ZONAS.map((z) => (
                                    <option key={z} value={z}>
                                      {ZONAS[z].nombre}
                                    </option>
                                  ))}
                                </select>
                                <SelectChevron />
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => setPasoWizard(1)}
                              className="px-3.5 py-2 rounded-[10px] border border-[#E4E2DD] bg-white text-[12px] font-semibold text-stone-700 hover:bg-stone-50 cursor-pointer"
                            >
                              ← Atrás
                            </button>
                            <button
                              type="button"
                              onClick={() => handleFinalizarCuentaPersonal(false)}
                              className="px-4 py-2.5 rounded-[11px] bg-[#668400] hover:bg-[#556E00] text-white text-[12.5px] font-semibold cursor-pointer"
                            >
                              Crear mi cuenta personal →
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* PASO 3: SUMAR INTEGRANTES (SOLO AL CREAR ESPACIO, OPCIONAL) */}
              {pasoWizard === 3 && modoOnboarding === 'CREAR_ESPACIO' && (
                <div className="space-y-4">
                  <div className="px-4 py-3 rounded-[13px] bg-[#FAF9F6] border border-[#E4E2DD] flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[12.5px] font-bold text-stone-900">
                        {organizacionNombre} · {nombreEquipo}
                      </p>
                      <p className="text-[11px] text-stone-500">
                        {ETIQUETA_ROL[regRolCreador]}
                      </p>
                    </div>
                    <span className="text-[10.5px] font-semibold px-2.5 py-1 rounded-full bg-[#EEF5D3] text-[#4C6400]">
                      Paso opcional
                    </span>
                  </div>

                  {/* Buscador compacto por @usuario / correo */}
                  <div className="p-3.5 rounded-[15px] border border-[#E4E2DD] bg-white space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                      <div className="sm:col-span-6">
                        <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                          Buscar cuenta registrada (@usuario o correo)
                        </label>
                        <input
                          type="text"
                          value={busquedaIdentificador}
                          onChange={(e) => setBusquedaIdentificador(e.target.value)}
                          placeholder="@ana.lopez o ana@correo.com"
                          className={INPUT_CLASS}
                        />
                      </div>

                      <div className="sm:col-span-4">
                        <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                          Modalidad inicial
                        </label>
                        <div className="relative">
                          <select
                            value={mZona}
                            onChange={(e) =>
                              setMZona(e.target.value as ModalidadUbicacion)
                            }
                            className={SELECT_CLASS}
                          >
                            {ORDEN_ZONAS.map((z) => (
                              <option key={z} value={z}>
                                {ZONAS[z].nombre}
                              </option>
                            ))}
                          </select>
                          <SelectChevron />
                        </div>
                      </div>

                      <div className="sm:col-span-2">
                        <button
                          type="button"
                          onClick={handleSumarMiembroRegistrado}
                          className="w-full py-2.5 px-3 rounded-[11px] bg-stone-900 hover:bg-stone-800 text-white text-[12px] font-semibold cursor-pointer transition-colors"
                        >
                          + Añadir
                        </button>
                      </div>
                    </div>

                    {busquedaIdentificador.trim().length >= 3 && (
                      <div
                        className={`px-3 py-2 rounded-[10px] text-[12px] ${
                          cuentaCoincidentePaso3
                            ? 'bg-[#EEF5D3] text-[#3E5200] border border-[#D8E99D]'
                            : 'bg-[#FAF9F6] text-stone-500 border border-[#E4E2DD]'
                        }`}
                      >
                        {cuentaCoincidentePaso3 ? (
                          <span>
                            Cuenta encontrada:{' '}
                            <strong>{cuentaCoincidentePaso3.nombre}</strong> (@
                            {cuentaCoincidentePaso3.username} ·{' '}
                            {cuentaCoincidentePaso3.especialidad})
                          </span>
                        ) : (
                          <span>
                            Sin coincidencia local. Podés crear el equipo ahora y generar un enlace de invitación desde el panel.
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Lista compacta del equipo */}
                  <div className="space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-stone-400">
                      Integrantes iniciales ({miembrosDraft.length + 1})
                    </p>
                    <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                      <div className="flex items-center justify-between gap-3 p-2.5 rounded-[11px] bg-[#EEF5D3] border border-[#D8E99D]">
                        <div className="min-w-0">
                          <p className="text-[12.5px] font-bold text-stone-900 truncate">
                            {regNombre} · @{usernameNormalizadoPreview}
                          </p>
                          <p className="text-[11px] text-stone-600">
                            {ETIQUETA_ROL[regRolCreador]}
                          </p>
                        </div>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white border border-[#D8E99D] text-[#4C6400] shrink-0">
                          Titular
                        </span>
                      </div>

                      {miembrosDraft.map((m, idx) => (
                        <div
                          key={m.idUsuario}
                          className="flex items-center justify-between gap-3 p-2.5 rounded-[11px] bg-[#FAF9F6] border border-[#E4E2DD]"
                        >
                          <div className="min-w-0">
                            <p className="text-[12.5px] font-bold text-stone-900 truncate">
                              {m.nombre}{' '}
                              <span className="text-stone-500 font-normal">
                                (@{m.username})
                              </span>
                            </p>
                            <p className="text-[11px] text-stone-500 truncate">
                              {ZONAS[m.zonaActual ?? 'COWORKING'].corto} ·{' '}
                              {m.horarioHabitual}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setMiembrosDraft((prev) =>
                                prev.filter((_, i) => i !== idx)
                              )
                            }
                            className="text-[11px] font-semibold text-red-600 hover:underline cursor-pointer shrink-0"
                          >
                            Quitar
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="px-3 py-2.5 rounded-[11px] bg-stone-50 border border-[#E4E2DD] flex items-center gap-2 text-[11px] text-stone-600">
                    <SittoIcon name="link" className="w-3.5 h-3.5 text-stone-500 shrink-0" />
                    <span>
                      Al ingresar tendrás disponible un enlace de invitación para sumar más personas en cualquier momento.
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => setPasoWizard(2)}
                      className="px-4 py-2 rounded-[11px] border border-[#E4E2DD] text-[12px] font-semibold text-stone-700 hover:bg-stone-50 cursor-pointer"
                    >
                      ← Atrás
                    </button>

                    <button
                      type="button"
                      onClick={handleFinalizarRegistroEquipo}
                      className="px-5 py-2.5 rounded-[12px] bg-[#668400] hover:bg-[#556E00] text-white text-[13px] font-semibold cursor-pointer shadow-sm"
                    >
                      {miembrosDraft.length === 0
                        ? 'Omitir y crear equipo →'
                        : `Crear equipo (${miembrosDraft.length + 1}) →`}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
          </div>
        </div>
      </div>
    </div>
  );
}
