'use client';

// ============================================================================
// SITTO WORKSPACES — CONTEXTO DE ACTOR DESACOPLADO DE COMPONENTES ERP
// Resuelve el contexto activo del usuario en Sitto Workspaces y Sitto Wallet.
// ============================================================================

import { useEffect, useMemo, useState } from 'react';
import {
  collectGrantsForRoleCodes,
  mapLegacyRolToErpRoleCode,
  type ErpActorContext,
  type ErpRoleDefinition,
} from '@/erp/kernel';
import { getSittoErpRuntime } from '@/erp/runtime-services';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';

export function useWorkspaceActor() {
  const empresaActivaId = useSittoOpsStore((s) => s.empresaActivaId);
  const equipoActivoId = useSittoOpsStore((s) => s.equipoActivoId);
  const empresas = useSittoOpsStore((s) => s.empresas);
  const empresaLideres = useSittoOpsStore((s) => s.empresaLideres);
  const miembros = useSittoOpsStore((s) => s.miembros);
  const politicaModalidad = useSittoOpsStore((s) => s.politicaModalidad);
  const sesionAuthActiva = useSittoOpsStore((s) => s.sesionAuthActiva);
  const rolActivo = useSittoOpsStore((s) => s.rolActivo);
  const adminId = useSittoOpsStore((s) => s.adminId);
  const liderId = useSittoOpsStore((s) => s.liderId);
  const operadorId = useSittoOpsStore((s) => s.operadorId);

  const [bootstrappedTenantId, setBootstrappedTenantId] = useState<string>('');

  const empresaActiva = useMemo(
    () => empresas.find((e) => e.id === empresaActivaId) ?? null,
    [empresas, empresaActivaId]
  );

  const tenantId = empresaActiva?.id || '';

  const userId =
    sesionAuthActiva?.usuarioId ||
    (rolActivo === 'ADMIN_CORP'
      ? adminId
      : rolActivo === 'LIDER_EQUIPO'
        ? liderId
        : operadorId) ||
    'usr-session';

  const esTitularEmpresa = useMemo(() => {
    if (!tenantId) return false;
    if ((sesionAuthActiva?.rol ?? rolActivo) === 'ADMIN_CORP') return true;
    if (empresaActiva?.creadaPorId === userId) return true;
    return empresaLideres.some(
      (r) => r.empresaId === tenantId && r.liderId === userId
    );
  }, [tenantId, sesionAuthActiva?.rol, rolActivo, empresaActiva?.creadaPorId, userId, empresaLideres]);

  const actor = useMemo<ErpActorContext | null>(() => {
    if (!tenantId) return null;
    const baseRole = mapLegacyRolToErpRoleCode(sesionAuthActiva?.rol ?? rolActivo);
    const roleCodes: ErpRoleDefinition['code'][] = esTitularEmpresa
      ? Array.from(new Set<ErpRoleDefinition['code']>(['ERP_ADMIN', baseRole]))
      : [baseRole];

    return {
      tenantId,
      userId,
      roleCodes,
      grants: collectGrantsForRoleCodes(roleCodes),
      branchIds: [],
      teamIds: equipoActivoId ? [equipoActivoId] : [],
    };
  }, [tenantId, userId, sesionAuthActiva?.rol, rolActivo, esTitularEmpresa, equipoActivoId]);

  useEffect(() => {
    if (!tenantId || !actor || !esTitularEmpresa) return;
    if (bootstrappedTenantId === tenantId) return;

    let active = true;
    const erp = getSittoErpRuntime();
    const rawBudget = (
      politicaModalidad as { presupuestoMensualEspaciosGs?: number } | undefined
    )?.presupuestoMensualEspaciosGs;
    void erp.agile
      .ensureCompanyBootstrapped({
        actor,
        tenantName: empresaActiva?.nombre || 'Mi Workspace Sitto',
        founderFullName: sesionAuthActiva?.nombre || 'Dirección Operativa',
        monthlyBudgetPyg: rawBudget || 3_000_000,
        teamId: equipoActivoId || undefined,
        teamMembers: Array.isArray(miembros)
          ? miembros.map((m) => ({
              id: m.id,
              nombre: m.nombre,
              especialidad: m.especialidad,
            }))
          : [],
      })
      .then(() => {
        if (active) setBootstrappedTenantId(tenantId);
      })
      .catch(() => {
        if (active) setBootstrappedTenantId(tenantId);
      });

    return () => {
      active = false;
    };
  }, [
    tenantId,
    actor,
    esTitularEmpresa,
    bootstrappedTenantId,
    empresaActiva?.nombre,
    sesionAuthActiva?.nombre,
    politicaModalidad,
    equipoActivoId,
    miembros,
  ]);

  return {
    empresaActiva,
    tenantId,
    actor,
    sesionAuthActiva,
    esTitularEmpresa,
    bootstrapped: bootstrappedTenantId === tenantId,
  };
}
