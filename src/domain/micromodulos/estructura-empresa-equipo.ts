// ============================================================================
// MICROMÓDULO RELACIONAL OFICIAL SITTO: EMPRESA — EQUIPO — LÍDER — MIEMBRO
// Cardinalidades:
//   - EMPRESA — EQUIPO (1 : N)
//   - EMPRESA — LÍDER (N : M)
//   - EMPRESA — MIEMBRO (N : M)
//   - EQUIPO — LÍDER (N : M)
//   - EQUIPO — MIEMBRO (N : M)
//   - LÍDER — MIEMBRO (N : M) [Relación derivada vía EQUIPO]
// ============================================================================

import type {
  EmpresaLiderRelacion,
  EmpresaMiembroRelacion,
  EmpresaSitto,
  EquipoLiderRelacion,
  EquipoMiembroRelacion,
  EquipoSitto,
  MiembroEquipo,
  ObjetivoSitto,
  PerfilMiembroPublico,
  PoliticaModalidadEquipo,
  RelacionLiderMiembroDerivada,
  ResultadoValidacionCardinalidades,
  RolOperativo,
  SesionTrabajo,
  TareaOperativa,
} from '@/types/sitto-ops';
import type { CuentaUsuarioSitto } from './auth-equipo-onboarding';
import { calcularProgresoObjetivo } from './objetivos-chats-gestion';

export interface EstadoRelacionalOrganizacion {
  empresas: EmpresaSitto[];
  equipos: EquipoSitto[];
  empresaLideres: EmpresaLiderRelacion[];
  empresaMiembros: EmpresaMiembroRelacion[];
  equipoLideres: EquipoLiderRelacion[];
  equipoMiembros: EquipoMiembroRelacion[];
}

export interface TablaRelacionalEntidadOficial {
  nombre: string;
  cardinalidad: string;
  descripcion: string;
  totalFilas: number;
  esDerivada?: boolean;
  muestraJson: Record<string, unknown>[];
}

function upsertEmpresaLider(
  lista: EmpresaLiderRelacion[],
  empresaId: string,
  liderId: string,
  nowTs: number
): EmpresaLiderRelacion[] {
  if (lista.some((r) => r.empresaId === empresaId && r.liderId === liderId)) {
    return lista;
  }
  return [...lista, { empresaId, liderId, desdeTs: nowTs }];
}

function upsertEmpresaMiembro(
  lista: EmpresaMiembroRelacion[],
  empresaId: string,
  miembroId: string,
  nowTs: number
): EmpresaMiembroRelacion[] {
  if (lista.some((r) => r.empresaId === empresaId && r.miembroId === miembroId)) {
    return lista;
  }
  return [...lista, { empresaId, miembroId, desdeTs: nowTs }];
}

function upsertEquipoLider(
  lista: EquipoLiderRelacion[],
  equipoId: string,
  liderId: string,
  nowTs: number
): EquipoLiderRelacion[] {
  if (lista.some((r) => r.equipoId === equipoId && r.liderId === liderId)) {
    return lista;
  }
  return [...lista, { equipoId, liderId, desdeTs: nowTs }];
}

function upsertEquipoMiembro(
  lista: EquipoMiembroRelacion[],
  rel: EquipoMiembroRelacion
): EquipoMiembroRelacion[] {
  const existente = lista.find(
    (r) => r.equipoId === rel.equipoId && r.miembroId === rel.miembroId
  );
  if (existente) {
    return lista.map((r) =>
      r.equipoId === rel.equipoId && r.miembroId === rel.miembroId
        ? {
            ...r,
            zonaPreferida: rel.zonaPreferida ?? r.zonaPreferida,
            horarioHabitual: rel.horarioHabitual ?? r.horarioHabitual,
          }
        : r
    );
  }
  return [...lista, rel];
}

/**
 * Deriva la relación LÍDER — MIEMBRO (N:M) estrictamente a través de EQUIPO
 * (EQUIPO_LIDER ⋈ EQUIPO_MIEMBRO sobre equipoId), evitando inconsistencias.
 */
export function derivarRelacionLiderMiembro(params: {
  equipos: EquipoSitto[];
  equipoLideres: EquipoLiderRelacion[];
  equipoMiembros: EquipoMiembroRelacion[];
}): RelacionLiderMiembroDerivada[] {
  const equipoEmpresaMap = new Map(params.equipos.map((e) => [e.id, e.empresaId]));
  const mapaPairs = new Map<
    string,
    { liderId: string; miembroId: string; equipoIds: Set<string>; empresaIds: Set<string> }
  >();

  for (const el of params.equipoLideres) {
    const empresaId = equipoEmpresaMap.get(el.equipoId);
    for (const em of params.equipoMiembros) {
      if (em.equipoId !== el.equipoId || em.miembroId === el.liderId) continue;
      const key = `${el.liderId}::${em.miembroId}`;
      const actual = mapaPairs.get(key) ?? {
        liderId: el.liderId,
        miembroId: em.miembroId,
        equipoIds: new Set<string>(),
        empresaIds: new Set<string>(),
      };
      actual.equipoIds.add(el.equipoId);
      if (empresaId) actual.empresaIds.add(empresaId);
      mapaPairs.set(key, actual);
    }
  }

  return Array.from(mapaPairs.values()).map((entry) => ({
    liderId: entry.liderId,
    miembroId: entry.miembroId,
    equipoIds: Array.from(entry.equipoIds),
    empresaIds: Array.from(entry.empresaIds),
  }));
}

/**
 * Crea una Empresa + su Equipo inicial (1:N), registrando vínculos N:M de
 * Líderes y Miembros de forma atómica e inconsistencia-cero.
 */
