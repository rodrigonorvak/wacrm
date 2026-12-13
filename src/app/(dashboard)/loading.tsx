export default function DashboardLoading() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Carregando">
      <div className="crm-skeleton h-8 w-56 rounded-lg" />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <div key={i} className="crm-skeleton h-24 rounded-2xl" />)}
      </div>
      <div className="crm-skeleton h-80 rounded-2xl" />
    </div>
  );
}
