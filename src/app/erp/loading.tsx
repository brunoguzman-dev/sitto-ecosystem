export default function ErpLoading() {
  return (
    <div
      role="status"
      aria-label="Cargando Sitto ERP"
      className="min-h-screen studio-canvas flex"
    >
      <div className="hidden lg:flex w-[56px] shrink-0 border-r border-[var(--studio-border)] bg-[var(--studio-rail)] flex-col items-center py-4 gap-3">
        <div className="w-8 h-8 rounded-[9px] sitto-skeleton" />
        <div className="w-8 h-8 rounded-[9px] sitto-skeleton" />
      </div>
      <div className="hidden lg:flex w-[256px] shrink-0 border-r border-[var(--studio-border)] bg-[var(--studio-rail)] flex-col p-4 gap-2.5">
        <div className="h-6 w-40 rounded-[8px] sitto-skeleton" />
        <div className="h-8 w-full rounded-[8px] sitto-skeleton" />
        <div className="h-8 w-full rounded-[8px] sitto-skeleton" />
        <div className="h-8 w-full rounded-[8px] sitto-skeleton" />
        <div className="h-8 w-full rounded-[8px] sitto-skeleton" />
      </div>
      <div className="flex-1 min-w-0 flex flex-col">
        <div className="sitto-safe-header border-b border-[var(--studio-border)] bg-[var(--studio-rail)]">
          <div className="h-14 px-4 sm:px-6 flex items-center justify-between">
          <div className="h-5 w-44 rounded-[8px] sitto-skeleton" />
          <div className="flex gap-2">
            <div className="h-8 w-28 rounded-[9px] sitto-skeleton" />
            <div className="h-8 w-28 rounded-[9px] sitto-skeleton" />
          </div>
          </div>
        </div>
        <div className="max-w-[1380px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5 sitto-fade-up">
          <div className="h-36 rounded-[16px] studio-card p-6 space-y-3">
            <div className="h-7 w-72 rounded-[8px] sitto-skeleton" />
            <div className="h-4 w-full max-w-[520px] rounded-[8px] sitto-skeleton" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="h-36 rounded-[16px] studio-card p-4 space-y-3">
              <div className="h-5 w-36 rounded-[8px] sitto-skeleton" />
              <div className="h-4 w-full rounded-[6px] sitto-skeleton" />
            </div>
            <div className="h-36 rounded-[16px] studio-card p-4 space-y-3">
              <div className="h-5 w-32 rounded-[8px] sitto-skeleton" />
              <div className="h-4 w-full rounded-[6px] sitto-skeleton" />
            </div>
            <div className="h-36 rounded-[16px] studio-card p-4 space-y-3 hidden md:block">
              <div className="h-5 w-40 rounded-[8px] sitto-skeleton" />
              <div className="h-4 w-full rounded-[6px] sitto-skeleton" />
            </div>
            <div className="h-36 rounded-[16px] studio-card p-4 space-y-3 hidden xl:block">
              <div className="h-5 w-32 rounded-[8px] sitto-skeleton" />
              <div className="h-4 w-full rounded-[6px] sitto-skeleton" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
