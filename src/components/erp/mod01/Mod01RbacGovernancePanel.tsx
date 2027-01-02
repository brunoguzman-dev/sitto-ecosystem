'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, RefreshCw, ShieldAlert, Trash2, UserPlus, Users } from 'lucide-react';
import {
  ALL_ERP_PERMISSIONS,
  ERP_ROLE_LIST,
  type ErpDataScope,
  type ErpPermissionEffect,
  type ErpRoleCode,
} from '@/modules/administration/erp-rbac-domain';
import { ERP_INPUT } from '@/components/erp/ErpUiPrimitives';
import { ErpResponsiveTable } from '@/components/erp/core';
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
  mustRotateErpCredential?: boolean;
  overrides: Array<{ permissionCode: string; effect: ErpPermissionEffect }>;
}

const INPUT_CLS = ERP_INPUT;
const BTN_PRIMARY =
  'min-h-[40px] px-4 rounded-[9px] bg-[#6E8B14] hover:bg-[#5B7310] text-white text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50';
const BTN_SECONDARY =
  'min-h-[40px] px-3 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-ink)] inline-flex items-center justify-center gap-1.5 transition-colors';

export function Mod01RbacGovernancePanel() {
  const [members, setMembers] = useState<GovernanceMember[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  // Form override rápido
  const [ovUserId, setOvUserId] = useState<number>(0);
  const [ovPerm, setOvPerm] = useState<string>(ALL_ERP_PERMISSIONS[0]);
  const [ovEffect, setOvEffect] = useState<ErpPermissionEffect>('DENY');

  // Form provisión directa con @handle de Centro ID + credencial ERP 1 a 1
  const [provHandle, setProvHandle] = useState('');
  const [provPassword, setProvPassword] = useState('');
  const [provMustRotate, setProvMustRotate] = useState(true);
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
      const mRes = await mod01FetchJson<{ members: GovernanceMember[] }>('/api/v1/admin/members');
      setMembers(mRes.members ?? []);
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
            erpPassword: pwd,
            mustRotateOnFirstLogin: provMustRotate,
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
      setProvPassword('');
      setProvPos('');
      setOk(
        `Usuario @${res.member.sittoHandleCached ?? res.member.userCode} registrado en la empresa. Compartí el Código de Empresa y su credencial inicial por canal seguro.`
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
        body: JSON.stringify({
          targetUserId: m.userId,
          newErpPassword: pwd,
          mustRotateOnFirstLogin: true,
        }),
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
          {issuedCredentials && (
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[12px] bg-[var(--studio-surface)] border border-[var(--studio-border)] rounded-[8px] px-3 py-2 text-[var(--studio-ink)]">
              <span>
                Usuario: <strong>@{issuedCredentials.userCode}</strong> · Clave: <strong>{issuedCredentials.password}</strong>
              </span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(
                    `Handle Centro ID: @${issuedCredentials.userCode}\nCredencial ERP: ${issuedCredentials.password}`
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
          <span>Agregar colaborador</span>
        </div>
        <form
          onSubmit={(e) => {
            preventSubmitDefault(e);
            void handleProvisionMember();
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>@handle Centro ID</span>
              <input
                value={provHandle}
                onChange={(e) => setProvHandle(e.target.value)}
                placeholder="@vendedor.py"
                className={INPUT_CLS}
              />
            </label>
            <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Credencial ERP inicial</span>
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
                  aria-label="Cajas PDV permitidas"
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
          </div>
          <label className="inline-flex items-center gap-2 text-[12px] text-[var(--studio-body)] cursor-pointer">
            <input
              type="checkbox"
              checked={provMustRotate}
              onChange={(e) => setProvMustRotate(e.target.checked)}
              className="h-4 w-4 accent-[#6E8B14]"
            />
            <span>Exigir que el colaborador defina su propia Credencial ERP en su primer ingreso</span>
          </label>
        </form>
      </div>

      <div className="rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-4">
        <div className="flex items-center gap-2 text-[14px] font-bold text-[var(--studio-ink)]">
          <Users className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
          <span>Miembros y permisos</span>
        </div>

        <ErpResponsiveTable
          rows={members}
          rowKey={(m) => m.userId}
          emptyText="Sin miembros registrados en esta sociedad."
          mobileTitle={(m) => m.fullName}
          mobileSubtitle={(m) => (m.sittoHandleCached ? `@${m.sittoHandleCached}` : m.userCode)}
          mobileBadge={(m) => (
            <span className="font-mono text-[11px] px-2 py-0.5 rounded-full border border-[var(--studio-border)] bg-[var(--studio-elevated)] tabular-nums">
              Epoch {m.sessionEpoch}
            </span>
          )}
          mobileActions={(m) => (
            <button
              type="button"
              onClick={() => void handleRevokeMember(m)}
              className={BTN_SECONDARY}
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Revocar</span>
            </button>
          )}
          columns={[
            {
              key: 'user',
              header: 'Usuario',
              hideOnMobile: true,
              render: (m) => (
                <>
                  <div className="font-semibold text-[var(--studio-ink)]">{m.fullName}</div>
                  <div className="font-mono text-[11px] text-[var(--studio-muted)]">
                    {m.sittoHandleCached ? `@${m.sittoHandleCached}` : m.userCode}
                  </div>
                </>
              ),
            },
            {
              key: 'role',
              header: 'Rol RBAC',
              mobileFullWidth: true,
              mobileNoTruncate: true,
              render: (m) => (
                <select
                  aria-label={`Rol de ${m.userCode}`}
                  value={m.roleCode}
                  onChange={(e) => void handleUpdateRole(m, e.target.value as ErpRoleCode)}
                  className="w-full min-h-[40px] px-2 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[16px] sm:text-[12px] text-[var(--studio-ink)]"
                >
                  {ERP_ROLE_LIST.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.label}
                    </option>
                  ))}
                </select>
              ),
            },
            {
              key: 'scope',
              header: 'Alcance / Cajas',
              cellClassName: 'font-mono text-[11.5px]',
              render: (m) => (
                <>
                  {m.dataScope}
                  {m.allowedPosRegisters.length > 0 ? ` · ${m.allowedPosRegisters.join(',')}` : ''}
                </>
              ),
            },
            {
              key: 'cred',
              header: 'Credencial ERP',
              mobileFullWidth: true,
              mobileNoTruncate: true,
              cellClassName: 'text-[11.5px]',
              render: (m) =>
                rotatingUserId === m.userId ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      aria-label={`Nueva clave ERP para ${m.userCode}`}
                      type="text"
                      value={rotatePassword}
                      onChange={(e) => setRotatePassword(e.target.value)}
                      placeholder="Nueva clave"
                      className="min-h-[40px] flex-1 min-w-[120px] px-2.5 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] font-mono text-[16px] sm:text-[11.5px] text-[var(--studio-ink)]"
                    />
                    <button
                      type="button"
                      onClick={() => void handleRotatePassword(m)}
                      className={BTN_SECONDARY}
                    >
                      Guardar
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRotatingUserId(null);
                        setRotatePassword('');
                      }}
                      className={BTN_SECONDARY}
                    >
                      Cancelar
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={
                        m.hasErpCredentials
                          ? 'text-[#495F08] dark:text-[#CBE766] font-semibold'
                          : 'text-amber-700 dark:text-amber-300 font-semibold'
                      }
                    >
                      {!m.hasErpCredentials
                        ? 'Primer ingreso'
                        : m.mustRotateErpCredential
                          ? 'Rotación pendiente'
                          : 'Asignada'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setRotatingUserId(m.userId);
                        setRotatePassword(generateErpPassword());
                      }}
                      className="min-h-[36px] text-[11px] underline text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
                    >
                      Rotar clave
                    </button>
                  </div>
                ),
            },
            {
              key: 'overrides',
              header: 'Overrides',
              cellClassName: 'font-mono text-[11px]',
              render: (m) =>
                m.overrides.length > 0
                  ? m.overrides.map((o) => `${o.effect}:${o.permissionCode}`).join(', ')
                  : 'Base',
            },
            {
              key: 'epoch',
              header: 'Epoch',
              hideOnMobile: true,
              cellClassName: 'tabular-nums font-mono',
              render: (m) => m.sessionEpoch,
            },
            {
              key: 'control',
              header: 'Control',
              align: 'right',
              hideOnMobile: true,
              render: (m) => (
                <button
                  type="button"
                  onClick={() => void handleRevokeMember(m)}
                  className={BTN_SECONDARY}
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Revocar</span>
                </button>
              ),
            },
          ]}
        />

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
