'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, KeyRound, RefreshCw, ShieldAlert, Trash2, UserPlus, Users } from 'lucide-react';
import {
  ALL_ERP_PERMISSIONS,
  ERP_ROLE_LIST,
  type ErpDataScope,
  type ErpPermissionEffect,
  type ErpRoleCode,
} from '@/modules/administration/erp-rbac-domain';
import { mod01FetchJson, preventSubmitDefault } from './mod01-client';

interface GovernanceMember {
  userId: number;
  userCode: string;
  fullName: string;
  email: string;
  sittoHandleCached: string | null;
  roleCode: ErpRoleCode;
  isPrimaryOwner: boolean;
  dataScope: ErpDataScope;
  allowedBranchIds: number[];
  allowedPosRegisters: string[];
  membershipStatus: 'ACTIVE' | 'SUSPENDED' | 'REVOKED';
  isActive: boolean;
  sessionEpoch: number;
  hasErpCredentials?: boolean;
  overrides: Array<{ permissionCode: string; effect: ErpPermissionEffect }>;
}

interface GovernanceInvite {
  inviteId: string;
  inviteType: 'PERSONAL' | 'TEAM_TOKEN';
  tokenPrefix: string;
  targetHandle: string | null;
  presetRoleCode: ErpRoleCode;
  presetDataScope: ErpDataScope;
  presetPosRegisters: string[];
  maxUses: number;
  currentUses: number;
  status: string;
  expiresAt: string;
}

const INPUT_CLS =
  'w-full min-h-[38px] px-3 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[12.5px] text-[var(--studio-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]';
const BTN_PRIMARY =
  'min-h-[38px] px-4 rounded-[9px] bg-[#6E8B14] hover:bg-[#5B7310] text-white text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50';
const BTN_SECONDARY =
  'min-h-[34px] px-3 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-ink)] inline-flex items-center justify-center gap-1.5 transition-colors';

