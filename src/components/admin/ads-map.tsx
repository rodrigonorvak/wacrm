'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { Check, CircleDashed, History, Loader2, Minus, Plus, Search, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';

import type { AccountChange } from '@/app/api/platform-admin/ads/managers/route';
import { useAdminAccess } from '@/components/admin/admin-access';
import styles from '@/components/admin/ads-sphere.module.css';
import { money } from '@/components/admin/ads-table';
import { UserAvatar } from '@/components/admin/user-avatar';
import { Skeleton } from '@/components/dashboard/skeleton';
import { AppSelect } from '@/components/ui/app-select';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { clusters, spendByCurrency, sphereSize, topSpend, type MapAccount } from '@/lib/ads-map';
import { ADS_PERIODS, rangeOf } from '@/lib/ads-period';
import { statusOf } from '@/lib/ads-table';
import type { AccountReport, AdsManager, PlatformAdAccount } from '@/lib/platform-ads';
import { cn } from '@/lib/utils';

const NONE = 'none';
const ZOOMS = [0.8, 1, 1.25];
/** Accounts per request to Meta. */
const BLOCK = 10;

interface Move {
  account: string;
  manager: string | null;
}

const countText = (total: number) => (total === 1 ? '1 conta' : `${total} contas`);

async function readJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: 'no-store', ...init }).catch(() => null);
  const data = await response?.json().catch(() => null);
  if (!response?.ok || !data) throw new Error(data?.error ?? 'Não foi possível concluir. Tente de novo.');
  return data as T;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Não foi possível concluir.');

export function AdsMap() {
  const { isOwner } = useAdminAccess();
  if (!isOwner) {
    return (
      <p className="dash-panel px-5 py-10 text-center text-sm text-muted-foreground">Só o dono distribui as contas.</p>
    );
  }
  return <OwnerMap />;
}