export function registrarEmpresaYEquipoEnEstructura(params: {
  estadoActual: EstadoRelacionalOrganizacion;
  empresaId: string;
  empresaNombre: string;
  tipoEmpresa: 'EMPRESA' | 'PYME' | 'FREELANCE_SQUAD';
  equipoId: string;
  equipoNombre: string;
  creadorId: string;
  liderIds?: string[];
  miembrosVinculados?: {
    usuarioId: string;
    rol?: 'LIDER_EQUIPO' | 'ADMIN_CORP' | 'COLABORADOR';
    zonaPreferida?: MiembroEquipo['zonaActual'];
    horarioHabitual?: string;
  }[];
  nowTs?: number;
}): EstadoRelacionalOrganizacion {
  const nowTs = params.nowTs ?? Date.now();
  const base = params.estadoActual;

  const empresas = base.empresas.some((e) => e.id === params.empresaId)
    ? base.empresas
    : [
        ...base.empresas,
        {
          id: params.empresaId,
          nombre: params.empresaNombre.trim(),
          tipoEmpresa: params.tipoEmpresa,
          creadaPorId: params.creadorId,
          creadaEnTs: nowTs,
        },
      ];

  const equipos = base.equipos.some((eq) => eq.id === params.equipoId)
    ? base.equipos
    : [
        ...base.equipos,
        {
          id: params.equipoId,
          empresaId: params.empresaId,
          nombre: params.equipoNombre.trim(),
          tipoEquipo: params.tipoEmpresa,
          creadoPorId: params.creadorId,
          creadoEnTs: nowTs,
        },
      ];

  let empresaLideres = base.empresaLideres;
  let empresaMiembros = base.empresaMiembros;
  let equipoLideres = base.equipoLideres;
  let equipoMiembros = base.equipoMiembros;

  const lideresUnicos = Array.from(
    new Set([params.creadorId, ...(params.liderIds || [])].filter(Boolean))
  );
  for (const lid of lideresUnicos) {
    empresaLideres = upsertEmpresaLider(empresaLideres, params.empresaId, lid, nowTs);
    equipoLideres = upsertEquipoLider(equipoLideres, params.equipoId, lid, nowTs);
  }

  for (const m of params.miembrosVinculados || []) {
    if (!m.usuarioId) continue;
    if (m.rol === 'LIDER_EQUIPO' || m.rol === 'ADMIN_CORP') {
      empresaLideres = upsertEmpresaLider(
        empresaLideres,
        params.empresaId,
        m.usuarioId,
        nowTs
      );
      equipoLideres = upsertEquipoLider(
        equipoLideres,
        params.equipoId,
        m.usuarioId,
        nowTs
      );
    }
    if (m.rol !== 'LIDER_EQUIPO' || m.usuarioId !== params.creadorId) {
      empresaMiembros = upsertEmpresaMiembro(
        empresaMiembros,
        params.empresaId,
        m.usuarioId,
        nowTs
      );
      equipoMiembros = upsertEquipoMiembro(equipoMiembros, {
        equipoId: params.equipoId,
        miembroId: m.usuarioId,
        zonaPreferida: m.zonaPreferida,
        horarioHabitual: m.horarioHabitual,
        desdeTs: nowTs,
      });
    }
  }

  return {
    empresas,
    equipos,
    empresaLideres,
    empresaMiembros,
    equipoLideres,
    equipoMiembros,
  };
}

/**
 * Crea un Equipo adicional dentro de una Empresa existente respetando 1..1 en
 * Equipo->Empresa y 1..* en Empresa->Equipo.
 */
export function crearEquipoEnEmpresa(params: {
  estadoActual: EstadoRelacionalOrganizacion;
  empresaId: string;
  equipoId: string;
  nombreEquipo: string;
  tipoEquipo?: 'EMPRESA' | 'PYME' | 'FREELANCE_SQUAD';
  creadorId: string;
  liderIds?: string[];
  miembroIds?: string[];
  nowTs?: number;
}): { ok: boolean; error?: string; estado?: EstadoRelacionalOrganizacion } {
  const nowTs = params.nowTs ?? Date.now();
  const empresa = params.estadoActual.empresas.find((e) => e.id === params.empresaId);
  if (!empresa) {
    return {
      ok: false,
      error: 'Un equipo debe pertenecer a una empresa válida.',
    };
  }
  const nombre = params.nombreEquipo.trim();
  if (nombre.length < 2) {
    return { ok: false, error: 'Ingresá un nombre válido para el equipo.' };
  }
  if (params.estadoActual.equipos.some((eq) => eq.id === params.equipoId)) {
    return { ok: false, error: 'Ya existe un equipo con ese identificador.' };
  }

  const siguiente = registrarEmpresaYEquipoEnEstructura({
    estadoActual: params.estadoActual,
    empresaId: empresa.id,
    empresaNombre: empresa.nombre,
    tipoEmpresa: params.tipoEquipo ?? empresa.tipoEmpresa,
    equipoId: params.equipoId,
    equipoNombre: nombre,
    creadorId: params.creadorId,
    liderIds: params.liderIds,
    miembrosVinculados: (params.miembroIds || []).map((id) => ({
      usuarioId: id,
      rol: 'COLABORADOR',
    })),
    nowTs,
  });

  return { ok: true, estado: siguiente };
}

/**
 * Vincula un Líder o Miembro a un Equipo (EQUIPO–LÍDER o EQUIPO–MIEMBRO N:M) y
 * sincroniza automáticamente su pertenencia N:M a la Empresa dueña del Equipo.
 */
