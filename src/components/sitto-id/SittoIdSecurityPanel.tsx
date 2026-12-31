'use client';

import React, { useState } from 'react';
import QRCode from 'qrcode';
import {
  CheckCircle2,
  Copy,
  KeyRound,
  Laptop,
  Lock,
  Mail,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import type { SittoIdOverviewDto } from '@/iam/sitto-id-domain';
import { sittoIdFetch } from '@/lib/sitto-id-client';
import {
  FIELD_INPUT_CLS,
  FIELD_LABEL_CLS,
  formatIsoDateTime,
  SittoIdFeedbackBanner,
} from './SittoIdUiHelpers';

const SECURITY_EVENT_LABELS: Record<string, string> = {
  REGISTER: 'Registro de cuenta Sitto ID',
  LOGIN_SUCCESS: 'Inicio de sesión',
  LOGIN_FAILED: 'Intento de acceso fallido',
  ACCOUNT_LOCKED: 'Bloqueo preventivo temporal',
  OAUTH_GOOGLE_REGISTER: 'Registro con Google',
  OAUTH_GOOGLE_LOGIN: 'Acceso con Google',
  OAUTH_LINKED: 'Cuenta vinculada',
  OAUTH_UNLINKED: 'Cuenta desvinculada',
  LOGOUT_GLOBAL: 'Cierre de sesiones',
  MFA_ENABLED: 'Verificación 2FA activada',
  MFA_DISABLED: 'Verificación 2FA desactivada',
  MFA_VERIFIED: 'Verificación 2FA completada',
  MFA_RECOVERY_USED: 'Uso de código de respaldo 2FA',
  PASSWORD_CHANGED: 'Contraseña actualizada',
  PASSWORD_RESET: 'Contraseña restablecida',
  EMAIL_VERIFIED: 'Correo electrónico verificado',
  PROFILE_UPDATED: 'Perfil actualizado',
  PROFILE_AVATAR_UPDATED: 'Foto de perfil actualizada',
  PROFILE_AVATAR_REMOVED: 'Foto de perfil eliminada',
  CONSENT_UPDATED: 'Preferencias de privacidad actualizadas',
  DATA_EXPORTED: 'Exportación de datos personales',
  ACCOUNT_STATUS_CHANGED: 'Cambio de estado de cuenta',
};

function formatSecurityEventLabel(eventType: string): string {
  return SECURITY_EVENT_LABELS[eventType] ?? 'Actividad de cuenta';
}

function parseDeviceAndBrowser(userAgent: string | null): {
  device: string;
  browser: string;
} {
  const ua = (userAgent ?? '').trim();
  if (!ua) {
    return { device: 'Dispositivo web', browser: 'Navegador Sitto' };
  }

  let device = 'Computadora';
  if (/iPhone/i.test(ua)) device = 'iPhone';
  else if (/iPad/i.test(ua)) device = 'iPad';
  else if (/Android/i.test(ua)) device = 'Android';
  else if (/Macintosh|Mac OS X/i.test(ua)) device = 'Mac';
  else if (/Windows/i.test(ua)) device = 'Windows';
  else if (/Linux/i.test(ua)) device = 'Linux';

  let browser = 'Navegador web';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  return { device, browser };
}

export function SittoIdSecurityPanel({
  overview,
  onReload,
}: {
  overview: SittoIdOverviewDto;
  onReload: () => Promise<void>;
}) {
  const { account, sessions, recentSecurityEvents } = overview;

  const hasPassword = account.hasPassword !== false;

  const [feedback, setFeedback] = useState<{ tipo: 'ok' | 'err'; texto: string } | null>(
    null
  );

  // MFA TOTP state
  const [enrollingMfa, setEnrollingMfa] = useState(false);
  const [enrollData, setEnrollData] = useState<{
    secretBase32: string;
    otpauthUri: string;
    qrDataUrl: string;
  } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [disablePwd, setDisablePwd] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [mfaBusy, setMfaBusy] = useState(false);

  // Cambio de contraseña
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [revokeOthersOnChange, setRevokeOthersOnChange] = useState(true);
  const [pwdBusy, setPwdBusy] = useState(false);

  // Verificación email
  const [verifyTokenSent, setVerifyTokenSent] = useState<string | null>(null);
  const [verifyTokenInput, setVerifyTokenInput] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);

  const handleStartMfaEnroll = async () => {
    setFeedback(null);
    setEnrollingMfa(true);
    try {
      const res = await sittoIdFetch<{
        secretBase32: string;
        otpauthUri: string;
      }>('/api/v1/iam/id/security/mfa', {
        method: 'POST',
        body: JSON.stringify({ action: 'enroll' }),
      });
      const qrDataUrl = await QRCode.toDataURL(res.data.otpauthUri, {
        width: 176,
        margin: 1,
      });
      setEnrollData({
        secretBase32: res.data.secretBase32,
        otpauthUri: res.data.otpauthUri,
        qrDataUrl,
      });
      setRecoveryCodes(null);
    } catch (err) {
      setFeedback({
        tipo: 'err',
        texto: err instanceof Error ? err.message : 'No se pudo iniciar enrolamiento TOTP.',
      });
    } finally {
      setEnrollingMfa(false);
    }
  };

  const handleConfirmMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setMfaBusy(true);
    try {
      const res = await sittoIdFetch<{
        mfaEnabled: boolean;
        recoveryCodes: string[];
      }>('/api/v1/iam/id/security/mfa', {
        method: 'POST',
        body: JSON.stringify({ action: 'confirm', code: totpCode }),
      });
      setRecoveryCodes(res.data.recoveryCodes ?? []);
      setEnrollData(null);
      setTotpCode('');
      await onReload();
      setFeedback({
        tipo: 'ok',
        texto:
          '2FA TOTP activado correctamente. Guardá tus 10 códigos de respaldo en un lugar seguro.',
      });
      emitSittoToast({
        nivel: 'success',
        titulo: '2FA TOTP activado',
        mensaje: 'Guardá tus códigos de respaldo.',
      });
    } catch (err) {
      setFeedback({
        tipo: 'err',
        texto: err instanceof Error ? err.message : 'Código TOTP inválido.',
      });
    } finally {
      setMfaBusy(false);
    }
  };

  const handleDisableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setMfaBusy(true);
    try {
      await sittoIdFetch('/api/v1/iam/id/security/mfa', {
        method: 'POST',
        body: JSON.stringify({
          action: 'disable',
          currentPassword: disablePwd,
          code: disableCode,
        }),
      });
      setDisablePwd('');
      setDisableCode('');
      setRecoveryCodes(null);
      await onReload();
      setFeedback({
        tipo: 'ok',
        texto: 'Segundo factor TOTP desactivado.',
      });
      emitSittoToast({ nivel: 'info', titulo: '2FA TOTP desactivado' });
    } catch (err) {
      setFeedback({
        tipo: 'err',
        texto: err instanceof Error ? err.message : 'No se pudo desactivar el MFA.',
      });
    } finally {
      setMfaBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setPwdBusy(true);
    try {
      const res = await sittoIdFetch<{ revokedOtherSessions: number }>(
        '/api/v1/iam/id/security/password',
        {
          method: 'POST',
          body: JSON.stringify({
            currentPassword,
            newPassword,
            revokeOtherSessions: revokeOthersOnChange,
          }),
        }
      );
      setCurrentPassword('');
      setNewPassword('');
      await onReload();
      setFeedback({
        tipo: 'ok',
        texto: `Contraseña actualizada.${
          res.data.revokedOtherSessions > 0
            ? ` Se cerraron ${res.data.revokedOtherSessions} sesión(es) previa(s).`
            : ''
        }`,
      });
      emitSittoToast({ nivel: 'success', titulo: 'Contraseña actualizada' });
    } catch (err) {
      setFeedback({
        tipo: 'err',
        texto: err instanceof Error ? err.message : 'No se pudo cambiar la contraseña.',
      });
    } finally {
      setPwdBusy(false);
    }
  };

  const handleRequestEmailVerify = async () => {
    setFeedback(null);
    setEmailBusy(true);
    try {
      const res = await sittoIdFetch<{ ok: boolean; devVerifyToken?: string }>(
        '/api/v1/iam/id/recovery',
        {
          method: 'POST',
          body: JSON.stringify({ action: 'request-email-verify' }),
        }
      );
      if (res.data.devVerifyToken) {
        setVerifyTokenSent(res.data.devVerifyToken);
        setVerifyTokenInput(res.data.devVerifyToken);
      }
      setFeedback({
        tipo: 'ok',
        texto: res.data.devVerifyToken
          ? 'Token de verificación generado (entorno local).'
          : 'Código de verificación emitido para tu correo registrado.',
      });
    } catch (err) {
      setFeedback({
        tipo: 'err',
        texto: err instanceof Error ? err.message : 'No se pudo emitir verificación.',
      });
    } finally {
      setEmailBusy(false);
    }
  };

  const handleConfirmEmailVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setEmailBusy(true);
    try {
      await sittoIdFetch('/api/v1/iam/id/recovery', {
        method: 'POST',
        body: JSON.stringify({
          action: 'confirm-email-verify',
          token: verifyTokenInput,
        }),
      });
      setVerifyTokenInput('');
      setVerifyTokenSent(null);
      await onReload();
      setFeedback({
        tipo: 'ok',
        texto: 'Correo electrónico confirmado correctamente.',
      });
      emitSittoToast({ nivel: 'success', titulo: 'Correo verificado' });
    } catch (err) {
      setFeedback({
        tipo: 'err',
        texto: err instanceof Error ? err.message : 'Token de correo inválido.',
      });
    } finally {
      setEmailBusy(false);
    }
  };

  const handleRevokeSession = async (sessionId?: string, revokeOthers = false) => {
    setFeedback(null);
    try {
      const sp = new URLSearchParams();
      if (revokeOthers) sp.set('revokeOthers', 'true');
      else if (sessionId) sp.set('sessionId', sessionId);
      await sittoIdFetch(`/api/v1/iam/account/sessions?${sp.toString()}`, {
        method: 'DELETE',
      });
      await onReload();
      setFeedback({
        tipo: 'ok',
        texto: revokeOthers ? 'Otras sesiones cerradas.' : 'Sesión revocada.',
      });
      emitSittoToast({
        nivel: 'info',
        titulo: revokeOthers ? 'Otras sesiones cerradas' : 'Sesión revocada',
      });
    } catch (err) {
      setFeedback({
        tipo: 'err',
        texto: err instanceof Error ? err.message : 'No se pudo revocar la sesión.',
      });
    }
  };

  return (
    <div className="space-y-5 max-w-5xl mx-auto">
      <div>
        <h1 className="text-[22px] font-bold tracking-[-0.03em] text-[var(--studio-ink)]">
          Seguridad, Autenticación 2FA y Sesiones
        </h1>
        <p className="text-[13px] text-[var(--studio-muted)]">
          Administrá tu segundo factor TOTP (RFC 6238), contraseña, verificación de correo y sesiones web activas entre aplicaciones Sitto.
        </p>
      </div>

      <SittoIdFeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* MFA TOTP */}
        <section className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
              <span>Autenticación en dos pasos (TOTP)</span>
            </h2>
            <span
              className={`px-2.5 py-0.5 rounded-[7px] border text-[11px] font-semibold ${
                account.mfaEnabled
                  ? 'border-[#6E8B14]/40 bg-[#B4D927]/15 text-[#495F08] dark:text-[#CBE766]'
                  : 'border-amber-500/40 bg-amber-500/10 text-[#B45309] dark:text-amber-300'
              }`}
            >
              {account.mfaEnabled ? 'Activo' : 'Inactivo'}
            </span>
          </div>

          {!account.mfaEnabled && !enrollData && (
            <div className="space-y-3">
              <p className="text-[12.5px] text-[var(--studio-body)] leading-relaxed">
                Protegé tu Sitto ID con códigos temporales de 6 dígitos compatibles con cualquier app TOTP estándar.
              </p>
              <button
                type="button"
                disabled={enrollingMfa}
                onClick={() => void handleStartMfaEnroll()}
                className="min-h-[40px] px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-semibold cursor-pointer disabled:opacity-60"
              >
                {enrollingMfa ? 'Generando clave...' : 'Configurar MFA TOTP'}
              </button>
            </div>
          )}

          {enrollData && (
            <form onSubmit={handleConfirmMfa} className="space-y-3.5">
              <div className="flex flex-wrap items-center gap-4 p-3 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={enrollData.qrDataUrl}
                  alt="QR TOTP Sitto ID"
                  className="w-36 h-36 rounded-[8px] border border-[var(--studio-border)] bg-white p-1"
                />
                <div className="space-y-2 flex-1 min-w-[180px]">
                  <p className="text-[12px] font-semibold text-[var(--studio-ink)]">
                    Escaneá el código o copiá la clave manual:
                  </p>
                  <div className="flex items-center gap-1.5">
                    <code className="flex-1 px-2.5 py-1.5 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] font-mono text-[11px] text-[var(--studio-ink)] break-all">
                      {enrollData.secretBase32}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(enrollData.secretBase32);
                        setFeedback({ tipo: 'ok', texto: 'Clave Base32 copiada.' });
                      }}
                      className="p-2 rounded-[7px] border border-[var(--studio-border)] hover:border-[#6E8B14] cursor-pointer"
                      aria-label="Copiar clave Base32"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              <div>
                <label htmlFor="id-mfa-confirm-code" className={FIELD_LABEL_CLS}>
                  Código de 6 dígitos de tu app autenticadora
                </label>
                <input
                  id="id-mfa-confirm-code"
                  type="text"
                  inputMode="numeric"
                  required
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="000000"
                  className={`${FIELD_INPUT_CLS} font-mono tracking-widest`}
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={mfaBusy}
                  className="min-h-[40px] px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-semibold cursor-pointer disabled:opacity-60"
                >
                  {mfaBusy ? 'Verificando...' : 'Confirmar y activar 2FA'}
                </button>
                <button
                  type="button"
                  onClick={() => setEnrollData(null)}
                  className="min-h-[40px] px-3.5 py-2 rounded-[10px] border border-[var(--studio-border)] text-[12.5px] font-semibold text-[var(--studio-body)] cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </form>
          )}

          {recoveryCodes && recoveryCodes.length > 0 && (
            <div className="rounded-[12px] border border-[#6E8B14]/45 bg-[#B4D927]/12 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[12.5px] font-bold text-[var(--studio-ink)]">
                  Códigos de respaldo (un solo uso)
                </p>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(recoveryCodes.join('\n'));
                    setFeedback({ tipo: 'ok', texto: 'Códigos de respaldo copiados.' });
                  }}
                  className="px-2 py-1 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[11px] font-semibold cursor-pointer"
                >
                  Copiar todos
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5 font-mono text-[11.5px] text-[var(--studio-ink)]">
                {recoveryCodes.map((code) => (
                  <span
                    key={code}
                    className="px-2 py-1 rounded-[6px] bg-[var(--studio-surface)] border border-[var(--studio-border)]"
                  >
                    {code}
                  </span>
                ))}
              </div>
            </div>
          )}

          {account.mfaEnabled && !enrollData && (
            <form
              onSubmit={handleDisableMfa}
              className="space-y-3 pt-2 border-t border-[var(--studio-border)]"
            >
              <p className="text-[12px] text-[var(--studio-muted)] flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 text-[#B45309]" aria-hidden="true" />
                <span>Desactivar 2FA requiere tu contraseña y un código TOTP o de respaldo:</span>
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="password"
                  required
                  value={disablePwd}
                  onChange={(e) => setDisablePwd(e.target.value)}
                  placeholder="Contraseña actual"
                  aria-label="Contraseña actual para desactivar MFA"
                  className={FIELD_INPUT_CLS}
                />
                <input
                  type="text"
                  required
                  value={disableCode}
                  onChange={(e) => setDisableCode(e.target.value)}
                  placeholder="Código TOTP o respaldo"
                  aria-label="Código TOTP o de respaldo"
                  className={`${FIELD_INPUT_CLS} font-mono`}
                />
              </div>
              <button
                type="submit"
                disabled={mfaBusy}
                className="min-h-[40px] px-3.5 py-2 rounded-[10px] border border-rose-500/40 bg-rose-500/10 text-[#B42318] dark:text-rose-300 text-[12px] font-semibold cursor-pointer"
              >
                {mfaBusy ? 'Desactivando...' : 'Desactivar MFA TOTP'}
              </button>
            </form>
          )}
        </section>

        {/* Contraseña y Verificación de Correo */}
        <div className="space-y-4">
          <form
            onSubmit={handleChangePassword}
            className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-3.5"
          >
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
              <span>
                {hasPassword
                  ? 'Cambiar contraseña (mínimo 10 caracteres)'
                  : 'Crear contraseña de Centro ID (mínimo 10 caracteres)'}
              </span>
            </h2>

            {!hasPassword && (
              <p className="rounded-[10px] border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[12px] text-[var(--studio-ink)] leading-relaxed">
                Iniciaste sesión con Google y todavía no definiste una contraseña en Sitto ID. Es obligatoria para ingresar al Portal ERP y CRM.
              </p>
            )}

            {hasPassword && (
              <div>
                <label htmlFor="id-pwd-curr" className={FIELD_LABEL_CLS}>
                  Contraseña actual
                </label>
                <input
                  id="id-pwd-curr"
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className={FIELD_INPUT_CLS}
                />
              </div>
            )}

            <div>
              <label htmlFor="id-pwd-next" className={FIELD_LABEL_CLS}>
                {hasPassword ? 'Nueva contraseña segura' : 'Definir contraseña segura'}
              </label>
              <input
                id="id-pwd-next"
                type="password"
                required
                minLength={10}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className={FIELD_INPUT_CLS}
              />
            </div>

            <label className="flex items-center gap-2 text-[12px] text-[var(--studio-body)] cursor-pointer">
              <input
                type="checkbox"
                checked={revokeOthersOnChange}
                onChange={(e) => setRevokeOthersOnChange(e.target.checked)}
                className="w-4 h-4 accent-[#6E8B14]"
              />
              <span>Cerrar automáticamente las demás sesiones abiertas</span>
            </label>

            <button
              type="submit"
              disabled={pwdBusy}
              className="min-h-[40px] px-4 py-2 rounded-[10px] bg-[#243016] hover:bg-[#1B2410] border border-[#364720] text-[#EBF1DC] text-[12.5px] font-semibold cursor-pointer disabled:opacity-60"
            >
              {pwdBusy
                ? 'Guardando...'
                : hasPassword
                  ? 'Actualizar contraseña'
                  : 'Crear contraseña'}
            </button>
          </form>

          <section className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[15.5px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
                <Mail className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
                <span>Verificación de correo titular</span>
              </h2>
              {account.isEmailVerified ? (
                <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#495F08] dark:text-[#CBE766]">
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Verificado</span>
                </span>
              ) : (
                <span className="text-[11.5px] font-semibold text-[#B45309] dark:text-amber-300">
                  Pendiente
                </span>
              )}
            </div>

            <p className="text-[12.5px] text-[var(--studio-muted)]">
              Correo principal: <strong className="text-[var(--studio-ink)]">{account.email}</strong>
            </p>

            {!account.isEmailVerified && (
              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={emailBusy}
                  onClick={() => void handleRequestEmailVerify()}
                  className="min-h-[40px] px-3.5 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-ink)] cursor-pointer"
                >
                  Generar token de verificación
                </button>
                {verifyTokenSent && (
                  <p className="text-[11px] font-mono text-[var(--studio-muted)]">
                    Token local emitido: {verifyTokenSent}
                  </p>
                )}
                <form onSubmit={handleConfirmEmailVerify} className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    required
                    value={verifyTokenInput}
                    onChange={(e) => setVerifyTokenInput(e.target.value)}
                    placeholder="Pegar token EMV-..."
                    aria-label="Token de verificación de correo"
                    className={`${FIELD_INPUT_CLS} flex-1 font-mono`}
                  />
                  <button
                    type="submit"
                    disabled={emailBusy}
                    className="min-h-[40px] px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12px] font-semibold cursor-pointer"
                  >
                    Confirmar
                  </button>
                </form>
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Sesiones activas + Auditoría */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[15.5px] font-semibold text-[var(--studio-ink)] flex items-center gap-2">
              <Laptop className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
              <span className="tabular-nums">Sesiones únicas Sitto ID ({sessions.length})</span>
            </h2>
            {sessions.length > 1 && (
              <button
                type="button"
                onClick={() => void handleRevokeSession(undefined, true)}
                className="min-h-[40px] sm:min-h-[36px] px-3 py-1.5 rounded-[9px] border border-rose-500/40 bg-rose-500/10 text-[#B42318] dark:text-rose-300 text-[12px] font-semibold cursor-pointer"
              >
                Cerrar otras sesiones
              </button>
            )}
          </div>

          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {sessions.map((s) => {
              const { device, browser } = parseDeviceAndBrowser(s.userAgent);
              return (
                <div
                  key={s.sessionId}
                  className="p-3 rounded-[11px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-[13px] font-medium text-[var(--studio-ink)] truncate">
                      {device} · {browser}
                      {s.isCurrent && (
                        <span className="ml-2 px-1.5 py-0.5 rounded-[5px] bg-[#B4D927]/20 text-[#495F08] dark:text-[#CBE766] text-[10px] font-semibold">
                          Actual
                        </span>
                      )}
                    </p>
                    <p className="text-[11px] text-[var(--studio-muted)] tabular-nums truncate">
                      Iniciada: {formatIsoDateTime(s.createdAt)}
                    </p>
                  </div>
                  {!s.isCurrent && (
                    <button
                      type="button"
                      onClick={() => void handleRevokeSession(s.sessionId)}
                      className="min-h-[40px] px-3 py-1.5 rounded-[8px] border border-[var(--studio-border)] hover:border-rose-500 text-[12px] font-medium text-[var(--studio-body)] hover:text-[#B42318] dark:hover:text-rose-300 inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Revocar</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        <section className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[15.5px] font-semibold text-[var(--studio-ink)] flex items-center gap-2">
              <Lock className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
              <span>Bitácora de identidad</span>
            </h2>
            <span className="text-[11px] text-[var(--studio-muted)] tabular-nums">
              Últimos 10
            </span>
          </div>
          <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
            {recentSecurityEvents.slice(0, 10).map((ev) => (
              <div
                key={ev.eventId}
                className="px-3 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] flex items-center justify-between gap-2 text-[11.5px]"
              >
                <p className="font-medium text-[var(--studio-ink)] truncate">
                  {formatSecurityEventLabel(ev.eventType)}
                </p>
                <span className="text-[11px] text-[var(--studio-muted)] tabular-nums shrink-0">
                  {formatIsoDateTime(ev.createdAt)}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
