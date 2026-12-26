/**
 * Loading state with the app's real frame (menu, top bar, content), so the
 * first paint already looks like the CRM and nothing jumps when it loads.
 */
export function AppShellSkeleton() {
  return (
    <div className="flex h-screen overflow-hidden bg-background max-lg:h-dvh" aria-busy="true" aria-label="Carregando">
      <aside className="crm-sidebar hidden h-full w-60 shrink-0 flex-col gap-2 px-4 py-5 lg:flex">
        <div className="mb-5 h-7 w-28 rounded-md bg-white/25" />
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
          <div key={i} className="crm-shell-pulse flex items-center gap-3 px-2 py-2" style={{ animationDelay: `${i * 60}ms` }}>
            <div className="size-4 rounded bg-white/30" />
            <div className="h-3 rounded bg-white/25" style={{ width: `${55 + ((i * 17) % 35)}%` }} />
          </div>
        ))}
      </aside>
      <div className="flex flex-1 flex-col overflow-hidden">
        <div className="flex h-16 shrink-0 items-center justify-between px-4 lg:h-14 lg:border-b lg:border-border lg:bg-card lg:px-5">
          <div className="crm-skeleton h-6 w-40 rounded-lg lg:h-4 lg:w-28" />
          <div className="crm-skeleton size-9 rounded-full" />
        </div>
        <div className="app-canvas flex-1 space-y-4 p-4 sm:p-6">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((i) => <div key={i} className="crm-skeleton h-28 rounded-2xl" />)}
          </div>
          <div className="crm-skeleton h-72 rounded-2xl" />
        </div>
      </div>
    </div>
  );
}