export function vincularUsuarioAEquipoRelacional(params: {
  estadoActual: EstadoRelacionalOrganizacion;
  equipoId: string;
  usuarioId: string;
  rolVinculo: 'LIDER' | 'MIEMBRO';
  zonaPreferida?: MiembroEquipo['zonaActual'];
  horarioHabitual?: string;
  nowTs?: number;
}): { ok: boolean; error?: string; estado?: EstadoRelacionalOrganizacion } {
  const nowTs = params.nowTs ?? Date.now();
  const equipo = params.estadoActual.equipos.find((eq) => eq.id === params.equipoId);
  if (!equipo) {
    return { ok: false, error: 'Equipo no encontrado en la organización.' };
  }
  const empresa = params.estadoActual.empresas.find((e) => e.id === equipo.empresaId);
  if (!empresa) {
    return {
      ok: false,
      error: 'Este equipo no tiene una empresa asociada válida.',
    };
  }

  let { empresaLideres, empresaMiembros, equipoLideres, equipoMiembros } =
    params.estadoActual;

  if (params.rolVinculo === 'LIDER') {
    equipoLideres = upsertEquipoLider(
      equipoLideres,
      equipo.id,
      params.usuarioId,
      nowTs
    );
    empresaLideres = upsertEmpresaLider(
      empresaLideres,
      empresa.id,
      params.usuarioId,
      nowTs
    );
  } else {
    equipoMiembros = upsertEquipoMiembro(equipoMiembros, {
      equipoId: equipo.id,
      miembroId: params.usuarioId,
      zonaPreferida: params.zonaPreferida,
      horarioHabitual: params.horarioHabitual,
      desdeTs: nowTs,
    });
    empresaMiembros = upsertEmpresaMiembro(
      empresaMiembros,
      empresa.id,
      params.usuarioId,
      nowTs
    );
  }

  return {
    ok: true,
    estado: {
      ...params.estadoActual,
      empresaLideres,
      empresaMiembros,
      equipoLideres,
      equipoMiembros,
    },
  };
}

/**
 * Valida las 6 cardinalidades oficiales Sitto sobre el estado relacional actual.
 */
export function validarCardinalidadesOrganizacion(
  estado: EstadoRelacionalOrganizacion
): ResultadoValidacionCardinalidades {
  const errores: string[] = [];
  const advertencias: string[] = [];

  const empresasIds = new Set(estado.empresas.map((e) => e.id));
  const equiposIds = new Set(estado.equipos.map((eq) => eq.id));

  // 1. EMPRESA — EQUIPO (1 : N)
  let empresaEquipoValida = true;
  for (const eq of estado.equipos) {
    if (!eq.empresaId || !empresasIds.has(eq.empresaId)) {
      empresaEquipoValida = false;
      errores.push(
        `El equipo "${eq.nombre}" (${eq.id}) no apunta a una Empresa válida (1..1).`
      );
    }
  }
  for (const emp of estado.empresas) {
    const tieneEquipos = estado.equipos.some((eq) => eq.empresaId === emp.id);
    if (!tieneEquipos) {
      empresaEquipoValida = false;
      errores.push(
        `La empresa "${emp.nombre}" debe tener al menos un Equipo (1..*).`
      );
    }
  }

  // 2. EMPRESA — LÍDER (N : M) & 4. EQUIPO — LÍDER (N : M)
  let empresaLiderValida = true;
  let equipoLiderValida = true;
  for (const emp of estado.empresas) {
    const countLider = estado.empresaLideres.filter(
      (r) => r.empresaId === emp.id
    ).length;
    if (countLider < 1) {
      empresaLiderValida = false;
      errores.push(
        `La empresa "${emp.nombre}" requiere al menos 1 Líder asignado (1..*).`
      );
    }
  }
  for (const eq of estado.equipos) {
    const lideresEq = estado.equipoLideres.filter((r) => r.equipoId === eq.id);
    if (lideresEq.length < 1) {
      equipoLiderValida = false;
      errores.push(
        `El equipo "${eq.nombre}" requiere al menos 1 Líder asignado (1..*).`
      );
    }
    for (const rel of lideresEq) {
      const tambienEnEmpresa = estado.empresaLideres.some(
        (el) => el.empresaId === eq.empresaId && el.liderId === rel.liderId
      );
      if (!tambienEnEmpresa) {
        empresaLiderValida = false;
        errores.push(
          `El líder ${rel.liderId} dirige "${eq.nombre}" pero no está vinculado a su Empresa padre.`
        );
      }
    }
  }

  // 3. EMPRESA — MIEMBRO (N : M) & 5. EQUIPO — MIEMBRO (N : M)
  let empresaMiembroValida = true;
  let equipoMiembroValida = true;
  for (const emp of estado.empresas) {
    const countMiembros = estado.empresaMiembros.filter(
      (r) => r.empresaId === emp.id
    ).length;
    if (countMiembros < 1 && estado.empresas.length > 0) {
      empresaMiembroValida = false;
      advertencias.push(
        `La empresa "${emp.nombre}" aún no tiene colaboradores vinculados como Miembro (1..*).`
      );
    }
  }
  for (const eq of estado.equipos) {
    const miembrosEq = estado.equipoMiembros.filter((r) => r.equipoId === eq.id);
    if (miembrosEq.length < 1) {
      equipoMiembroValida = false;
      advertencias.push(
        `El equipo "${eq.nombre}" aún no tiene Miembros participantes vinculados (1..*).`
      );
    }
    for (const rel of miembrosEq) {
      const tambienEnEmpresa = estado.empresaMiembros.some(
        (em) => em.empresaId === eq.empresaId && em.miembroId === rel.miembroId
      );
      if (!tambienEnEmpresa) {
        empresaMiembroValida = false;
        errores.push(
          `El miembro ${rel.miembroId} participa en "${eq.nombre}" sin vínculo a la Empresa padre.`
        );
      }
    }
  }

  // Referencias huérfanas en enlaces
  for (const rel of estado.equipoLideres) {
    if (!equiposIds.has(rel.equipoId)) {
      equipoLiderValida = false;
      errores.push(`Vínculo EQUIPO_LIDER huérfano para equipo ${rel.equipoId}.`);
    }
  }
  for (const rel of estado.equipoMiembros) {
    if (!equiposIds.has(rel.equipoId)) {
      equipoMiembroValida = false;
      errores.push(`Vínculo EQUIPO_MIEMBRO huérfano para equipo ${rel.equipoId}.`);
    }
  }

  // 6. LÍDER — MIEMBRO (N : M) derivada vía EQUIPO
  const derivadas = derivarRelacionLiderMiembro({
    equipos: estado.equipos,
    equipoLideres: estado.equipoLideres,
    equipoMiembros: estado.equipoMiembros,
  });
  const liderMiembroDerivadaOk = derivadas.every((d) =>
    d.equipoIds.every((eqId) => equiposIds.has(eqId))
  );

  return {
    valida:
      errores.length === 0 &&
      empresaEquipoValida &&
      empresaLiderValida &&
      equipoLiderValida &&
      liderMiembroDerivadaOk,
    errores,
    advertencias,
    resumenCardinalidades: {
      empresaEquipo_1aN: empresaEquipoValida,
      empresaLider_NaM: empresaLiderValida,
      empresaMiembro_NaM: empresaMiembroValida,
      equipoLider_NaM: equipoLiderValida,
      equipoMiembro_NaM: equipoMiembroValida,
      liderMiembro_DerivadaViaEquipo: liderMiembroDerivadaOk,
    },
  };
}

