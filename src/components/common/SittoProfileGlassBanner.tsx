'use client';

import React, { useEffect, useState } from 'react';

export function SittoProfileGlassBanner({
  avatarUrl,
  accentColor = '#6E8B14',
  heightClass = 'h-24',
  children,
}: {
  avatarUrl?: string | null;
  accentColor?: string | null;
  heightClass?: string;
  children?: React.ReactNode;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  const cleanAvatar = typeof avatarUrl === 'string' ? avatarUrl.trim() : '';
  const hasPhoto = Boolean(cleanAvatar) && !imgFailed;
  const safeAccent =
    typeof accentColor === 'string' && /^#[0-9a-f]{3,6}$/i.test(accentColor.trim())
      ? accentColor.trim()
      : '#6E8B14';

  return (
    <div
      className={`relative overflow-hidden border-b border-[var(--studio-border)] ${heightClass}`}
      style={{
        background: hasPhoto
          ? 'var(--studio-elevated)'
          : `radial-gradient(circle at 18% 25%, ${safeAccent}44 0%, transparent 62%), radial-gradient(circle at 82% 75%, ${safeAccent}28 0%, transparent 58%), var(--studio-rail)`,
      }}
    >
      {hasPhoto && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={cleanAvatar}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="absolute inset-0 w-full h-full object-cover scale-150 blur-2xl saturate-150 opacity-85 dark:opacity-70 pointer-events-none select-none"
        />
      )}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-b from-white/25 via-white/10 to-white/40 dark:from-black/20 dark:via-black/25 dark:to-black/55 backdrop-blur-xl pointer-events-none"
      />
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-px bg-white/45 dark:bg-white/15 pointer-events-none"
      />
      {children && <div className="relative z-10 h-full">{children}</div>}
    </div>
  );
}
