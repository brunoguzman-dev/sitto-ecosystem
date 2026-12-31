import React from 'react';

export function StudioPageSkeleton({
  label = 'Cargando vista',
  withSidebar = false,
}: {
  label?: string;
  withSidebar?: boolean;
}) {
  return (
    <div
      role="status"
      aria-label={label}
      className="min-h-screen studio-canvas flex"
    >
      {withSidebar && (
        <div className="hidden lg:flex w-[256px] shrink-0 border-r border-[var(--studio-border)] bg-[var(--studio-rail)] flex-col p-4 gap-3">
          <div className="h-6 w-36 rounded-[8px] sitto-skeleton" />
          <div className="h-9 w-full rounded-[9px] sitto-skeleton" />
          <div className="h-8 w-full rounded-[8px] sitto-skeleton" />
          <div className="h-8 w-full rounded-[8px] sitto-skeleton" />
          <div className="h-8 w-full rounded-[8px] sitto-skeleton" />
        </div>
      )}
      <div className="flex-1 min-w-0 flex flex-col">
        <div className="border-b border-[var(--studio-border)] bg-[var(--studio-rail)]">
          <div className="h-14 max-w-6xl mx-auto px-4 sm:px-6 flex items-center justify-between gap-3">
            <div className="h-5 w-40 rounded-[8px] sitto-skeleton" />
            <div className="flex gap-2">
              <div className="h-9 w-24 rounded-[9px] sitto-skeleton" />
              <div className="h-9 w-24 rounded-[9px] sitto-skeleton" />
            </div>
          </div>
        </div>
        <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 space-y-5 sitto-fade-up">
          <div className="h-28 rounded-[16px] studio-card p-5 space-y-3">
            <div className="h-6 w-60 rounded-[8px] sitto-skeleton" />
            <div className="h-4 w-full max-w-md rounded-[6px] sitto-skeleton" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="h-32 rounded-[16px] studio-card p-4 space-y-2.5">
              <div className="h-5 w-32 rounded-[6px] sitto-skeleton" />
              <div className="h-4 w-full rounded-[6px] sitto-skeleton" />
            </div>
            <div className="h-32 rounded-[16px] studio-card p-4 space-y-2.5">
              <div className="h-5 w-28 rounded-[6px] sitto-skeleton" />
              <div className="h-4 w-full rounded-[6px] sitto-skeleton" />
            </div>
            <div className="h-32 rounded-[16px] studio-card p-4 space-y-2.5 hidden md:block">
              <div className="h-5 w-36 rounded-[6px] sitto-skeleton" />
              <div className="h-4 w-full rounded-[6px] sitto-skeleton" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