/**
 * Obtiene Empresas y Equipos accesibles para un usuario según relaciones N:M
 * (ya sea como Líder o como Miembro).
 */
export function obtenerEmpresasYEquiposDeUsuario(
  usuarioId: string,
  estado: EstadoRelacionalOrganizacion
): { empresas: EmpresaSitto[]; equipos: EquipoSitto[] } {
  if (!usuarioId) {
    return { empresas: estado.empresas, equipos: estado.equipos };
  }
  const eqIdsLider = new Set(
    estado.equipoLideres.filter((r) => r.liderId === usuarioId).map((r) => r.equipoId)
  );
  const eqIdsMiembro = new Set(
    estado.equipoMiembros
      .filter((r) => r.miembroId === usuarioId)
      .map((r) => r.equipoId)
  );
  const equipos = estado.equipos.filter(
    (eq) =>
      eqIdsLider.has(eq.id) ||
      eqIdsMiembro.has(eq.id) ||
      eq.creadoPorId === usuarioId
  );

  const empIdsSet = new Set([
    ...estado.empresaLideres
      .filter((r) => r.liderId === usuarioId)
      .map((r) => r.empresaId),
    ...estado.empresaMiembros
      .filter((r) => r.miembroId === usuarioId)
      .map((r) => r.empresaId),
    ...equipos.map((eq) => eq.empresaId),
  ]);
  const empresas = estado.empresas.filter(
    (e) => empIdsSet.has(e.id) || e.creadaPorId === usuarioId
  );

  return { empresas, equipos };
}

/**
 * Reconstruye la estructura relacional oficial cuando existen datos heredados de
 * política/miembros sin tablas relacionales explícitas.
 */
export function sincronizarEstadoRelacionalDesdeEquipoActual(params: {
  estadoActual: EstadoRelacionalOrganizacion;
  politica: PoliticaModalidadEquipo;
  miembros: MiembroEquipo[];
  liderId: string;
  organizacionId?: string;
  nowTs?: number;
}): EstadoRelacionalOrganizacion {
  if (!params.politica.equipoId) return params.estadoActual;
  const empresaId = params.organizacionId || `org-${params.politica.equipoId}`;
  const empresaNombre =
    params.politica.organizacionNombre?.trim() || 'Empresa Principal';
  const equipoNombre =
    params.politica.nombreEquipo?.trim() || 'Equipo Principal';
  const creadorId =
    params.liderId ||
    params.miembros.find((m) => m.rol === 'LIDER_EQUIPO' || m.rol === 'ADMIN_CORP')
      ?.id ||
    params.miembros[0]?.id ||
    '';

  if (!creadorId) return params.estadoActual;

  return registrarEmpresaYEquipoEnEstructura({
    estadoActual: params.estadoActual,
    empresaId,
    empresaNombre,
    tipoEmpresa: params.politica.tipoEquipo,
    equipoId: params.politica.equipoId,
    equipoNombre,
    creadorId,
    liderIds: params.miembros
      .filter((m) => m.rol === 'LIDER_EQUIPO' || m.rol === 'ADMIN_CORP')
      .map((m) => m.id),
    miembrosVinculados: params.miembros.map((m) => ({
      usuarioId: m.id,
      rol: m.rol,
      zonaPreferida: m.zonaActual,
      horarioHabitual: m.horarioHabitual,
    })),
    nowTs: params.nowTs,
  });
}

/**
 * Proyecta únicamente datos públicos y operativos de líderes y miembros del equipo.
 * Excluye estrictamente email personal, teléfono personal, passwordHash, salt y
 * firma HMAC para garantizar privacidad transversal en todos los roles.
 */