export function Mod01RbacGovernancePanel() {
  const [members, setMembers] = useState<GovernanceMember[]>([]);
  const [invites, setInvites] = useState<GovernanceInvite[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [issuedToken, setIssuedToken] = useState<string | null>(null);

  // Form invitación segura (sin exponer PII de Sitto ID)
  const [inviteType, setInviteType] = useState<'PERSONAL' | 'TEAM_TOKEN'>('PERSONAL');
  const [targetHandle, setTargetHandle] = useState('');
  const [presetRole, setPresetRole] = useState<ErpRoleCode>('SALES_REP');
  const [presetScope, setPresetScope] = useState<ErpDataScope>('OWN');
  const [presetPos, setPresetPos] = useState('');

  // Form override rápido
  const [ovUserId, setOvUserId] = useState<number>(0);
  const [ovPerm, setOvPerm] = useState<string>(ALL_ERP_PERMISSIONS[0]);
  const [ovEffect, setOvEffect] = useState<ErpPermissionEffect>('DENY');

  // Form provisión directa con credenciales ERP 1 a 1
  const [provHandle, setProvHandle] = useState('');
  const [provUserCode, setProvUserCode] = useState('');
  const [provPassword, setProvPassword] = useState('');
  const [provRole, setProvRole] = useState<ErpRoleCode>('SALES_REP');
  const [provScope, setProvScope] = useState<ErpDataScope>('OWN');
  const [provPos, setProvPos] = useState('');
  const [issuedCredentials, setIssuedCredentials] = useState<{
    userCode: string;
    password: string;
  } | null>(null);
  const [rotatingUserId, setRotatingUserId] = useState<number | null>(null);
  const [rotatePassword, setRotatePassword] = useState('');

  const generateErpPassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$';
    const arr = new Uint8Array(12);
    crypto.getRandomValues(arr);
    return Array.from(arr, (n) => chars[n % chars.length]).join('');
  };

  const load = useCallback(async () => {
    try {
      const [mRes, iRes] = await Promise.all([
        mod01FetchJson<{ members: GovernanceMember[] }>('/api/v1/admin/members'),
        mod01FetchJson<{ invites: GovernanceInvite[] }>('/api/v1/admin/invites'),
      ]);
      setMembers(mRes.members ?? []);
      setInvites(iRes.invites ?? []);
      if (mRes.members?.length && !ovUserId) {
        setOvUserId(mRes.members[0].userId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error cargando gobernanza RBAC.');
    }
  }, [ovUserId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreateInvite = async () => {
    setError(null);
    setOk(null);
    setIssuedToken(null);
    try {
      const res = await mod01FetchJson<{ plainToken: string; invite: GovernanceInvite }>(
        '/api/v1/admin/invites',
        {
          method: 'POST',
          body: JSON.stringify({
            inviteType,
            targetHandle: inviteType === 'PERSONAL' ? targetHandle.trim() || null : null,
            presetRoleCode: presetRole,
            presetDataScope: presetScope,
            presetPosRegisters: presetPos
              .split(',')
              .map((s) => s.trim().toUpperCase())
              .filter(Boolean),
          }),
        }
      );
      setIssuedToken(res.plainToken);
      setTargetHandle('');
      setPresetPos('');
      setOk('Invitación emitida. Compartí este token por un canal seguro (solo se muestra una vez).');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo emitir la invitación.');
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    setError(null);
    setOk(null);
    try {
      await mod01FetchJson(`/api/v1/admin/invites?inviteId=${encodeURIComponent(inviteId)}`, {
        method: 'DELETE',
      });
      setOk('Invitación revocada.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error revocando invitación.');
    }
  };

  const handleUpdateRole = async (m: GovernanceMember, roleCode: ErpRoleCode) => {
    setError(null);
    setOk(null);
    try {
      await mod01FetchJson('/api/v1/admin/members', {
        method: 'PATCH',
        body: JSON.stringify({ targetUserId: m.userId, roleCode }),
      });
      setOk(`Rol de ${m.userCode} actualizado a ${roleCode}. Sesiones previas invalidadas.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cambiar el rol.');
    }
  };

  const handleRevokeMember = async (m: GovernanceMember) => {
    setError(null);
    setOk(null);
    try {
      await mod01FetchJson(`/api/v1/admin/members?userId=${m.userId}`, {
        method: 'DELETE',
      });
      setOk(`Acceso de ${m.userCode} revocado en tiempo real.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Protección de último propietario activa.');
    }
  };

  const handleAddOverride = async () => {
    const target = members.find((m) => m.userId === ovUserId);
    if (!target) return;
    setError(null);
    setOk(null);
    try {
      const nextOverrides = [
        ...target.overrides.filter((o) => o.permissionCode !== ovPerm),
        { permissionCode: ovPerm, effect: ovEffect },
      ];
      await mod01FetchJson('/api/v1/admin/members', {
        method: 'PATCH',
        body: JSON.stringify({ targetUserId: target.userId, overrides: nextOverrides }),
      });
      setOk(`Override ${ovEffect} (${ovPerm}) aplicado a ${target.userCode}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo aplicar el override.');
    }
  };

  const handleProvisionMember = async () => {
    setError(null);
    setOk(null);
    setIssuedCredentials(null);
    const pwd = provPassword.trim();
    if (!provHandle.trim()) {
      setError('Indicá el @handle de Sitto ID.');
      return;
    }
    if (pwd.length < 8) {
      setError('La clave de acceso ERP debe tener al menos 8 caracteres.');
      return;
    }
    try {
      const res = await mod01FetchJson<{ member: GovernanceMember }>(
        '/api/v1/admin/members',
        {
          method: 'POST',
          body: JSON.stringify({
            sittoHandle: provHandle.trim(),
            userCode: provUserCode.trim() || undefined,
            erpPassword: pwd,
            roleCode: provRole,
            dataScope: provScope,
            allowedPosRegisters: provPos
              .split(',')
              .map((s) => s.trim().toUpperCase())
              .filter(Boolean),
          }),
        }
      );
      setIssuedCredentials({ userCode: res.member.userCode, password: pwd });
      setProvHandle('');
      setProvUserCode('');
      setProvPassword('');
      setProvPos('');
      setOk(
        `Usuario ${res.member.userCode} registrado y vinculado a @${res.member.sittoHandleCached ?? ''}. Entregá estas credenciales por canal seguro.`
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar al usuario.');
    }
  };

  const handleRotatePassword = async (m: GovernanceMember) => {
    setError(null);
    setOk(null);
    setIssuedCredentials(null);
    const pwd = rotatePassword.trim();
    if (pwd.length < 8) {
      setError('La nueva clave debe tener al menos 8 caracteres.');
      return;
    }
    try {
      await mod01FetchJson('/api/v1/admin/members', {
        method: 'PATCH',
        body: JSON.stringify({ targetUserId: m.userId, newErpPassword: pwd }),
      });
      setIssuedCredentials({ userCode: m.userCode, password: pwd });
      setRotatingUserId(null);
      setRotatePassword('');
      setOk(`Clave ERP de ${m.userCode} rotada. Sesiones previas invalidadas.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo rotar la clave.');
    }
  };

  return (
    <div className="space-y-4">
      {error && (
        <div role="alert" className="rounded-[10px] border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-[12.5px] text-rose-700 dark:text-rose-200 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {ok && (
        <div className="rounded-[10px] border border-[#6E8B14]/40 bg-[#B4D927]/15 px-4 py-3 text-[12.5px] text-[#3B4F08] dark:text-[#CBE766] space-y-1.5">
          <div className="flex items-center gap-2 font-semibold">
            <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{ok}</span>
          </div>
          {issuedToken && (
            <div className="font-mono text-[12px] bg-[var(--studio-surface)] border border-[var(--studio-border)] rounded-[8px] px-3 py-2 break-all text-[var(--studio-ink)]">
              {issuedToken}
            </div>
          )}
          {issuedCredentials && (
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[12px] bg-[var(--studio-surface)] border border-[var(--studio-border)] rounded-[8px] px-3 py-2 text-[var(--studio-ink)]">
              <span>
                Usuario: <strong>{issuedCredentials.userCode}</strong> · Clave: <strong>{issuedCredentials.password}</strong>
              </span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(
                    `Usuario ERP: ${issuedCredentials.userCode}\nClave ERP: ${issuedCredentials.password}`
                  );
                }}
                className={BTN_SECONDARY}
              >
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Copiar</span>
              </button>
            </div>
          )}
        </div>
      )}

      <div className="rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-4">
        <div className="flex items-center gap-2 text-[14px] font-bold text-[var(--studio-ink)]">
          <UserPlus className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
          <span>Asignar acceso y credenciales ERP (1 a 1)</span>
        </div>
        <form
          onSubmit={(e) => {
            preventSubmitDefault(e);
            void handleProvisionMember();
          }}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
        >
          <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
            <span>@handle Sitto ID</span>
            <input
              value={provHandle}
              onChange={(e) => setProvHandle(e.target.value)}
              placeholder="@vendedor.py"
              className={INPUT_CLS}
            />
          </label>
          <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
            <span>Usuario ERP</span>
            <input
              value={provUserCode}
              onChange={(e) => setProvUserCode(e.target.value)}
              placeholder="Opcional"
              className={`${INPUT_CLS} font-mono`}
            />
          </label>
          <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
            <span>Clave ERP</span>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={provPassword}
                onChange={(e) => setProvPassword(e.target.value)}
                placeholder="Mín. 8 chars"
                className={`${INPUT_CLS} font-mono`}
              />
              <button
                type="button"
                aria-label="Generar clave ERP segura"
                onClick={() => setProvPassword(generateErpPassword())}
                className={BTN_SECONDARY}
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </label>
          <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
            <span>Rol</span>
            <select
              value={provRole}
              onChange={(e) => setProvRole(e.target.value as ErpRoleCode)}
              className={INPUT_CLS}
            >
              {ERP_ROLE_LIST.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
            <span>Alcance / Cajas</span>
            <div className="flex gap-1.5">
              <select
                value={provScope}
                onChange={(e) => setProvScope(e.target.value as ErpDataScope)}
                className={INPUT_CLS}
              >
                <option value="OWN">OWN</option>
                <option value="BRANCH">BRANCH</option>
                <option value="COMPANY">COMPANY</option>
              </select>
              <input
                value={provPos}
                onChange={(e) => setProvPos(e.target.value)}
                placeholder="CAJA-01"
                className={INPUT_CLS}
              />
            </div>
          </label>
          <button type="submit" className={BTN_PRIMARY}>
            <span>Registrar</span>
          </button>
        </form>
      </div>

      <div className="rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-4">
        <div className="flex items-center gap-2 text-[14px] font-bold text-[var(--studio-ink)]">
          <KeyRound className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
          <span>Emitir invitación segura (privacidad Sitto ID protegida)</span>
        </div>
        <form
          onSubmit={(e) => {
            preventSubmitDefault(e);
            void handleCreateInvite();
          }}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end"
        >
          <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
            <span>Tipo</span>
            <select
              value={inviteType}
              onChange={(e) => setInviteType(e.target.value as 'PERSONAL' | 'TEAM_TOKEN')}
              className={INPUT_CLS}
            >
              <option value="PERSONAL">Personal (@handle)</option>
              <option value="TEAM_TOKEN">Token de equipo</option>
            </select>
          </label>
          <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
            <span>Handle destino</span>
            <input
              value={targetHandle}
              disabled={inviteType !== 'PERSONAL'}
              onChange={(e) => setTargetHandle(e.target.value)}
              placeholder="@vendedor.py"
              className={INPUT_CLS}
            />
          </label>
          <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
            <span>Rol base</span>
            <select
              value={presetRole}
              onChange={(e) => setPresetRole(e.target.value as ErpRoleCode)}
              className={INPUT_CLS}
            >
              {ERP_ROLE_LIST.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
            <span>Alcance / Cajas</span>
            <div className="flex gap-1.5">
              <select
                value={presetScope}
                onChange={(e) => setPresetScope(e.target.value as ErpDataScope)}
                className={INPUT_CLS}
              >
                <option value="OWN">OWN</option>
                <option value="BRANCH">BRANCH</option>
                <option value="COMPANY">COMPANY</option>
              </select>
              <input
                value={presetPos}
                onChange={(e) => setPresetPos(e.target.value)}
                placeholder="CAJA-01"
                className={INPUT_CLS}
              />
            </div>
          </label>
          <button type="submit" className={BTN_PRIMARY}>
            <span>Emitir token</span>
          </button>
        </form>

        {invites.length > 0 && (
          <div className="overflow-x-auto pt-2">
            <table className="w-full text-left text-[12px]">
              <thead>
                <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                  <th className="py-2 pr-3">Prefijo</th>
                  <th className="py-2 pr-3">Destino</th>
                  <th className="py-2 pr-3">Rol</th>
                  <th className="py-2 pr-3">Usos</th>
                  <th className="py-2 pr-3">Estado</th>
                  <th className="py-2 text-right">Acción</th>
                </tr>
              </thead>
              <tbody>
                {invites.map((inv) => (
                  <tr key={inv.inviteId} className="border-b border-[var(--studio-border)]/60">
                    <td className="py-2 pr-3 font-mono">{inv.tokenPrefix}…</td>
                    <td className="py-2 pr-3 font-mono">{inv.targetHandle ? `@${inv.targetHandle}` : 'Equipo'}</td>
                    <td className="py-2 pr-3">{inv.presetRoleCode}</td>
                    <td className="py-2 pr-3 tabular-nums">{inv.currentUses}/{inv.maxUses}</td>
                    <td className="py-2 pr-3">{inv.status}</td>
                    <td className="py-2 text-right">
                      {inv.status === 'PENDING' && (
                        <button type="button" onClick={() => void handleRevokeInvite(inv.inviteId)} className={BTN_SECONDARY}>
                          Revocar
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-4">
        <div className="flex items-center gap-2 text-[14px] font-bold text-[var(--studio-ink)]">
          <Users className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
          <span>Miembros, roles y revocación inmediata (session_epoch)</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-[12.5px]">
            <thead>
              <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                <th className="py-2 pr-3">Usuario</th>
                <th className="py-2 pr-3">Rol RBAC</th>
                <th className="py-2 pr-3">Alcance / Cajas</th>
                <th className="py-2 pr-3">Credencial ERP</th>
                <th className="py-2 pr-3">Overrides</th>
                <th className="py-2 pr-3">Epoch</th>
                <th className="py-2 text-right">Control</th>
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.userId} className="border-b border-[var(--studio-border)]/60">
                  <td className="py-2.5 pr-3">
                    <div className="font-semibold text-[var(--studio-ink)]">{m.fullName}</div>
                    <div className="font-mono text-[11px] text-[var(--studio-muted)]">
                      {m.sittoHandleCached ? `@${m.sittoHandleCached}` : m.userCode}
                    </div>
                  </td>
                  <td className="py-2.5 pr-3">
                    <select
                      aria-label={`Rol de ${m.userCode}`}
                      value={m.roleCode}
                      onChange={(e) => void handleUpdateRole(m, e.target.value as ErpRoleCode)}
                      className="min-h-[34px] px-2 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[12px] text-[var(--studio-ink)]"
                    >
                      {ERP_ROLE_LIST.map((r) => (
                        <option key={r.code} value={r.code}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-[11.5px]">
                    {m.dataScope}
                    {m.allowedPosRegisters.length > 0 ? ` · ${m.allowedPosRegisters.join(',')}` : ''}
                  </td>
                  <td className="py-2.5 pr-3 text-[11.5px]">
                    {rotatingUserId === m.userId ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={rotatePassword}
                          onChange={(e) => setRotatePassword(e.target.value)}
                          placeholder="Nueva clave"
                          className="min-h-[32px] w-28 px-2 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] font-mono text-[11.5px] text-[var(--studio-ink)]"
                        />
                        <button
                          type="button"
                          onClick={() => void handleRotatePassword(m)}
                          className={BTN_SECONDARY}
                        >
                          Guardar
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <span
                          className={
                            m.hasErpCredentials
                              ? 'text-[#495F08] dark:text-[#CBE766] font-semibold'
                              : 'text-amber-700 dark:text-amber-300 font-semibold'
                          }
                        >
                          {m.hasErpCredentials ? 'Asignada' : 'Pendiente'}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setRotatingUserId(m.userId);
                            setRotatePassword(generateErpPassword());
                          }}
                          className="text-[11px] underline text-[var(--studio-muted)] hover:text-[var(--studio-ink)]"
                        >
                          Rotar clave
                        </button>
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-[11px]">
                    {m.overrides.length > 0
                      ? m.overrides.map((o) => `${o.effect}:${o.permissionCode}`).join(', ')
                      : 'Base'}
                  </td>
                  <td className="py-2.5 pr-3 tabular-nums font-mono">{m.sessionEpoch}</td>
                  <td className="py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => void handleRevokeMember(m)}
                      className={BTN_SECONDARY}
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Revocar</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <form
          onSubmit={(e) => {
            preventSubmitDefault(e);
            void handleAddOverride();
          }}
          className="pt-3 border-t border-[var(--studio-border)] grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end"
        >
          <label className="space-y-1 text-[11.5px] font-semibold text-[var(--studio-body)]">
            <span>Miembro</span>
            <select value={ovUserId} onChange={(e) => setOvUserId(Number(e.target.value))} className={INPUT_CLS}>
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.userCode} ({m.roleCode})
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-[11.5px] font-semibold text-[var(--studio-body)]">
            <span>Permiso</span>
            <select value={ovPerm} onChange={(e) => setOvPerm(e.target.value)} className={INPUT_CLS}>
              {ALL_ERP_PERMISSIONS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-[11.5px] font-semibold text-[var(--studio-body)]">
            <span>Efecto (DENY prevalece)</span>
            <select value={ovEffect} onChange={(e) => setOvEffect(e.target.value as ErpPermissionEffect)} className={INPUT_CLS}>
              <option value="DENY">DENY</option>
              <option value="GRANT">GRANT</option>
            </select>
          </label>
          <button type="submit" className={BTN_PRIMARY}>
            <span>Aplicar override</span>
          </button>
        </form>
      </div>
    </div>
  );
}
