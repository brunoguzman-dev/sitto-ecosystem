'use client';

import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Images, X } from 'lucide-react';
import { type ConnectMediaDto } from '@/modules/connect/connect-domain';

export interface ConnectSpaceGalleryProps {
  media: ConnectMediaDto[];
  title: string;
}

export function ConnectSpaceGallery({ media, title }: ConnectSpaceGalleryProps) {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const count = media.length;

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxOpen(false);
      } else if (e.key === 'ArrowRight' && count > 1) {
        setActiveIndex((prev) => (prev + 1) % count);
      } else if (e.key === 'ArrowLeft' && count > 1) {
        setActiveIndex((prev) => (prev - 1 + count) % count);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxOpen, count]);

  if (count === 0) return null;

  const openAt = (index: number) => {
    setActiveIndex(Math.max(0, Math.min(index, count - 1)));
    setLightboxOpen(true);
  };

  return (
    <>
      <section
        aria-label={`Galería de fotos de ${title}`}
        className="relative max-h-[380px] overflow-hidden rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)]"
      >
        {count >= 3 ? (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-1.5 h-[240px] sm:h-[320px] md:h-[380px]">
            <button
              type="button"
              onClick={() => openAt(0)}
              aria-label={`Ampliar foto principal de ${title}`}
              className="md:col-span-8 h-full w-full overflow-hidden group cursor-pointer focus-visible:outline-none"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={media[0].publicUrl}
                alt={media[0].altText || title}
                className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
              />
            </button>
            <div className="hidden md:grid md:col-span-4 grid-rows-2 gap-1.5 h-full">
              {media.slice(1, 3).map((item, idx) => (
                <button
                  key={item.mediaId}
                  type="button"
                  onClick={() => openAt(idx + 1)}
                  aria-label={`Ampliar foto ${idx + 2} de ${title}`}
                  className="h-full w-full overflow-hidden group cursor-pointer focus-visible:outline-none"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.publicUrl}
                    alt={item.altText || `${title} — foto ${idx + 2}`}
                    className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                  />
                </button>
              ))}
            </div>
          </div>
        ) : count === 2 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 h-[240px] sm:h-[320px]">
            {media.map((item, idx) => (
              <button
                key={item.mediaId}
                type="button"
                onClick={() => openAt(idx)}
                aria-label={`Ampliar foto ${idx + 1} de ${title}`}
                className="h-full w-full overflow-hidden group cursor-pointer focus-visible:outline-none"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={item.publicUrl}
                  alt={item.altText || `${title} — foto ${idx + 1}`}
                  className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                />
              </button>
            ))}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => openAt(0)}
            aria-label={`Ampliar foto de ${title}`}
            className="block w-full aspect-[16/9] max-h-[380px] overflow-hidden group cursor-pointer focus-visible:outline-none"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={media[0].publicUrl}
              alt={media[0].altText || title}
              className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
            />
          </button>
        )}

        <button
          type="button"
          onClick={() => openAt(0)}
          className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-lg border border-[var(--studio-border-strong)] bg-[var(--studio-surface)] hover:border-[#6E8B14] px-3 py-1.5 text-xs font-semibold text-[var(--studio-ink)] shadow-md transition-colors cursor-pointer"
        >
          <Images className="w-3.5 h-3.5 text-[#495F08] dark:text-[#B4D927]" />
          <span className="tabular-nums">Ver fotos ({count})</span>
        </button>
      </section>

      {lightboxOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Visor de fotos: ${title}`}
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex flex-col justify-between p-4 sm:p-6"
          onClick={() => setLightboxOpen(false)}
        >
          <div
            className="flex items-center justify-between gap-3 text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-w-0">
              <p className="text-sm font-semibold truncate">{title}</p>
              <p className="text-xs text-zinc-400 tabular-nums">
                Foto {activeIndex + 1} de {count}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setLightboxOpen(false)}
              aria-label="Cerrar visor de fotos"
              className="h-9 w-9 rounded-lg border border-white/15 bg-zinc-900/90 hover:bg-zinc-800 text-white inline-flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div
            className="relative flex-1 flex items-center justify-center my-4 min-h-0"
            onClick={(e) => e.stopPropagation()}
          >
            {count > 1 && (
              <button
                type="button"
                onClick={() => setActiveIndex((prev) => (prev - 1 + count) % count)}
                aria-label="Foto anterior"
                className="absolute left-2 sm:left-4 z-10 h-10 w-10 rounded-full border border-white/15 bg-zinc-900/85 hover:bg-zinc-800 text-white inline-flex items-center justify-center cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}

            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={media[activeIndex]?.publicUrl ?? media[0].publicUrl}
              alt={media[activeIndex]?.altText || title}
              className="max-h-[70vh] max-w-full rounded-xl object-contain"
            />

            {count > 1 && (
              <button
                type="button"
                onClick={() => setActiveIndex((prev) => (prev + 1) % count)}
                aria-label="Foto siguiente"
                className="absolute right-2 sm:right-4 z-10 h-10 w-10 rounded-full border border-white/15 bg-zinc-900/85 hover:bg-zinc-800 text-white inline-flex items-center justify-center cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </div>

          {count > 1 && (
            <div
              className="flex items-center justify-center gap-2 overflow-x-auto py-1"
              onClick={(e) => e.stopPropagation()}
            >
              {media.map((item, idx) => (
                <button
                  key={item.mediaId}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  aria-label={`Ir a foto ${idx + 1}`}
                  className={`w-16 h-11 rounded-lg overflow-hidden border shrink-0 transition-opacity cursor-pointer ${
                    idx === activeIndex
                      ? 'border-[#B4D927] opacity-100'
                      : 'border-white/20 opacity-60 hover:opacity-100'
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.publicUrl}
                    alt={item.altText || `${title} — miniatura ${idx + 1}`}
                    className="w-full h-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}