export function proyectarDirectorioPublicoEquipo(params: {
  miembros: MiembroEquipo[];
  cuentas?: CuentaUsuarioSitto[];
  estadoRelacional: EstadoRelacionalOrganizacion;
  tareas?: TareaOperativa[];
  objetivos?: ObjetivoSitto[];
  sesiones?: SesionTrabajo[];
}): PerfilMiembroPublico[] {
  const cuentasMap = new Map(
    (params.cuentas || []).map((c) => [c.idUsuario, c])
  );
  const empresasMap = new Map(
    params.estadoRelacional.empresas.map((e) => [e.id, e])
  );
  const equiposMap = new Map(
    params.estadoRelacional.equipos.map((eq) => [eq.id, eq])
  );
  const tareas = params.tareas || [];

  const relsDerivadas = derivarRelacionLiderMiembro({
    equipos: params.estadoRelacional.equipos,
    equipoLideres: params.estadoRelacional.equipoLideres,
    equipoMiembros: params.estadoRelacional.equipoMiembros,
  });

  const infoPorId = new Map<string, { nombre: string; username: string }>();
  for (const m of params.miembros) {
    const c = cuentasMap.get(m.id);
    infoPorId.set(m.id, {
      nombre: m.nombre,
      username: m.username || c?.username || m.nombre.toLowerCase().replace(/\s+/g, '.'),
    });
  }
  for (const c of params.cuentas || []) {
    if (!infoPorId.has(c.idUsuario)) {
      infoPorId.set(c.idUsuario, { nombre: c.nombre, username: c.username });
    }
  }

  return params.miembros.map((m) => {
    const cuenta = cuentasMap.get(m.id);
    const eqIds = new Set([
      ...params.estadoRelacional.equipoLideres
        .filter((r) => r.liderId === m.id)
        .map((r) => r.equipoId),
      ...params.estadoRelacional.equipoMiembros
        .filter((r) => r.miembroId === m.id)
        .map((r) => r.equipoId),
    ]);
    const equipos = Array.from(eqIds)
      .map((id) => equiposMap.get(id))
      .filter((x): x is EquipoSitto => Boolean(x))
      .map((eq) => ({ id: eq.id, nombre: eq.nombre, empresaId: eq.empresaId }));

    const empIds = new Set([
      ...params.estadoRelacional.empresaLideres
        .filter((r) => r.liderId === m.id)
        .map((r) => r.empresaId),
      ...params.estadoRelacional.empresaMiembros
        .filter((r) => r.miembroId === m.id)
        .map((r) => r.empresaId),
      ...equipos.map((eq) => eq.empresaId),
    ]);
    const empresas = Array.from(empIds)
      .map((id) => empresasMap.get(id))
      .filter((x): x is EmpresaSitto => Boolean(x))
      .map((emp) => ({ id: emp.id, nombre: emp.nombre }));

    const lideresReporta = relsDerivadas
      .filter((d) => d.miembroId === m.id)
      .map((d) => {
        const info = infoPorId.get(d.liderId);
        return {
          id: d.liderId,
          nombre: info?.nombre || d.liderId,
          username: info?.username || 'lider',
          equipoIds: d.equipoIds,
        };
      });

    const miembrosSupervisa = relsDerivadas
      .filter((d) => d.liderId === m.id)
      .map((d) => {
        const info = infoPorId.get(d.miembroId);
        return {
          id: d.miembroId,
          nombre: info?.nombre || d.miembroId,
          username: info?.username || 'miembro',
          equipoIds: d.equipoIds,
        };
      });

    const tareaAct = tareas.find(
      (t) =>
        (t.estado === 'EN_PROGRESO' || t.estado === 'BLOQUEADA') &&
        t.asignadoAIds.includes(m.id)
    );
    const tareasMiembro = tareas.filter((t) => t.asignadoAIds.includes(m.id));
    const completadasMiembro = tareasMiembro.filter(
      (t) => t.estado === 'COMPLETADA'
    ).length;
    const cumplimientoPersonalPct =
      tareasMiembro.length > 0
        ? Math.round((completadasMiembro / tareasMiembro.length) * 100)
        : m.checkinSesion
        ? 100
        : 0;
    const sesionesAsociadasCount = (params.sesiones || []).filter((s) =>
      (s.participantes || []).some((p) => p.usuarioId === m.id)
    ).length;
    const espaciosAsignados =
      m.espaciosAsignados && m.espaciosAsignados.length > 0
        ? m.espaciosAsignados
        : cuenta?.espaciosAsignados && cuenta.espaciosAsignados.length > 0
        ? cuenta.espaciosAsignados
        : m.espacioActualNombre
        ? [m.espacioActualNombre]
        : [];
    const areaMiembro = m.area || cuenta?.area || 'Operaciones';
    const objetivosAsociados = (params.objetivos || [])
      .filter(
        (obj) =>
          obj.responsableIds.includes(m.id) ||
          tareasMiembro.some((t) => (t.objetivoIds || []).includes(obj.id))
      )
      .map((obj) => ({
        id: obj.id,
        codigo: obj.codigo,
        titulo: obj.titulo,
        estado:
          obj.estado === 'LOGRADO' || obj.estado === 'ARCHIVADO'
            ? obj.estado
            : calcularProgresoObjetivo(obj, tareas).estadoSugerido,
      }));

    return {
      id: m.id,
      nombre: m.nombre,
      username:
        m.username ||
        cuenta?.username ||
        m.nombre.toLowerCase().replace(/\s+/g, '.'),
      iniciales: m.iniciales,
      especialidad: m.especialidad,
      area: areaMiembro,
      espaciosAsignados,
      rol: m.rol,
      dedicacion: m.dedicacion,
      horarioHabitual: m.horarioHabitual,
      matrizSemanalPersonal: m.matrizSemanalPersonal,
      zonaActual: m.zonaActual,
      espacioActualNombre: m.espacioActualNombre,
      checkinSesion: m.checkinSesion,
      disponible: m.disponible,
      tareaActivaId: tareaAct?.id ?? m.tareaActivaId,
      tareaActivaTitulo: tareaAct?.titulo,
      cumplimientoPersonalPct,
      sesionesAsociadasCount,
      objetivosAsociados,
      empresas,
      equipos,
      lideresReporta,
      miembrosSupervisa,
    };
  });
}

export function enmascararCorreoPrivado(email?: string): string {
  if (!email || !email.includes('@')) return 'protegido';
  const [local, dom] = email.split('@');
  const pref = local.slice(0, 1) || '*';
  return `${pref}***@${dom}`;
}

