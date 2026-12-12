'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Mail, X } from 'lucide-react';
import { SittoProfileGlassBanner } from '@/components/common/SittoProfileGlassBanner';
import { SittoUserAvatar } from '@/components/common/SittoUserAvatar';

export interface PublicMemberProfile {
  id: string;
  fullName: string;
  handle?: string | null;
  email?: string | null;
  avatarUrl?: string | null;
  avatarAccent?: string | null;
  displayTitle?: string | null;
  bio?: string | null;
  role?: string | null;
  teamName?: string | null;
  department?: string | null;
  skills?: string[] | null;
}

export function WorkspaceMemberProfileModal({
  member,
  onClose,
}: {
  member: PublicMemberProfile | null;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (!member) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [member, onClose]);

  if (!member || !mounted) return null;

  const copyEmail = async () => {
    if (!member.email) return;
    try {
      await navigator.clipboard.writeText(member.email);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard no disponible */
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[105] flex items-end justify-center bg-black/50 p-3 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={`Perfil de ${member.fullName}`}
      onClick={onClose}
    >
      <div
        className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative">
          <SittoProfileGlassBanner
            avatarUrl={member.avatarUrl ?? undefined}
            accentColor={member.avatarAccent ?? undefined}
            heightClass="h-24"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar perfil"
            className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-black/30 text-white"
          >
            <X className="h-4 w-4" />
          </button>
          <div className="absolute -bottom-8 left-4">
            <SittoUserAvatar
              name={member.fullName}
              avatarUrl={member.avatarUrl ?? undefined}
              accentColor={member.avatarAccent ?? undefined}
              size="xl"
            />
          </div>
        </div>
        <div className="space-y-3 px-4 pb-5 pt-10">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-[var(--studio-ink)]">{member.fullName}</h2>
            <p className="text-sm text-[var(--studio-muted)]">
              {member.handle ? <span className="font-mono">@{member.handle.replace(/^@/, '')}</span> : null}
              {member.displayTitle ? <span> · {member.displayTitle}</span> : null}
            </p>
          </div>
          {member.role ? (
            <span className="inline-block rounded-full border border-[var(--studio-border)] px-2.5 py-0.5 text-xs font-medium text-[var(--studio-body)]">
              {member.role}
            </span>
          ) : null}
          <p className="text-sm text-[var(--studio-body)]">{member.bio?.trim() || 'Sin biografía pública'}</p>
          {(member.teamName || member.department) && (
            <p className="text-xs text-[var(--studio-muted)]">
              {[member.teamName, member.department].filter(Boolean).join(' · ')}
            </p>
          )}
          <div className="flex items-center gap-2 rounded-xl border border-[var(--studio-border)] px-3 py-2 text-sm">
            <Mail className="h-4 w-4 shrink-0 text-[var(--studio-muted)]" />
            {member.email ? (
              <>
                <span className="min-w-0 flex-1 truncate text-[var(--studio-body)]">{member.email}</span>
                <button
                  type="button"
                  onClick={copyEmail}
                  aria-label="Copiar correo"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--studio-muted)] hover:bg-[var(--studio-elevated)]"
                >
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                </button>
              </>
            ) : (
              <span className="text-[var(--studio-muted)]">Correo oculto por privacidad</span>
            )}
          </div>
          {member.skills && member.skills.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {member.skills.map((s) => (
                <span
                  key={s}
                  className="rounded-full bg-[var(--studio-elevated)] px-2 py-0.5 text-xs text-[var(--studio-body)]"
                >
                  {s}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
