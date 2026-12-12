'use client';

import React, { useEffect, useState } from 'react';
import { calcularInicialesNombre } from '@/lib/ops-logic';

export type SittoAvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const SIZE_CLASSES: Record<SittoAvatarSize, string> = {
  xs: 'w-5 h-5 text-[8.5px]',
  sm: 'w-6 h-6 text-[9.5px]',
  md: 'w-7 h-7 text-[10.5px]',
  lg: 'w-9 h-9 text-[11px]',
  xl: 'w-11 h-11 text-[13px]',
};

export function SittoUserAvatar({
  name,
  avatarUrl,
  size = 'md',
  className = '',
  accentColor = '#243016',
  showOnlineDot = false,
  onlineActive = true,
  title,
}: {
  name: string;
  avatarUrl?: string | null;
  size?: SittoAvatarSize;
  className?: string;
  accentColor?: string;
  showOnlineDot?: boolean;
  onlineActive?: boolean;
  title?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  const cleanUrl = typeof avatarUrl === 'string' ? avatarUrl.trim() : '';
  const showImage = Boolean(cleanUrl) && !imgFailed;
  const initials = calcularInicialesNombre(name || 'ST');

  return (
    <span
      title={title ?? name}
      className={`relative inline-flex items-center justify-center rounded-full border border-[#364720]/70 text-[#EBF1DC] font-bold shrink-0 select-none ${SIZE_CLASSES[size]} ${className}`}
      style={{ backgroundColor: showImage ? 'var(--studio-elevated)' : accentColor }}
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={cleanUrl}
          alt={name || 'Foto de perfil'}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full rounded-full object-cover"
        />
      ) : (
        <span>{initials}</span>
      )}
      {showOnlineDot && (
        <span
          className={`w-2 h-2 rounded-full ring-2 ring-[var(--studio-rail)] absolute -bottom-0.5 -right-0.5 ${
            onlineActive ? 'bg-[#6E8B14]' : 'bg-[#F59E0B]'
          }`}
        />
      )}
    </span>
  );
}