export function proyectarTablasRelacionalesOficiales(
  estado: EstadoRelacionalOrganizacion
): TablaRelacionalEntidadOficial[] {
  const derivadas = derivarRelacionLiderMiembro({
    equipos: estado.equipos,
    equipoLideres: estado.equipoLideres,
    equipoMiembros: estado.equipoMiembros,
  });
  return [
    {
      nombre: 'EMPRESA',
      cardinalidad: '1 : N con EQUIPO · N : M con LÍDER y MIEMBRO',
      descripcion: 'Entidad raíz corporativa; posee 1..* Equipos.',
      totalFilas: estado.empresas.length,
      muestraJson: estado.empresas.slice(0, 3).map((e) => ({
        id: e.id,
        nombre: e.nombre,
        tipo: e.tipoEmpresa,
      })),
    },
    {
      nombre: 'EQUIPO',
      cardinalidad: '1..1 pertenece a EMPRESA · N : M con LÍDER y MIEMBRO',
      descripcion: 'Unidad operativa; fk empresa_id obligatoria.',
      totalFilas: estado.equipos.length,
      muestraJson: estado.equipos.slice(0, 3).map((eq) => ({
        id: eq.id,
        empresa_id: eq.empresaId,
        nombre: eq.nombre,
      })),
    },
    {
      nombre: 'EMPRESA_LIDER',
      cardinalidad: 'N : M (1..* ↔ 1..*)',
      descripcion: 'Líderes habilitados por Empresa.',
      totalFilas: estado.empresaLideres.length,
      muestraJson: estado.empresaLideres.slice(0, 3).map((r) => ({
        empresa_id: r.empresaId,
        lider_id: r.liderId,
      })),
    },
    {
      nombre: 'EMPRESA_MIEMBRO',
      cardinalidad: 'N : M (1..* ↔ 1..*)',
      descripcion: 'Miembros habilitados por Empresa.',
      totalFilas: estado.empresaMiembros.length,
      muestraJson: estado.empresaMiembros.slice(0, 3).map((r) => ({
        empresa_id: r.empresaId,
        miembro_id: r.miembroId,
      })),
    },
    {
      nombre: 'EQUIPO_LIDER',
      cardinalidad: 'N : M (1..* ↔ 1..*)',
      descripcion: 'Líderes que dirigen cada Equipo.',
      totalFilas: estado.equipoLideres.length,
      muestraJson: estado.equipoLideres.slice(0, 3).map((r) => ({
        equipo_id: r.equipoId,
        lider_id: r.liderId,
      })),
    },
    {
      nombre: 'EQUIPO_MIEMBRO',
      cardinalidad: 'N : M (1..* ↔ 1..*)',
      descripcion: 'Miembros participantes de cada Equipo.',
      totalFilas: estado.equipoMiembros.length,
      muestraJson: estado.equipoMiembros.slice(0, 3).map((r) => ({
        equipo_id: r.equipoId,
        miembro_id: r.miembroId,
        zona_preferida: r.zonaPreferida || null,
      })),
    },
    {
      nombre: 'LIDER_MIEMBRO_DERIVADA',
      cardinalidad: 'N : M (Derivada vía EQUIPO)',
      descripcion:
        'Vista calculada con EQUIPO_LIDER ⋈ EQUIPO_MIEMBRO sobre equipo_id para evitar inconsistencias.',
      totalFilas: derivadas.length,
      esDerivada: true,
      muestraJson: derivadas.slice(0, 3).map((d) => ({
        lider_id: d.liderId,
        miembro_id: d.miembroId,
        equipos: d.equipoIds,
        empresas: d.empresaIds,
      })),
    },
  ];
}

export interface ResolucionRolEnEquipo {
  pertenece: boolean;
  esLider: boolean;
  esLiderDirecto: boolean;
  esMiembro: boolean;
  esAdminEmpresa: boolean;
  rolEfectivo: RolOperativo;
}

export interface CapacidadesContextoUsuario {
  rolEfectivo: RolOperativo;
  rolEnEquipo: 'LIDER_EQUIPO' | 'COLABORADOR';
  esLiderEmpresa: boolean;
  puedeOperarEquipo: boolean;
  puedeGestionarEmpresa: boolean;
  puedeEditarSesion: boolean;
}

export interface EquipoContextoUsuario {
  equipo: EquipoSitto;
  rolEfectivo: RolOperativo;
  esLider: boolean;
  esMiembro: boolean;
  totalLideres: number;
  totalMiembros: number;
}

export interface EmpresaContextoUsuario {
  empresa: EmpresaSitto;
  esLiderEmpresa: boolean;
  equipos: EquipoContextoUsuario[];
}

/**
 * Resuelve el rol efectivo de un único perfil dentro de un Equipo específico.
 * Permite que la misma cuenta opere como Líder en un equipo y Miembro en otro.
 */
