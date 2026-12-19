'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ArrowRight, Check, Clock, Loader2, X } from 'lucide-react';
import { toast } from 'sonner';

import { useAdminAccess } from '@/components/admin/admin-access';
import { money } from '@/components/admin/ads-table';
import { Skeleton } from '@/components/dashboard/skeleton';
import { Button } from '@/components/ui/button';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { Textarea } from '@/components/ui/textarea';
import type { Agendamento, Decisao } from '@/lib/ads-mcp/actions';
import { cn } from '@/lib/utils';

const URL = '/api/platform-admin/ads/agendamentos';
const ACTION: Record<Agendamento['ferramenta'], string> = {
  pausar: 'Pausar',
  retomar: 'Ativar',
  alterar_orcamento: 'Alterar orçamento',
  publicar_campanha: 'Criar campanha pausada',
};
const LEVEL: Record<string, string> = { campanha: 'Campanha', conjunto: 'Conjunto', anuncio: 'Anúncio' };
const STATUS: Record<Agendamento['status'], [label: string, tone: string]> = {
  aguardando_aprovacao: ['Esperando você', 'text-primary'],
  pendente: ['Programado', 'text-foreground'],
  executando: ['Executando', 'text-foreground'],
  feito: ['Feito', 'text-emerald-600'],
  falhou: ['Falhou', 'text-destructive'],
  cancelado: ['Cancelado', 'text-muted-foreground'],
  recusado: ['Recusado', 'text-muted-foreground'],
  expirado: ['Expirou sem aprovação', 'text-muted-foreground'],
};
const DONE: Record<Decisao, string> = {
  aprovar: 'Aprovado. O servidor executa no horário.',
  recusar: 'Pedido recusado.',
  cancelar: 'Agendamento cancelado.',
};

interface Pedidos {
  abertos: Agendamento[];
  encerrados: Agendamento[];
}

const when = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  }).format(new Date(iso));

const numberOf = (value: unknown) => (typeof value === 'number' ? value : null);

/** Before and after, in the words of the screen. */
function change(item: Agendamento): [before: string | null, after: string] {
  const now = item.contexto;
  const price = (cents: number) => money(cents / 100, now?.moeda ?? 'BRL');
  if (item.ferramenta === 'alterar_orcamento') {
    const daily = now && 'orcamento_diario_centavos' in now ? now.orcamento_diario_centavos : null;
    const total = now && 'orcamento_vitalicio_centavos' in now ? now.orcamento_vitalicio_centavos : null;
    const before = daily ?? total ?? null;
    const unit = daily ? ' por dia' : total ? ' no total' : '';
    const after = numberOf(item.parametros.valor_centavos) ?? 0;
    const percent = before ? Math.round((after / before - 1) * 100) : null;
    return [
      before ? price(before) : null,
      `${price(after)}${unit}${percent ? ` (${percent > 0 ? '+' : ''}${percent}%)` : ''}`,
    ];
  }
  if (item.ferramenta === 'publicar_campanha') {
    const value = numberOf(item.parametros.orcamento_centavos) ?? 0;
    return [null, `${price(value)} ${item.parametros.tipo_orcamento === 'vitalicio' ? 'no total' : 'por dia'}`];
  }
  const status = now && 'status' in now ? now.status : null;
  return [status ?? null, item.ferramenta === 'pausar' ? 'pausada' : 'ativa, volta a gastar'];
}

export function AdsApprovals() {
  const { isOwner } = useAdminAccess();
  if (!isOwner) {
    return (
      <p className="dash-panel px-5 py-10 text-center text-sm text-muted-foreground">
        Só o dono aprova os agendamentos.
      </p>
    );
  }
  return <OwnerApprovals />;
}

function OwnerApprovals() {
  const [data, setData] = useState<Pedidos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const response = await fetch(URL, { cache: 'no-store' }).catch(() => null);
    const body = await response?.json().catch(() => null);
    if (response?.ok && body) {
      setData(body as Pedidos);
      setError(null);
    } else {
      setError(body?.error ?? 'Não foi possível carregar os pedidos.');
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- first load
    void load();
    const refresh = () => {
      if (document.visibilityState === 'visible') void load();
    };
    const timer = setInterval(refresh, 30_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [load]);

  const decide = async (item: Agendamento, decisao: Decisao, nota = '') => {
    setBusy(item.id);
    try {
      const response = await fetch(URL, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id, decisao, nota }),
      }).catch(() => null);
      const body = await response?.json().catch(() => null);
      if (response?.ok) toast.success(DONE[decisao]);
      else toast.error(body?.error ?? 'Não foi possível concluir. Tente de novo.');
      await load();
    } finally {
      setBusy(null);
    }
  };

  if (!data) {
    return error ? (
      <div className="dash-panel px-5 py-10 text-center text-sm text-muted-foreground">
        <p>{error}</p>
        <Button variant="outline" className="mt-4" onClick={() => void load()}>
          Tentar de novo
        </Button>
      </div>
    ) : (
      <div className="space-y-3">
        <Skeleton className="h-44 w-full" />
        <Skeleton className="h-44 w-full" />
      </div>
    );
  }

  const waiting = data.abertos.filter((item) => item.status === 'aguardando_aprovacao');
  const scheduled = data.abertos.filter((item) => item.status !== 'aguardando_aprovacao');

  return (
    <div className="space-y-6">
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Group title="Esperando você" count={waiting.length}>
        {waiting.length === 0 ? (
          <p className="dash-panel px-5 py-10 text-center text-sm text-muted-foreground">
            Tudo em dia. Os agendamentos pedidos pelo seu agente aparecem aqui e só rodam com o seu ok.
          </p>
        ) : (
          waiting.map((item) => (
            <Card key={item.id} item={item}>
              <Decision busy={busy !== null} working={busy === item.id} onDecide={(...args) => decide(item, ...args)} />
            </Card>
          ))
        )}
      </Group>
      {scheduled.length > 0 && (
        <Group title="Programados" count={scheduled.length}>
          {scheduled.map((item) => (
            <Card key={item.id} item={item}>
              {item.status === 'pendente' && (
                <Button
                  variant="outline"
                  className="mt-4 max-lg:h-11 max-lg:w-full"
                  disabled={busy !== null}
                  onClick={async () => {
                    const ok = await confirmAction({
                      title: 'Cancelar este agendamento?',
                      description: 'Ele não vai rodar no horário marcado.',
                      confirmLabel: 'Cancelar agendamento',
                      cancelLabel: 'Voltar',
                    });
                    if (ok) await decide(item, 'cancelar');
                  }}
                >
                  Cancelar agendamento
                </Button>
              )}
            </Card>
          ))}
        </Group>
      )}
      {data.encerrados.length > 0 && (
        <Group title="Encerrados">
          {data.encerrados.map((item) => (
            <Card key={item.id} item={item} />
          ))}
        </Group>
      )}
    </div>
  );
}

