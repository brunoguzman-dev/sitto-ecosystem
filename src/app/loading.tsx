export default function SittoHomeLoading() {
  return (
    <div
      role="status"
      aria-label="Cargando Sitto"
      className="min-h-screen studio-canvas flex flex-col"
    >
      <div className="sitto-safe-header border-b border-[var(--studio-border)] bg-[var(--studio-rail)]">
        <div className="h-16 px-5 sm:px-8 flex items-center justify-between">
        <div className="w-24 h-6 rounded-[8px] sitto-skeleton" />
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-full sitto-skeleton" />
          <div className="w-28 h-9 rounded-full sitto-skeleton" />
        </div>
        </div>
      </div>

      <div className="flex-1 max-w-[1200px] w-full mx-auto px-5 sm:px-8 py-12 space-y-8 sitto-fade-up">
        <div className="max-w-[760px] space-y-4">
          <div className="h-10 sm:h-12 w-full max-w-[620px] rounded-[12px] sitto-skeleton" />
          <div className="h-5 w-full max-w-[540px] rounded-[8px] sitto-skeleton" />
          <div className="flex flex-wrap gap-3 pt-1">
            <div className="h-11 w-44 rounded-full sitto-skeleton" />
            <div className="h-11 w-52 rounded-full sitto-skeleton" />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="h-44 rounded-[18px] studio-card p-6 space-y-3">
            <div className="w-9 h-9 rounded-[10px] sitto-skeleton" />
            <div className="w-48 h-5 rounded-[8px] sitto-skeleton" />
            <div className="w-full h-4 rounded-[8px] sitto-skeleton" />
          </div>
          <div className="h-44 rounded-[18px] studio-card p-6 space-y-3">
            <div className="w-9 h-9 rounded-[10px] sitto-skeleton" />
            <div className="w-56 h-5 rounded-[8px] sitto-skeleton" />
            <div className="w-full h-4 rounded-[8px] sitto-skeleton" />
          </div>
        </div>
      </div>
    </div>
  );
}