export function resolverRolUsuarioEnEquipo(params: {
  usuarioId: string;
  equipoId: string;
  estado: EstadoRelacionalOrganizacion;
  rolBaseCuenta?: RolOperativo;
}): ResolucionRolEnEquipo {
  const { usuarioId, equipoId, estado, rolBaseCuenta } = params;
  const equipo = estado.equipos.find((e) => e.id === equipoId);

  if (!usuarioId || !equipo) {
    const rolFallback = rolBaseCuenta ?? 'COLABORADOR';
    return {
      pertenece: false,
      esLider: rolFallback !== 'COLABORADOR',
      esLiderDirecto: false,
      esMiembro: rolFallback === 'COLABORADOR',
      esAdminEmpresa: rolFallback === 'ADMIN_CORP',
      rolEfectivo: rolFallback,
    };
  }

  const empresa = estado.empresas.find((e) => e.id === equipo.empresaId);
  const esLiderDirecto =
    estado.equipoLideres.some(
      (r) => r.equipoId === equipoId && r.liderId === usuarioId
    ) || equipo.creadoPorId === usuarioId;
  const esMiembroDirecto = estado.equipoMiembros.some(
    (r) => r.equipoId === equipoId && r.miembroId === usuarioId
  );
  const esLiderEmpresa =
    estado.empresaLideres.some(
      (r) => r.empresaId === equipo.empresaId && r.liderId === usuarioId
    ) || empresa?.creadaPorId === usuarioId;
  const esAdminEmpresa = rolBaseCuenta === 'ADMIN_CORP' && esLiderEmpresa;

  const pertenece = esLiderDirecto || esMiembroDirecto || esAdminEmpresa;

  let rolEfectivo: RolOperativo = rolBaseCuenta ?? 'COLABORADOR';
  if (esMiembroDirecto && !esLiderDirecto) {
    rolEfectivo = 'COLABORADOR';
  } else if (esAdminEmpresa) {
    rolEfectivo = 'ADMIN_CORP';
  } else if (esLiderDirecto) {
    rolEfectivo = 'LIDER_EQUIPO';
  } else if (esMiembroDirecto) {
    rolEfectivo = 'COLABORADOR';
  }

  return {
    pertenece,
    esLider: esLiderDirecto || esAdminEmpresa,
    esLiderDirecto,
    esMiembro: esMiembroDirecto,
    esAdminEmpresa,
    rolEfectivo,
  };
}

/**
 * Modelo Business Partner + Fiori Spaces: separa el rol operativo dentro del
 * equipo activo de los permisos de gobierno sobre la empresa activa, sin
 * bloquear vistas operativas a quien administra o viceversa.
 */
export function resolverCapacidadesUsuarioEnContexto(params: {
  usuarioId?: string;
  equipoId?: string;
  empresaId?: string;
  rolActivo: RolOperativo;
  rolBaseCuenta?: RolOperativo;
  estado: EstadoRelacionalOrganizacion;
}): CapacidadesContextoUsuario {
  const { usuarioId, equipoId, empresaId, rolActivo, rolBaseCuenta, estado } = params;
  const resEquipo =
    usuarioId && equipoId
      ? resolverRolUsuarioEnEquipo({
          usuarioId,
          equipoId,
          estado,
          rolBaseCuenta: rolBaseCuenta ?? rolActivo,
        })
      : null;

  const rolEfectivo = resEquipo?.pertenece ? resEquipo.rolEfectivo : rolActivo;
  if (rolEfectivo === 'COLABORADOR') {
    return {
      rolEfectivo: 'COLABORADOR',
      rolEnEquipo: 'COLABORADOR',
      esLiderEmpresa: false,
      puedeOperarEquipo: false,
      puedeGestionarEmpresa: false,
      puedeEditarSesion: false,
    };
  }

  const empresaObjetivoId =
    empresaId || estado.equipos.find((e) => e.id === equipoId)?.empresaId || '';
  const empresaObj = estado.empresas.find((e) => e.id === empresaObjetivoId);
  const esLiderEmpresa = Boolean(
    usuarioId &&
      empresaObjetivoId &&
      (estado.empresaLideres.some(
        (r) => r.empresaId === empresaObjetivoId && r.liderId === usuarioId
      ) ||
        empresaObj?.creadaPorId === usuarioId)
  );

  return {
    rolEfectivo,
    rolEnEquipo: 'LIDER_EQUIPO',
    esLiderEmpresa: esLiderEmpresa || rolEfectivo === 'ADMIN_CORP',
    puedeOperarEquipo: true,
    puedeGestionarEmpresa:
      rolEfectivo === 'ADMIN_CORP' || esLiderEmpresa || estado.empresas.length === 0,
    puedeEditarSesion: true,
  };
}

/**
 * Agrupa las Empresas y Equipos accesibles por un único usuario junto con su rol
 * efectivo en cada Equipo, listo para el conmutador dinámico global.
 */
export function obtenerContextosPorEmpresaUsuario(params: {
  usuarioId: string;
  estado: EstadoRelacionalOrganizacion;
  rolBaseCuenta?: RolOperativo;
}): EmpresaContextoUsuario[] {
  const { usuarioId, estado, rolBaseCuenta } = params;
  const acceso = obtenerEmpresasYEquiposDeUsuario(usuarioId, estado);

  return acceso.empresas
    .map((emp) => {
      const equiposDeEmpresa = acceso.equipos
        .filter((eq) => eq.empresaId === emp.id)
        .map((eq) => {
          const res = resolverRolUsuarioEnEquipo({
            usuarioId,
            equipoId: eq.id,
            estado,
            rolBaseCuenta,
          });
          return {
            equipo: eq,
            rolEfectivo: res.rolEfectivo,
            esLider: res.esLider,
            esMiembro: res.esMiembro,
            totalLideres: estado.equipoLideres.filter(
              (r) => r.equipoId === eq.id
            ).length,
            totalMiembros: estado.equipoMiembros.filter(
              (r) => r.equipoId === eq.id
            ).length,
          };
        });

      return {
        empresa: emp,
        esLiderEmpresa: estado.empresaLideres.some(
          (r) => r.empresaId === emp.id && r.liderId === usuarioId
        ),
        equipos: equiposDeEmpresa,
      };
    })
    .filter((grupo) => grupo.equipos.length > 0);
}

/**
 * Cambia el rol N:M de un usuario dentro de un Equipo (LIDER <-> MIEMBRO),
 * preservando el invariante 1..* de al menos un Líder por Equipo y sincronizando Empresa.
 */
