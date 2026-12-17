import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';

/** One plugin's screen: back to the list, whose it is and how it stands. */
export function PluginScreen({
  onBack,
  logo,
  title,
  status,
  action,
  children,
}: {
  onBack: () => void;
  logo: ReactNode;
  title: string;
  status?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div>
      <button
        type="button"
        onClick={onBack}
        className="mb-5 -ml-1 inline-flex items-center gap-1.5 rounded-full px-1 text-sm text-muted-foreground transition-colors hover:text-foreground max-lg:hidden"
      >
        <ArrowLeft className="size-4" /> Plugins
      </button>
      <div className="mb-8 flex flex-wrap items-center gap-4 max-lg:mb-3 max-lg:rounded-[26px] max-lg:bg-card max-lg:p-5">
        <span className="shrink-0">{logo}</span>
        <div className="min-w-0 flex-1 basis-52">
          <h2 className="text-xl font-semibold tracking-tight text-foreground">{title}</h2>
          {status && <p className="mt-0.5 text-sm text-muted-foreground">{status}</p>}
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}