function OwnerMap() {
  const [accounts, setAccounts] = useState<PlatformAdAccount[] | null>(null);
  const [managers, setManagers] = useState<AdsManager[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [period, setPeriod] = useState('7');
  const [reports, setReports] = useState<Record<string, AccountReport>>({});
  const [loading, setLoading] = useState(false);
  const request = useRef(0);

  const [search, setSearch] = useState('');
  const [zoom, setZoom] = useState(1);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [dragging, setDragging] = useState<string | null>(null);
  const [passing, setPassing] = useState<string[] | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await readJson<{ accounts: PlatformAdAccount[]; managers: AdsManager[] }>('/api/platform-admin/ads');
      setAccounts(data.accounts);
      setManagers(data.managers);
      setError(null);
    } catch (failure) {
      setError(messageOf(failure));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- first load
    void load();
  }, [load]);

  // Only the list of accounts matters here: moving one must not read Meta again.
  const ids = accounts?.map((account) => account.id).join(',') ?? '';
  useEffect(() => {
    if (!ids) return;
    const turn = ++request.current;
    const all = ids.split(',');
    const { since, until } = rangeOf(period);
    void (async () => {
      setReports({});
      setLoading(true);
      for (let at = 0; at < all.length; at += BLOCK) {
        const block = all.slice(at, at + BLOCK);
        const query = new URLSearchParams({ level: 'account', since, until, accounts: block.join(',') });
        const found = await readJson<{ accounts: AccountReport[] }>(`/api/platform-admin/ads/report?${query}`)
          .then((data) => data.accounts)
          .catch((failure) => block.map((id) => ({ id, rows: [], error: messageOf(failure), updatedAt: 0 })));
        if (turn !== request.current) return;
        setReports((current) => ({ ...current, ...Object.fromEntries(found.map((report) => [report.id, report])) }));
      }
      setLoading(false);
    })();
  }, [ids, period]);

  const items = useMemo<MapAccount[]>(
    () =>
      (accounts ?? []).map((account) => {
        const report = reports[account.id];
        return {
          ...account,
          spend: report && !report.error ? (report.rows[0]?.spend ?? 0) : null,
          group: statusOf({ status: String(account.status ?? '') }, 'account').group,
        };
      }),
    [accounts, reports],
  );
  const byId = useMemo(() => Object.fromEntries(items.map((item) => [item.id, item])), [items]);
  const top = useMemo(() => topSpend(items), [items]);
  const failed = Object.values(reports).filter((report) => report.error).length;

  const term = search.trim().toLocaleLowerCase('pt-BR');
  const matches = (item: MapAccount) =>
    !term || `${item.name} ${item.company}`.toLocaleLowerCase('pt-BR').includes(term);
  const nameOf = (id: string) => managers.find((manager) => manager.id === id)?.name ?? 'outro gestor';
  const sizeOf = (item: MapAccount) => sphereSize(item.spend, top.get(item.currency) ?? 0, zoom);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // A short hold, so the page still scrolls with a finger over the spheres.
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
  );

  async function apply(moves: Move[], message: string, canUndo: boolean) {
    const target = Object.fromEntries(moves.map((move) => [move.account, move.manager]));
    setAccounts(
      (current) =>
        current?.map((account) => (account.id in target ? { ...account, managerId: target[account.id] } : account)) ??
        null,
    );
    setSelected([]);
    setSelecting(false);
    try {
      const { undo } = await readJson<{ undo: Move[] }>('/api/platform-admin/ads/managers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ moves }),
      });
      toast.success(message, {
        duration: 8000,
        action:
          canUndo && undo.length > 0
            ? { label: 'Desfazer', onClick: () => void apply(undo, 'Mudança desfeita.', false) }
            : undefined,
      });
    } catch (failure) {
      toast.error(messageOf(failure));
      // The server is the truth: shows who really has each account.
      await load();
    }
  }

  function pass(accountIds: string[], manager: string | null) {
    const moving = accountIds.filter((id) => byId[id] && byId[id].managerId !== manager);
    if (moving.length === 0) return;
    const what = moving.length === 1 ? byId[moving[0]].name : countText(moving.length);
    const where = manager ? `com ${nameOf(manager)}` : 'sem gestor';
    void apply(
      moving.map((account) => ({ account, manager })),
      `${what} agora ${moving.length === 1 ? 'está' : 'estão'} ${where}.`,
      true,
    );
  }

  /** Dragging one of the selected accounts takes all of them. */
  const groupOf = (id: string) => (selected.includes(id) ? selected : [id]);

  function drop({ active, over }: DragEndEvent) {
    setDragging(null);
    if (over) pass(groupOf(String(active.id)), over.id === NONE ? null : String(over.id));
  }

  function press(id: string, many: boolean) {
    if (selecting || many) {
      setSelecting(true);
      setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
    } else setPassing([id]);
  }

  if (!accounts) {
    if (!error) return <Skeleton className="h-96 w-full" />;
    return (
      <div className="dash-panel flex flex-wrap items-center gap-3 p-5 text-sm text-red-600" role="alert">
        {error}
        <Button variant="outline" size="sm" onClick={() => void load()}>
          Tentar de novo
        </Button>
      </div>
    );
  }
  if (accounts.length === 0) {
    return (
      <div className="dash-panel px-5 py-10 text-center text-sm text-muted-foreground">
        <p>Conecte um portfólio da Meta para ver as contas aqui.</p>
        <Link href="/admin/anuncios" className="mt-2 inline-block font-medium text-primary hover:underline">
          Ir para Campanhas
        </Link>
      </div>
    );
  }

  const areas: (AdsManager | null)[] = [null, ...managers];
  const known = new Set(managers.map((manager) => manager.id));
  const heldBy = (manager: AdsManager | null) =>
    items.filter((item) => (manager ? item.managerId === manager.id : !item.managerId || !known.has(item.managerId)));
  const found = items.filter(matches).length;

  return (
    <div className={cn('space-y-5 text-foreground', selected.length > 0 && 'pb-24')}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl font-semibold tracking-tight">Mapa de responsabilidades</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Arraste uma conta para o gestor, ou toque nela para escolher.
          </p>
        </div>
        <Button variant="outline" onClick={() => setShowHistory(true)}>
          <History className="mr-1.5 size-4" /> Histórico
        </Button>
      </div>

      <div className="dash-panel flex flex-wrap items-center gap-2 p-3">
        <span className="relative block min-w-0 flex-1 basis-48">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="h-10 bg-background pl-8"
            placeholder="Buscar conta ou empresa"
            aria-label="Buscar conta ou empresa"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </span>
        <div className="w-40 max-sm:flex-1">
          <AppSelect aria-label="Período do gasto" value={period} onChange={setPeriod}>
            {ADS_PERIODS.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </AppSelect>
        </div>
        <div className="flex items-center" role="group" aria-label="Zoom">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Diminuir"
            disabled={zoom === ZOOMS[0]}
            onClick={() => setZoom(ZOOMS[ZOOMS.indexOf(zoom) - 1])}
          >
            <Minus className="size-4" />
          </Button>
          <span className="w-11 text-center text-xs tabular-nums text-muted-foreground">{zoom * 100}%</span>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Aumentar"
            disabled={zoom === ZOOMS[ZOOMS.length - 1]}
            onClick={() => setZoom(ZOOMS[ZOOMS.indexOf(zoom) + 1])}
          >
            <Plus className="size-4" />
          </Button>
        </div>
        <Button
          variant={selecting ? 'default' : 'outline'}
          aria-pressed={selecting}
          onClick={() => {
            setSelecting(!selecting);
            setSelected([]);
          }}
        >
          {selecting ? 'Cancelar seleção' : 'Selecionar várias'}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <Legend color="#0b8a63" label="Ativa" />
        <Legend color="#c2610c" label="Com problema" />
        <Legend color="#64748b" label="Outras" />
        <span>Quanto maior a esfera, maior o gasto.</span>
        {loading && (
          <span className="flex items-center gap-1">
            <Loader2 className="size-3 animate-spin motion-reduce:animate-none" /> Lendo o gasto
          </span>
        )}
        {term && <span role="status">{found === 0 ? 'Nenhuma conta encontrada' : `${countText(found)} na busca`}</span>}
      </div>
      {failed > 0 && !loading && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <TriangleAlert className="size-4 shrink-0 text-amber-600" />
          Sem gasto lido em {countText(failed)}. O motivo aparece em Campanhas.
        </p>
      )}

      <DndContext
        sensors={sensors}
        collisionDetection={pointerWithin}
        onDragStart={({ active }) => setDragging(String(active.id))}
        onDragCancel={() => setDragging(null)}
        onDragEnd={drop}
        // Keyboard and screen readers use the "Passar para" window instead.
        accessibility={{
          screenReaderInstructions: { draggable: '' },
          announcements: {
            onDragStart: () => undefined,
            onDragOver: () => undefined,
            onDragEnd: () => undefined,
            onDragCancel: () => undefined,
          },
        }}
      >
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(21rem,100%),1fr))] gap-4">
          {areas.map((manager) => {
            const held = heldBy(manager);
            const visible = held.filter(matches);
            return (
              <Area key={manager?.id ?? NONE} manager={manager} held={held}>
                {visible.length > 0 &&
                  clusters(visible).map((cluster) => (
                    <div key={cluster.title ?? ''} className="min-w-0">
                      {cluster.title && (
                        <p className="mb-2 truncate text-xs font-medium text-muted-foreground">{cluster.title}</p>
                      )}
                      <ul className="flex flex-wrap items-end gap-x-2 gap-y-3">
                        {cluster.accounts.map((item) => (
                          <li key={item.id}>
                            <Ball
                              item={item}
                              size={sizeOf(item)}
                              waiting={!reports[item.id]}
                              selecting={selecting}
                              selected={selected.includes(item.id)}
                              faded={dragging !== null && groupOf(dragging).includes(item.id)}
                              onPress={press}
                            />
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                {held.length > 0 && visible.length === 0 && (
                  <p className="text-sm text-muted-foreground">Nenhuma conta daqui na busca.</p>
                )}
              </Area>
            );
          })}
        </div>

        <DragOverlay dropAnimation={null}>
          {dragging && byId[dragging] && (
            <div className={cn('relative w-fit', styles.lifted)}>
              <Sphere item={byId[dragging]} size={sizeOf(byId[dragging])} />
              {groupOf(dragging).length > 1 && (
                <span className="absolute -top-1 -right-1 grid size-7 place-items-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
                  {groupOf(dragging).length}
                </span>
              )}
            </div>
          )}
        </DragOverlay>
      </DndContext>

      {managers.length === 0 && <NoManagers />}

      {selected.length > 0 && (
        <div className="fixed inset-x-4 bottom-[calc(1rem+var(--admin-bar,0px)+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-md items-center gap-2 rounded-2xl border border-border bg-popover p-3 text-popover-foreground shadow-lg">
          <span className="flex-1 text-sm font-medium">
            {selected.length === 1 ? '1 selecionada' : `${selected.length} selecionadas`}
          </span>
          <Button variant="ghost" onClick={() => setSelected([])}>
            Limpar
          </Button>
          <Button onClick={() => setPassing(selected)}>Passar para…</Button>
        </div>
      )}

      {passing && (
        <PassDialog
          title={passing.length === 1 ? (byId[passing[0]]?.name ?? 'Conta') : countText(passing.length)}
          current={passing.length === 1 ? (byId[passing[0]]?.managerId ?? null) : undefined}
          managers={managers.filter((manager) => manager.active)}
          onClose={() => setPassing(null)}
          onPick={(manager) => {
            pass(passing, manager);
            setPassing(null);
          }}
        />
      )}
      {showHistory && <HistorySheet onClose={() => setShowHistory(false)} />}
    </div>
  );
}

function NoManagers() {
  return (
    <p className="text-sm text-muted-foreground">
      Ainda não há gestor de tráfego.{' '}
      <Link href="/admin/users" className="font-medium text-primary hover:underline">
        Criar em Usuários
      </Link>
    </p>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="size-2.5 rounded-full" style={{ backgroundColor: color }} />
      {label}
    </span>
  );
}

function Area({
  manager,
  held,
  children,
}: {
  manager: AdsManager | null;
  held: MapAccount[];
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: manager?.id ?? NONE, disabled: manager?.active === false });
  const name = manager?.name ?? 'Sem gestor';
  return (
    <section
      ref={setNodeRef}
      aria-label={name}
      // A crowded area scrolls inside, so the other managers stay in reach while dragging.
      className={cn('dash-panel flex max-h-[30rem] min-h-56 min-w-0 flex-col', isOver && 'ring-2 ring-primary')}
    >
      <header className="dash-panel-header flex items-center gap-3 px-4 py-3">
        {manager ? (
          <UserAvatar name={name} src={manager.photo} size={44} />
        ) : (
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
            <CircleDashed className="size-5" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold">{name}</h3>
          <p className="text-xs text-muted-foreground">
            {countText(held.length)}
            {manager?.active === false && '. Sem acesso a Anúncios: passe para outra pessoa.'}
          </p>
        </div>
        {held.length > 0 && (
          <div className="shrink-0 text-right text-sm font-semibold tabular-nums">
            {spendByCurrency(held).map(({ currency, spend }) => (
              <p key={currency}>{money(spend, currency)}</p>
            ))}
          </div>
        )}
      </header>
      <div className="flex min-h-0 flex-1 flex-wrap content-start gap-x-6 gap-y-4 overflow-y-auto p-4">
        {held.length === 0 && (
          <p className="grid min-h-28 w-full flex-1 basis-full place-items-center self-stretch rounded-xl border border-dashed border-border px-4 text-center text-sm text-muted-foreground">
            {!manager ? 'Todas as contas têm gestor' : manager.active ? 'Solte uma conta aqui' : 'Nenhuma conta'}
          </p>
        )}
        {children}
      </div>
    </section>
  );
}

/** Whole numbers inside the sphere; the exact value is read aloud and adds up in the area total. */
function shortMoney(value: number, currency: string) {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: value >= 10_000 ? 1 : 0,
    notation: value >= 10_000 ? 'compact' : 'standard',
  }).format(value);
}

function Sphere({ item, size, waiting = false }: { item: MapAccount; size: number; waiting?: boolean }) {
  return (
    <span className={cn(styles.sphere, styles[item.group])} style={{ width: size, height: size }}>
      <span className="px-1 text-center text-xs leading-tight font-semibold tabular-nums">
        {item.spend === null ? (waiting ? '…' : 'sem dado') : shortMoney(item.spend, item.currency)}
      </span>
    </span>
  );
}

function Ball({
  item,
  size,
  waiting,
  selecting,
  selected,
  faded,
  onPress,
}: {
  item: MapAccount;
  size: number;
  waiting: boolean;
  selecting: boolean;
  selected: boolean;
  faded: boolean;
  onPress: (id: string, many: boolean) => void;
}) {
  const { setNodeRef, listeners } = useDraggable({ id: item.id });
  const status = statusOf({ status: String(item.status ?? '') }, 'account').label;
  const spend = item.spend === null ? 'gasto não lido' : `gasto ${money(item.spend, item.currency)}`;
  return (
    <button
      ref={setNodeRef}
      type="button"
      {...listeners}
      onClick={(event) => onPress(item.id, event.ctrlKey || event.metaKey || event.shiftKey)}
      aria-label={`${item.name}, ${status}, ${spend}. ${selecting ? 'Selecionar' : 'Passar para outra pessoa'}`}
      aria-pressed={selecting ? selected : undefined}
      title={`${item.name} (${item.company})`}
      style={{ width: Math.max(size, 92) }}
      className={cn(
        styles.ball,
        'flex cursor-grab touch-manipulation flex-col items-center gap-1.5 rounded-xl p-1 select-none focus-visible:outline-2 focus-visible:outline-primary [-webkit-touch-callout:none]',
        faded && 'opacity-30',
      )}
    >
      <span className={cn('relative rounded-full', selected && 'ring-3 ring-primary ring-offset-2 ring-offset-card')}>
        <Sphere item={item} size={size} waiting={waiting} />
        {selected && (
          <span className="absolute top-0 right-0 grid size-6 place-items-center rounded-full bg-primary text-primary-foreground">
            <Check className="size-4" />
          </span>
        )}
      </span>
      <span className="line-clamp-2 w-full text-center text-xs leading-tight font-medium break-words">{item.name}</span>
    </button>
  );
}

function PassDialog({
  title,
  current,
  managers,
  onClose,
  onPick,
}: {
  title: string;
  /** Undefined when several accounts may have different managers. */
  current: string | null | undefined;
  managers: AdsManager[];
  onClose: () => void;
  onPick: (manager: string | null) => void;
}) {
  const options: { id: string | null; name: string; photo: string | null }[] = [
    ...managers,
    { id: null, name: 'Sem gestor', photo: null },
  ];
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Passar para…</DialogTitle>
          <DialogDescription>{title}</DialogDescription>
        </DialogHeader>
        <ul className="-mx-2">
          {options.map((option) => (
            <li key={option.id ?? NONE}>
              <button
                type="button"
                disabled={option.id === current}
                onClick={() => onPick(option.id)}
                className="flex min-h-12 w-full items-center gap-3 rounded-lg px-2 text-left text-sm hover:bg-muted disabled:opacity-60"
              >
                {option.id ? (
                  <UserAvatar name={option.name} src={option.photo} size={32} />
                ) : (
                  <CircleDashed className="mx-1 size-6 text-muted-foreground" />
                )}
                <span className="min-w-0 flex-1 truncate font-medium">{option.name}</span>
                {option.id === current && <span className="text-xs text-muted-foreground">Atual</span>}
              </button>
            </li>
          ))}
        </ul>
        {managers.length === 0 && <NoManagers />}
      </DialogContent>
    </Dialog>
  );
}

function HistorySheet({ onClose }: { onClose: () => void }) {
  const [history, setHistory] = useState<AccountChange[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    readJson<{ history: AccountChange[] }>('/api/platform-admin/ads/managers').then(
      (data) => setHistory(data.history),
      (failure) => setError(messageOf(failure)),
    );
  }, []);

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="overflow-y-auto">
        <SheetHeader>
          <SheetTitle>Histórico</SheetTitle>
          <SheetDescription>As últimas 100 mudanças de responsável.</SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-6">
          {error ? (
            <p className="text-sm text-red-600" role="alert">
              {error}
            </p>
          ) : !history ? (
            <Skeleton className="h-40 w-full" />
          ) : history.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhuma conta mudou de responsável ainda.</p>
          ) : (
            <ol className="divide-y divide-border">
              {history.map((change) => (
                <li key={change.id} className="py-3 text-sm">
                  <p className="font-medium break-words">{change.account}</p>
                  <p className="text-muted-foreground">
                    De {change.from ?? 'Sem gestor'} para {change.to ?? 'Sem gestor'}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {change.by ?? 'Pessoa removida'},{' '}
                    {new Date(change.at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
