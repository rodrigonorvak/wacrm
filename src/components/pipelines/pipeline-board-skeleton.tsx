const COLUMNS = [3, 2, 2, 1, 1, 0];

/** Placeholder with the board's real shape, so nothing jumps when data lands. */
export function PipelineBoardSkeleton({ withToolbar = false }: { withToolbar?: boolean }) {
  return (
    <>
    <div className="space-y-3 lg:hidden" aria-busy="true" aria-label="Carregando funil">
      {withToolbar && (
        <div className="flex gap-2">
          <div className="crm-skeleton h-11 flex-1 rounded-full" />
          <div className="crm-skeleton h-11 w-28 rounded-full" />
        </div>
      )}
      <div className="grid grid-cols-3 gap-2">
        {[0, 1, 2].map((item) => (
          <div key={item} className="crm-skeleton h-[66px] rounded-[22px]" />
        ))}
      </div>
      <div className="crm-skeleton h-12 rounded-full" />
      <div className="space-y-2.5 pt-1 pl-6">
        {COLUMNS.map((_, item) => (
          <div key={item} className="crm-skeleton h-[72px] rounded-[24px]" />
        ))}
      </div>
    </div>
    <div data-pipeline-board className="space-y-6 max-lg:hidden" aria-busy="true" aria-label="Carregando funil">
      {withToolbar && (
        <div className="flex items-center gap-2 rounded-2xl border border-border bg-card p-3">
          <div className="crm-skeleton h-9 w-36 rounded-lg" />
          <div className="crm-skeleton h-9 w-32 rounded-lg" />
          <div className="crm-skeleton h-9 w-40 rounded-lg" />
          <div className="ml-auto hidden gap-2 sm:flex">
            <div className="crm-skeleton h-9 w-28 rounded-lg" />
            <div className="crm-skeleton h-9 w-36 rounded-lg" />
          </div>
        </div>
      )}
      <div className="flex gap-3 overflow-hidden">
        {COLUMNS.map((cards, column) => (
          <div
            key={column}
            className="crm-skeleton-column flex w-[84vw] max-w-[320px] shrink-0 flex-col gap-2 rounded-2xl bg-card/70 p-3 lg:w-auto lg:min-w-[190px] lg:flex-1"
            style={{ animationDelay: `${column * 45}ms` }}
          >
            <div className="flex items-center gap-2 pb-2">
              <div className="crm-skeleton size-2.5 rounded-full" />
              <div className="crm-skeleton h-3.5 w-24 rounded" />
              <div className="crm-skeleton ml-auto h-4 w-6 rounded-md" />
            </div>
            {Array.from({ length: cards }).map((_, card) => (
              <div key={card} className="space-y-2 rounded-xl border border-border bg-background/80 p-3">
                <div className="crm-skeleton h-3.5 w-3/4 rounded" />
                <div className="crm-skeleton h-3 w-1/2 rounded" />
                <div className="flex gap-1.5 pt-1">
                  <div className="crm-skeleton h-4 w-12 rounded-full" />
                  <div className="crm-skeleton h-4 w-16 rounded-full" />
                </div>
              </div>
            ))}
            {cards === 0 && <div className="h-20 rounded-xl border border-dashed border-border" />}
          </div>
        ))}
      </div>
    </div>
    </>
  );
}
