'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bot,
  ChevronDown,
  Check,
  Handshake,
  MessageSquareText,
  Radio,
  Search,
  Settings2,
  Trophy,
  UsersRound,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { cn } from '@/lib/utils';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

type Agent = {
  id: string;
  name: string;
  role: string;
  description: string | null;
  color: string;
  is_active: boolean;
  position: number;
};

type AgentEvent = {
  id: string;
  agent_id: string | null;
  kind: 'reply' | 'decision' | 'handoff' | 'stage_move' | 'sale';
  summary: string;
  created_at: string;
  contact: { name: string | null; phone: string | null } | null;
};

type Conversation = {
  id: string;
  status: string;
  last_message_text: string | null;
  last_message_at: string | null;
  ai_reply_count: number;
  ai_handoff_summary: string | null;
  contact: { name: string | null; phone: string | null } | null;
};

type Stats = { active: number; replies: number; handoffs: number; sales: number };

const REFRESH_MS = 20_000;
const ACTIVE_WINDOW_MS = 30 * 60 * 1000;

const EVENT_LABEL: Record<AgentEvent['kind'], string> = {
  reply: 'Respondeu',
  decision: 'Decidiu',
  handoff: 'Passou à equipe',
  stage_move: 'Moveu no funil',
  sale: 'Venda',
};

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

