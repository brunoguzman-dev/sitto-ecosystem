export default function ErpGateLoading() {
  return (
    <div
      role="status"
      aria-label="Cargando Gate corporativo Sitto ERP"
      className="min-h-screen studio-canvas flex flex-col"
    >
      <div className="sitto-safe-header border-b border-[var(--studio-border)] bg-[var(--studio-rail)]">
        <div className="h-16 px-4 sm:px-8 flex items-center justify-between">
        <div className="h-6 w-28 rounded-[8px] sitto-skeleton" />
        <div className="flex items-center gap-2">
          <div className="h-8 w-20 rounded-[9px] sitto-skeleton" />
          <div className="h-8 w-28 rounded-full sitto-skeleton" />
        </div>
        </div>
      </div>
      <div className="max-w-[1040px] w-full mx-auto px-4 sm:px-8 py-8 sm:py-10 space-y-6 sitto-fade-up">
        <div className="space-y-2.5">
          <div className="h-9 w-72 rounded-[10px] sitto-skeleton" />
          <div className="h-4 w-full max-w-[540px] rounded-[8px] sitto-skeleton" />
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-[0.9fr_1.1fr] gap-5">
          <div className="h-64 rounded-[16px] studio-card p-5 space-y-3">
            <div className="h-5 w-48 rounded-[8px] sitto-skeleton" />
            <div className="h-16 w-full rounded-[12px] sitto-skeleton" />
            <div className="h-16 w-full rounded-[12px] sitto-skeleton" />
          </div>
          <div className="h-64 rounded-[16px] studio-card p-5 space-y-4">
            <div className="h-10 w-full rounded-[12px] sitto-skeleton" />
            <div className="h-11 w-full rounded-[10px] sitto-skeleton" />
            <div className="h-11 w-full rounded-[10px] sitto-skeleton" />
          </div>
        </div>
      </div>
    </div>
  );
}
