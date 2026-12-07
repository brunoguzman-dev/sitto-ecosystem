export default function WorkspacesLoading() {
  return (
    <div
      role="status"
      aria-label="Cargando Sitto Workspaces"
      className="min-h-screen studio-canvas flex"
    >
      <div className="hidden lg:flex w-[56px] shrink-0 border-r border-[var(--studio-border)] bg-[var(--studio-rail)] flex-col items-center py-4 gap-3">
        <div className="w-8 h-8 rounded-[9px] sitto-skeleton" />
        <div className="w-8 h-8 rounded-[9px] sitto-skeleton" />
      </div>
      <div className="hidden lg:flex w-[240px] shrink-0 border-r border-[var(--studio-border)] bg-[var(--studio-rail)] flex-col p-4 gap-3">
        <div className="h-6 w-36 rounded-[8px] sitto-skeleton" />
        <div className="h-9 w-full rounded-[9px] sitto-skeleton" />
        <div className="h-9 w-full rounded-[9px] sitto-skeleton" />
        <div className="h-9 w-full rounded-[9px] sitto-skeleton" />
      </div>
      <div className="flex-1 min-w-0 flex flex-col">
        <div className="sitto-safe-header border-b border-[var(--studio-border)] bg-[var(--studio-rail)]">
          <div className="h-14 px-4 sm:px-6 flex items-center justify-between">
          <div className="h-5 w-48 rounded-[8px] sitto-skeleton" />
          <div className="h-8 w-28 rounded-[9px] sitto-skeleton" />
          </div>
        </div>
        <div className="max-w-[1380px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5 sitto-fade-up">
          <div className="h-32 rounded-[16px] studio-card p-5 space-y-3">
            <div className="h-6 w-64 rounded-[8px] sitto-skeleton" />
            <div className="h-4 w-full max-w-[460px] rounded-[8px] sitto-skeleton" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="h-36 rounded-[16px] studio-card p-5 space-y-3">
              <div className="h-4 w-28 rounded-[6px] sitto-skeleton" />
              <div className="h-7 w-40 rounded-[8px] sitto-skeleton" />
            </div>
            <div className="h-36 rounded-[16px] studio-card p-5 space-y-3">
              <div className="h-4 w-32 rounded-[6px] sitto-skeleton" />
              <div className="h-7 w-36 rounded-[8px] sitto-skeleton" />
            </div>
            <div className="h-36 rounded-[16px] studio-card p-5 space-y-3 hidden lg:block">
              <div className="h-4 w-24 rounded-[6px] sitto-skeleton" />
              <div className="h-7 w-32 rounded-[8px] sitto-skeleton" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