export function cambiarRolVinculoEnEquipoRelacional(params: {
  estadoActual: EstadoRelacionalOrganizacion;
  equipoId: string;
  usuarioId: string;
  nuevoRolVinculo: 'LIDER' | 'MIEMBRO';
  nowTs?: number;
}): { ok: boolean; error?: string; estado?: EstadoRelacionalOrganizacion } {
  const nowTs = params.nowTs ?? Date.now();
  const equipo = params.estadoActual.equipos.find((e) => e.id === params.equipoId);
  if (!equipo) {
    return { ok: false, error: 'Equipo no encontrado.' };
  }
  const empresaId = equipo.empresaId;

  let { empresaLideres, empresaMiembros, equipoLideres, equipoMiembros } =
    params.estadoActual;

  if (params.nuevoRolVinculo === 'LIDER') {
    equipoLideres = upsertEquipoLider(
      equipoLideres,
      equipo.id,
      params.usuarioId,
      nowTs
    );
    empresaLideres = upsertEmpresaLider(
      empresaLideres,
      empresaId,
      params.usuarioId,
      nowTs
    );
    equipoMiembros = equipoMiembros.filter(
      (r) => !(r.equipoId === equipo.id && r.miembroId === params.usuarioId)
    );
    const sigueSiendoMiembroEnEmpresa = equipoMiembros.some((r) => {
      const eq = params.estadoActual.equipos.find((e) => e.id === r.equipoId);
      return eq?.empresaId === empresaId && r.miembroId === params.usuarioId;
    });
    if (!sigueSiendoMiembroEnEmpresa) {
      empresaMiembros = empresaMiembros.filter(
        (r) => !(r.empresaId === empresaId && r.miembroId === params.usuarioId)
      );
    }
  } else {
    const otrosLideresEnEquipo = equipoLideres.filter(
      (r) => r.equipoId === equipo.id && r.liderId !== params.usuarioId
    );
    if (otrosLideresEnEquipo.length === 0) {
      return {
        ok: false,
        error:
          'El equipo necesita al menos un Líder activo. Sumá otro Líder antes de cambiar este rol.',
      };
    }

    equipoLideres = equipoLideres.filter(
      (r) => !(r.equipoId === equipo.id && r.liderId === params.usuarioId)
    );
    const sigueSiendoLiderEnEmpresa = equipoLideres.some((r) => {
      const eq = params.estadoActual.equipos.find((e) => e.id === r.equipoId);
      return eq?.empresaId === empresaId && r.liderId === params.usuarioId;
    });
    if (!sigueSiendoLiderEnEmpresa) {
      empresaLideres = empresaLideres.filter(
        (r) => !(r.empresaId === empresaId && r.liderId === params.usuarioId)
      );
    }

    equipoMiembros = upsertEquipoMiembro(equipoMiembros, {
      equipoId: equipo.id,
      miembroId: params.usuarioId,
      desdeTs: nowTs,
    });
    empresaMiembros = upsertEmpresaMiembro(
      empresaMiembros,
      empresaId,
      params.usuarioId,
      nowTs
    );
  }

  return {
    ok: true,
    estado: {
      ...params.estadoActual,
      empresaLideres,
      empresaMiembros,
      equipoLideres,
      equipoMiembros,
    },
  };
}

/**
 * Desvincula un usuario de un Equipo específico (sin eliminar su cuenta global),
 * protegiendo el invariante 1..* de Líderes y limpiando vínculos huérfanos en Empresa.
 */
export function desvincularUsuarioDeEquipoRelacional(params: {
  estadoActual: EstadoRelacionalOrganizacion;
  equipoId: string;
  usuarioId: string;
}): { ok: boolean; error?: string; estado?: EstadoRelacionalOrganizacion } {
  const equipo = params.estadoActual.equipos.find((e) => e.id === params.equipoId);
  if (!equipo) {
    return { ok: false, error: 'Equipo no encontrado.' };
  }
  const empresaId = equipo.empresaId;

  const eraLider = params.estadoActual.equipoLideres.some(
    (r) => r.equipoId === equipo.id && r.liderId === params.usuarioId
  );
  if (eraLider) {
    const otrosLideres = params.estadoActual.equipoLideres.filter(
      (r) => r.equipoId === equipo.id && r.liderId !== params.usuarioId
    );
    if (otrosLideres.length === 0) {
      return {
        ok: false,
        error:
          'No podés quitar al único Líder del equipo. Asigná otro Líder primero.',
      };
    }
  }

  const equipoLideres = params.estadoActual.equipoLideres.filter(
    (r) => !(r.equipoId === equipo.id && r.liderId === params.usuarioId)
  );
  const equipoMiembros = params.estadoActual.equipoMiembros.filter(
    (r) => !(r.equipoId === equipo.id && r.miembroId === params.usuarioId)
  );

  const sigueLiderEnEmpresa = equipoLideres.some((r) => {
    const eq = params.estadoActual.equipos.find((e) => e.id === r.equipoId);
    return eq?.empresaId === empresaId && r.liderId === params.usuarioId;
  });
  const empresaLideres = sigueLiderEnEmpresa
    ? params.estadoActual.empresaLideres
    : params.estadoActual.empresaLideres.filter(
        (r) => !(r.empresaId === empresaId && r.liderId === params.usuarioId)
      );

  const sigueMiembroEnEmpresa = equipoMiembros.some((r) => {
    const eq = params.estadoActual.equipos.find((e) => e.id === r.equipoId);
    return eq?.empresaId === empresaId && r.miembroId === params.usuarioId;
  });
  const empresaMiembros = sigueMiembroEnEmpresa
    ? params.estadoActual.empresaMiembros
    : params.estadoActual.empresaMiembros.filter(
        (r) => !(r.empresaId === empresaId && r.miembroId === params.usuarioId)
      );

  return {
    ok: true,
    estado: {
      ...params.estadoActual,
      empresaLideres,
      empresaMiembros,
      equipoLideres,
      equipoMiembros,
    },
  };
}