function timeAgo(iso: string | null) {
  if (!iso) return '';
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  return new Date(iso).toLocaleDateString('pt-BR');
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

export default function AiMonitorPage() {
  const { accountId } = useAuth();
  const supabase = useMemo(() => createClient(), []);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [events, setEvents] = useState<AgentEvent[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'conversations' | 'decisions'>('conversations');
  const [range, setRange] = useState<'now' | 'day'>('now');
  const [search, setSearch] = useState('');
  const [agentFilter, setAgentFilter] = useState<string>('all');
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  const load = useCallback(async () => {
    if (!accountId) return;
    const today = startOfToday();
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const activeSince = new Date(Date.now() - ACTIVE_WINDOW_MS).toISOString();

    const [agentsRes, eventsRes, convRes, activeRes, repliesRes, handoffRes, salesRes] =
      await Promise.all([
        supabase
          .from('ai_agents')
          .select('id, name, role, description, color, is_active, position')
          .eq('account_id', accountId)
          .order('position'),
        supabase
          .from('ai_agent_events')
          .select('id, agent_id, kind, summary, created_at, contact:contacts(name, phone)')
          .eq('account_id', accountId)
          .gte('created_at', since24h)
          .order('created_at', { ascending: false })
          .limit(100),
        supabase
          .from('conversations')
          .select('id, status, last_message_text, last_message_at, ai_reply_count, ai_handoff_summary, contact:contacts(name, phone)')
          .eq('account_id', accountId)
          .gt('ai_reply_count', 0)
          .gte('last_message_at', since24h)
          .order('last_message_at', { ascending: false })
          .limit(100),
        supabase
          .from('conversations')
          .select('id', { count: 'exact', head: true })
          .eq('account_id', accountId)
          .neq('status', 'closed')
          .gt('ai_reply_count', 0)
          .is('ai_handoff_summary', null)
          .gte('last_message_at', activeSince),
        supabase
          .from('messages')
          .select('id', { count: 'exact', head: true })
          .eq('ai_generated', true)
          .gte('created_at', today),
        supabase
          .from('conversations')
          .select('id', { count: 'exact', head: true })
          .eq('account_id', accountId)
          .not('ai_handoff_summary', 'is', null)
          .gte('updated_at', today),
        supabase
          .from('ai_agent_events')
          .select('id', { count: 'exact', head: true })
          .eq('account_id', accountId)
          .eq('kind', 'sale')
          .gte('created_at', today),
      ]);

    setAgents((agentsRes.data ?? []) as Agent[]);
    setEvents((eventsRes.data ?? []) as unknown as AgentEvent[]);
    setConversations((convRes.data ?? []) as unknown as Conversation[]);
    setStats({
      active: activeRes.count ?? 0,
      replies: repliesRes.count ?? 0,
      handoffs: handoffRes.count ?? 0,
      sales: salesRes.count ?? 0,
    });
    setUpdatedAt(new Date());
    setLoading(false);
  }, [accountId, supabase]);

  useEffect(() => {
    // Initial load and polling; state updates happen after the awaited fetch.
    const first = window.setTimeout(() => void load(), 0);
    const timer = window.setInterval(() => void load(), REFRESH_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [load]);

  const eventsTodayByAgent = useMemo(() => {
    const today = startOfToday();
    const counts = new Map<string, number>();
    for (const event of events) {
      if (event.agent_id && event.created_at >= today) {
        counts.set(event.agent_id, (counts.get(event.agent_id) ?? 0) + 1);
      }
    }
    return counts;
  }, [events]);

  const term = search.trim().toLowerCase();
  const matches = (contact: { name: string | null; phone: string | null } | null) =>
    !term ||
    (contact?.name ?? '').toLowerCase().includes(term) ||
    (contact?.phone ?? '').includes(term.replace(/\D/g, '') || '\u0000');

  const refreshedAt = updatedAt?.getTime() ?? 0;
  const visibleConversations = conversations.filter((conversation) => {
    if (range === 'now') {
      const recent =
        conversation.last_message_at &&
        refreshedAt - new Date(conversation.last_message_at).getTime() < ACTIVE_WINDOW_MS;
      if (!recent || conversation.status === 'closed') return false;
    }
    return matches(conversation.contact);
  });

  const visibleEvents = events.filter(
    (event) =>
      (agentFilter === 'all' || event.agent_id === agentFilter) && matches(event.contact),
  );

  const activeAgents = agents.filter((agent) => agent.is_active).length;
  const agentById = new Map(agents.map((agent) => [agent.id, agent]));

  const kpis = [
    { label: 'Atendendo agora', value: stats?.active, hint: 'conversas com a IA nos últimos 30 min', icon: UsersRound },
    { label: 'Respostas da IA hoje', value: stats?.replies, hint: 'mensagens escritas pelos agentes', icon: MessageSquareText },
    { label: 'Passados à equipe', value: stats?.handoffs, hint: 'hoje, encaminhados a um atendente', icon: Handshake },
    { label: 'Vendas pela IA hoje', value: stats?.sales, hint: 'fechamentos registrados pelos agentes', icon: Trophy },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Monitor de IA</h1>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-emerald-600 uppercase">
              <span className="relative flex size-1.5">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-500 opacity-70" />
                <span className="relative inline-flex size-1.5 rounded-full bg-emerald-500" />
              </span>
              Ao vivo
            </span>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            O que cada agente está fazendo agora: quem está atendendo, o que decidiu e quem passou para a equipe.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          {updatedAt && <span>Atualizado {timeAgo(updatedAt.toISOString())}</span>}
          <Link
            href="/agents"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted"
          >
            <Settings2 className="size-4" />
            Configurar agentes
          </Link>
        </div>
      </div>

      <div className="crm-stagger grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map(({ label, value, hint, icon: Icon }) => (
          <div key={label} className="dash-panel dash-metric rounded-2xl border border-border bg-card p-4">
            <div className="flex items-start justify-between gap-2">
              <span className="text-sm font-medium text-muted-foreground">{label}</span>
              <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Icon className="size-4" />
              </span>
            </div>
            <p className="mt-2 text-3xl font-bold tracking-tight text-foreground tabular-nums">
              {value === undefined ? '—' : value}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(340px,1fr)]">
        {/* Sala dos agentes */}
        <section className="dash-panel overflow-hidden rounded-2xl border border-border bg-card">
          <header className="flex items-center justify-between gap-2 border-b border-border px-5 py-3.5">
            <div>
              <h2 className="text-sm font-semibold text-foreground">Sala dos agentes</h2>
              <p className="text-xs text-muted-foreground">
                {activeAgents} de {agents.length} ligados
              </p>
            </div>
            <Radio className="size-4 text-muted-foreground" />
          </header>
          <div className="monitor-floor relative p-4 sm:p-6">
            {loading ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {Array.from({ length: 7 }).map((_, i) => (
                  <div key={i} className="crm-skeleton h-36 rounded-2xl" />
                ))}
              </div>
            ) : agents.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 py-16 text-center">
                <Bot className="size-8 text-muted-foreground" />
                <p className="text-sm font-medium text-foreground">Nenhum agente nesta conta ainda</p>
                <p className="max-w-sm text-xs text-muted-foreground">
                  Os agentes aparecem aqui assim que forem criados em Agentes de IA.
                </p>
              </div>
            ) : (
              <div className="crm-stagger grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {agents.map((agent) => {
                  const todayCount = eventsTodayByAgent.get(agent.id) ?? 0;
                  return (
                    <div
                      key={agent.id}
                      className={cn(
                        'monitor-desk group relative flex flex-col items-center rounded-2xl border bg-background/70 px-3 pt-4 pb-3 text-center backdrop-blur-sm transition-all duration-300',
                        agent.is_active
                          ? 'border-border hover:-translate-y-1 hover:shadow-lg'
                          : 'border-dashed border-border/80 opacity-70 hover:opacity-100',
                      )}
                      style={{ ['--desk' as string]: agent.color }}
                    >
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-6 top-0 h-[3px] rounded-b-full"
                        style={{ backgroundColor: agent.color }}
                      />
                      <div className="relative">
                        <span
                          className={cn(
                            'flex size-12 items-center justify-center rounded-full text-sm font-bold text-white shadow-md',
                            agent.is_active && 'monitor-breathe',
                          )}
                          style={{ backgroundColor: agent.color }}
                        >
                          {initials(agent.name)}
                        </span>
                        <span
                          className={cn(
                            'absolute -right-0.5 -bottom-0.5 size-3.5 rounded-full border-2 border-card',
                            agent.is_active ? 'bg-emerald-500' : 'bg-slate-400',
                          )}
                          title={agent.is_active ? 'Ligado' : 'Desligado'}
                        />
                      </div>
                      <p className="mt-2.5 text-sm font-semibold text-foreground">{agent.name}</p>
                      <p className="mt-0.5 line-clamp-2 min-h-8 text-[11px] leading-4 text-muted-foreground">
                        {agent.description}
                      </p>
                      <div className="mt-2.5 flex w-full items-center justify-between rounded-lg bg-muted/70 px-2 py-1 text-[11px]">
                        <span className={agent.is_active ? 'font-medium text-emerald-600' : 'text-muted-foreground'}>
                          {agent.is_active ? 'Trabalhando' : 'Em pausa'}
                        </span>
                        <span className="text-muted-foreground tabular-nums">{todayCount} hoje</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Atendimentos e decisões */}
        <section className="dash-panel flex min-h-[460px] flex-col overflow-hidden rounded-2xl border border-border bg-card">
          <div className="flex items-center gap-1 border-b border-border px-3 pt-2">
            {([
              ['conversations', 'Atendimentos', visibleConversations.length],
              ['decisions', 'Decisões', visibleEvents.length],
            ] as const).map(([value, label, count]) => (
              <button
                key={value}
                type="button"
                onClick={() => setTab(value)}
                className={cn(
                  '-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors',
                  tab === value
                    ? 'border-primary text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                {label}
                <span className="rounded-md bg-muted px-1.5 text-[11px] text-muted-foreground tabular-nums">{count}</span>
              </button>
            ))}
          </div>

          <div className="space-y-2.5 border-b border-border p-3">
            <div className="flex flex-wrap items-center gap-2">
              {tab === 'conversations' ? (
                <div className="inline-flex items-center rounded-full border border-border bg-muted/60 p-0.5">
                  {([
                    ['now', 'Ativos agora'],
                    ['day', 'Últimas 24 h'],
                  ] as const).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setRange(value)}
                      className={cn(
                        'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                        range === value ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              ) : (
                <DropdownMenu>
                  <DropdownMenuTrigger className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted data-[popup-open]:bg-muted">
                    <Bot className="size-3.5 text-muted-foreground" />
                    {agentFilter === 'all' ? 'Todos os agentes' : agentById.get(agentFilter)?.name}
                    <ChevronDown className="size-3.5 text-muted-foreground" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-52 p-1.5">
                    <DropdownMenuItem onClick={() => setAgentFilter('all')} className="cursor-pointer gap-2">
                      <span className="flex-1">Todos os agentes</span>
                      {agentFilter === 'all' && <Check className="size-4 text-primary" />}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    {agents.map((agent) => (
                      <DropdownMenuItem key={agent.id} onClick={() => setAgentFilter(agent.id)} className="cursor-pointer gap-2">
                        <span className="size-2 rounded-full" style={{ backgroundColor: agent.color }} />
                        <span className="flex-1">{agent.name}</span>
                        {agentFilter === agent.id && <Check className="size-4 text-primary" />}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
            <label className="relative block">
              <span className="sr-only">Buscar por nome ou telefone</span>
              <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar por nome ou telefone"
                className="w-full rounded-lg border border-border bg-background py-2 pr-3 pl-9 text-sm text-foreground outline-none focus:border-primary/50 focus:ring-2 focus:ring-primary/15"
              />
            </label>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {tab === 'conversations' ? (
              visibleConversations.length === 0 ? (
                <EmptyState
                  title={range === 'now' ? 'Ninguém sendo atendido pela IA agora' : 'Nenhum atendimento da IA nas últimas 24 h'}
                  body="Quando um agente responder um lead, a conversa aparece aqui na hora."
                />
              ) : (
                <ul className="divide-y divide-border">
                  {visibleConversations.map((conversation) => (
                    <li key={conversation.id}>
                      <Link
                        href={`/inbox?conversation=${conversation.id}`}
                        className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-muted/60"
                      >
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                          {initials(conversation.contact?.name || '?')}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center justify-between gap-2">
                            <span className="truncate text-sm font-medium text-foreground">
                              {conversation.contact?.name || conversation.contact?.phone || 'Contato'}
                            </span>
                            <span className="shrink-0 text-[11px] text-muted-foreground">
                              {timeAgo(conversation.last_message_at)}
                            </span>
                          </span>
                          <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                            {conversation.last_message_text || 'Sem mensagens'}
                          </span>
                          <span className="mt-1.5 flex items-center gap-1.5">
                            <span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                              {conversation.ai_reply_count} respostas da IA
                            </span>
                            {conversation.ai_handoff_summary && (
                              <span className="rounded-md bg-amber-500/12 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">
                                Com a equipe
                              </span>
                            )}
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )
            ) : visibleEvents.length === 0 ? (
              <EmptyState
                title="Nenhuma decisão registrada"
                body="Cada escolha de um agente (mover no funil, passar para a equipe, fechar venda) fica registrada aqui."
              />
            ) : (
              <ul className="divide-y divide-border">
                {visibleEvents.map((event) => {
                  const agent = event.agent_id ? agentById.get(event.agent_id) : undefined;
                  return (
                    <li key={event.id} className="flex items-start gap-3 px-4 py-3">
                      <span
                        className="mt-1 size-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: agent?.color ?? '#94a3b8' }}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium text-foreground">
                            {agent?.name ?? 'Agente'} · <span className="text-muted-foreground">{EVENT_LABEL[event.kind]}</span>
                          </span>
                          <span className="shrink-0 text-[11px] text-muted-foreground">{timeAgo(event.created_at)}</span>
                        </span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">{event.summary}</span>
                        {event.contact?.name && (
                          <span className="mt-1 block text-[11px] text-muted-foreground/80">{event.contact.name}</span>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex h-full min-h-60 flex-col items-center justify-center gap-1.5 px-6 text-center">
      <span className="mb-1 flex size-10 items-center justify-center rounded-full bg-muted">
        <Bot className="size-5 text-muted-foreground" />
      </span>
      <p className="text-sm font-medium text-foreground">{title}</p>
      <p className="max-w-xs text-xs text-muted-foreground">{body}</p>
    </div>
  );
}