function Group({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-sm font-medium text-muted-foreground">
        {title}
        {count ? <span className="ml-1.5 tabular-nums text-foreground">{count}</span> : null}
      </h2>
      <div className="grid gap-3 xl:grid-cols-2">{children}</div>
    </section>
  );
}

function Card({ item, children }: { item: Agendamento; children?: ReactNode }) {
  const now = item.contexto;
  const [before, after] = change(item);
  const [label, tone] = STATUS[item.status];
  const level = LEVEL[String(item.parametros.nivel ?? 'campanha')];
  return (
    <article className="dash-panel flex flex-col p-5">
      <div className="flex items-start justify-between gap-3">
        <h3 className="font-medium text-foreground">{ACTION[item.ferramenta]}</h3>
        <span className={cn('shrink-0 text-xs font-medium', tone)}>{label}</span>
      </div>
      <p className="mt-1 text-sm break-words text-foreground">{now?.nome ?? String(item.parametros.id ?? '')}</p>
      <p className="text-xs text-muted-foreground">
        {level} · {now?.conta_nome ?? 'conta não informada'}
      </p>
      <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm tabular-nums">
        {before && (
          <>
            <span className="text-muted-foreground">{before}</span>
            <ArrowRight aria-label="para" className="size-4 text-muted-foreground" />
          </>
        )}
        <span className="font-medium text-foreground">{after}</span>
      </p>
      <p className="mt-2 flex items-center gap-1.5 text-sm text-muted-foreground">
        <Clock className="size-4 shrink-0" /> {when(item.executar_em)} (Brasília)
      </p>
      {item.motivo && <p className="mt-3 text-sm break-words text-muted-foreground">Motivo: {item.motivo}</p>}
      {item.ferramenta === 'publicar_campanha' && (
        <details className="mt-3 text-sm text-muted-foreground">
          <summary className="cursor-pointer py-1 text-foreground">Ver tudo que será criado</summary>
          <pre className="mt-2 max-h-72 overflow-auto rounded-xl bg-field p-3 text-xs whitespace-pre-wrap break-words">
            {JSON.stringify(item.parametros, null, 2)}
          </pre>
        </details>
      )}
      {item.erro && <p className="mt-3 text-sm break-words text-destructive">{item.erro}</p>}
      {item.observacao && (
        <p className="mt-3 text-sm break-words text-muted-foreground">Sua observação: {item.observacao}</p>
      )}
      {children}
    </article>
  );
}

function Decision({
  busy,
  working,
  onDecide,
}: {
  busy: boolean;
  working: boolean;
  onDecide: (decisao: Decisao, nota?: string) => Promise<void>;
}) {
  const [refusing, setRefusing] = useState(false);
  const [note, setNote] = useState('');
  if (refusing) {
    return (
      <div className="mt-4 space-y-3">
        <Textarea
          autoFocus
          aria-label="Motivo da recusa"
          placeholder="Por que recusar? O agente lê isto. Opcional."
          maxLength={500}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
        <div className="flex gap-2">
          <Button variant="ghost" className="max-lg:h-11 max-lg:flex-1" disabled={busy} onClick={() => setRefusing(false)}>
            Voltar
          </Button>
          <Button
            variant="destructive"
            className="max-lg:h-11 max-lg:flex-1"
            disabled={busy}
            onClick={() => void onDecide('recusar', note)}
          >
            {working && <Loader2 className="animate-spin" />} Recusar pedido
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="mt-4 flex gap-2">
      <Button className="max-lg:h-11 max-lg:flex-1" disabled={busy} onClick={() => void onDecide('aprovar')}>
        {working ? <Loader2 className="animate-spin" /> : <Check />} Aprovar
      </Button>
      <Button variant="outline" className="max-lg:h-11 max-lg:flex-1" disabled={busy} onClick={() => setRefusing(true)}>
        <X /> Recusar
      </Button>
    </div>
  );
}
