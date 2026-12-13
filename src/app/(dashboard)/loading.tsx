export default function DashboardLoading() {
  return (
    <div className="flex min-h-48 items-center justify-center">
      <div className="flex flex-col items-center gap-3">
        <div className="crm-loader" aria-hidden="true" />
        <p className="animate-pulse text-sm text-muted-foreground">Carregando...</p>
      </div>
    </div>
  );
}
