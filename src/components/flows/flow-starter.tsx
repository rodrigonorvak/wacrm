"use client";

/** "Modelos": ready automations by goal and by trigger, or a blank start. */

import { useState } from "react";
import { CirclePlus, FileText, Link2, Loader2, Megaphone, MessageCircle, MessageSquareReply, MessagesSquare, Plus, Radio, Search, Zap } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { TriggerId } from "@/lib/flows/triggers";
import type { ChannelTriggerId } from "@/lib/flows/types";
import { QUICK_STARTS, type QuickPreset } from "@/lib/flows/quick";
import { cn } from "@/lib/utils";
import { TRIGGERS, triggersOf } from "./triggers";

export interface FlowTemplateOption {
  slug: string;
  name: string;
  description: string;
}

type Goal = "seguidores" | "trafego" | "atendimento";
const GOALS: Record<Goal, string> = {
  seguidores: "Ganhar seguidores",
  trafego: "Levar para um link",
  atendimento: "Atender mais rápido",
};
const TRIGGER_ICON: Record<ChannelTriggerId, typeof MessageCircle> = {
  instagram_comment: MessagesSquare,
  instagram_story_reply: CirclePlus,
  keyword: MessageSquareReply,
  instagram_ad: Megaphone,
  instagram_live_comment: Radio,
  instagram_ref_link: Link2,
  first_inbound_message: MessageCircle,
};

interface Card {
  id: string;
  name: string;
  description: string;
  goal: Goal;
  trigger: TriggerId;
  /** Opens the single form; the others are copied as a ready flow. */
  quick?: QuickPreset;
}

const QUICK: Card[] = [
  { id: "q1", name: "Só recebe quem segue a página", description: "Quem comenta a palavra recebe o material no Direct depois de seguir você.", goal: "seguidores", trigger: "instagram_comment", quick: "follow" },
  { id: "q2", name: "Enviar um link para quem comentar", description: "Responde o comentário na publicação e manda o link no Direct.", goal: "trafego", trigger: "instagram_comment", quick: "link" },
  { id: "q3", name: "Responder quem reage ao story", description: "A pessoa responde ao story e a conversa continua sozinha no Direct.", goal: "trafego", trigger: "instagram_story_reply", quick: "link" },
  { id: "q4", name: "Material por palavra no Direct", description: "A pessoa envia a palavra, segue a página e recebe o arquivo.", goal: "seguidores", trigger: "keyword", quick: "follow" },
];

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function FlowStarter({ channel, templates, canCreate, creating, onUse, onQuick, onBlank, inDialog }: {
  channel: "whatsapp" | "instagram";
  templates: FlowTemplateOption[];
  canCreate: boolean;
  creating: boolean;
  onUse: (slug: string) => void;
  onQuick: (start: TriggerId, preset: QuickPreset) => void;
  /** A flow on the board, with the trigger already chosen or not. */
  onBlank: (trigger?: TriggerId) => void;
  inDialog?: boolean;
}) {
  const [filter, setFilter] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const instagram = channel === "instagram";
  const cards: Card[] = [
    ...(instagram ? QUICK : []),
    ...templates.map((template): Card => ({
      id: template.slug, name: template.name, description: template.description, goal: "atendimento", trigger: "keyword",
    })),
  ];
  const wanted = plain(query.trim());
  const shown = cards.filter((card) =>
    (!filter || card.goal === filter || card.trigger === filter) &&
    (!wanted || plain(`${card.name} ${card.description}`).includes(wanted)));
  const goals = (Object.keys(GOALS) as Goal[]).filter((goal) => cards.some((card) => card.goal === goal));
  const byTrigger = triggersOf(channel).filter((id) => cards.some((card) => card.trigger === id));
  const disabled = creating || !canCreate;

  const item = (id: string | null, label: string) => (
    <button
      key={label} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}
      className={cn("min-h-9 shrink-0 rounded-md px-2.5 py-1.5 text-left text-sm", filter === id ? "bg-[var(--flow-tabs)]" : "hover:bg-[var(--flow-block)]")}
    >
      {label}
    </button>
  );
  const grid = (list: Card[]) => (
    <ul className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
      {list.map((card) => (
        <li key={card.id}>
          <button
            type="button" disabled={disabled}
            onClick={() => (card.quick ? onQuick(card.trigger, card.quick) : onUse(card.id))}
            className="border-input enabled:hover:border-primary flex h-full min-h-48 w-full flex-col rounded-md border p-4 text-left transition-colors disabled:opacity-60"
          >
            <span className="text-lg leading-snug font-semibold text-balance">{card.name}</span>
            <span className="text-muted-foreground mt-1.5 mb-5 text-sm leading-snug">{card.description}</span>
            <span className="text-muted-foreground mt-auto flex items-center gap-1.5 text-[13px]">
              {card.quick ? <Zap className="size-3.5" aria-hidden /> : <FileText className="size-3.5" aria-hidden />}
              {card.quick ? "Automação rápida" : "Fluxo pronto"}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
  const everything = !filter && !wanted;
  const quick = shown.filter((card) => card.quick);
  const rest = shown.filter((card) => !card.quick);

  return (
    <div className={cn("flex flex-col bg-[var(--flow-card)]", inDialog ? "h-[min(760px,88dvh)]" : "min-h-[560px] overflow-hidden rounded-2xl")}>
      <header className={cn("border-border flex h-16 shrink-0 items-center gap-3 border-b px-5", inDialog && "pr-16")}>
        <h2 className="flex-1 text-xl font-semibold">Modelos</h2>
        <DropdownMenu>
          <DropdownMenuTrigger
            disabled={disabled}
            className="border-input hover:border-primary flex h-9 items-center gap-2 rounded-md border px-3 text-sm font-medium transition-colors disabled:opacity-50"
          >
            {creating ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
            Começar do zero
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-[300px] rounded-lg p-1.5">
            <DropdownMenuGroup>
              <DropdownMenuLabel className="text-muted-foreground px-2 py-1.5 text-xs font-normal">Comece com um gatilho</DropdownMenuLabel>
              {triggersOf(channel).map((id) => {
                const Icon = TRIGGER_ICON[id];
                return (
                  <DropdownMenuItem
                    key={id} className="gap-3 py-2.5 text-sm"
                    onClick={() => (instagram && QUICK_STARTS.includes(id) ? onQuick(id, "link") : onBlank(id))}
                  >
                    <Icon className="size-5" strokeWidth={1.6} /> {TRIGGERS[id].name}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel className="text-muted-foreground px-2 py-1.5 text-xs font-normal">Crie do seu jeito</DropdownMenuLabel>
              <DropdownMenuItem onClick={() => onBlank()} className="gap-3 py-2.5 text-sm">
                <FileText className="size-5" strokeWidth={1.6} /> Começar do zero
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pt-4 pb-6">
        <label className="border-input focus-within:border-primary flex h-10 shrink-0 items-center gap-2.5 rounded-md border px-3">
          <Search className="text-muted-foreground size-4" aria-hidden />
          <span className="sr-only">Buscar modelos</span>
          <input
            type="search" value={query} onChange={(event) => setQuery(event.target.value)}
            placeholder={`Buscar modelos do ${instagram ? "Instagram" : "WhatsApp"}…`}
            className="placeholder:text-muted-foreground min-w-0 flex-1 bg-transparent text-sm outline-none"
          />
        </label>
        <div className="mt-6 grid gap-6 lg:grid-cols-[210px_minmax(0,1fr)]">
          <nav aria-label="Filtrar modelos" className="flex flex-col max-lg:-mx-5 max-lg:flex-row max-lg:gap-1 max-lg:overflow-x-auto max-lg:px-5">
            {item(null, "Todos os modelos")}
            <p className="px-2.5 pt-6 pb-2 text-[15px] font-medium max-lg:hidden">Por objetivo</p>
            {goals.map((goal) => item(goal, GOALS[goal]))}
            {byTrigger.length > 1 && (
              <>
                <p className="px-2.5 pt-6 pb-2 text-[15px] font-medium max-lg:hidden">Por gatilho</p>
                {byTrigger.map((id) => item(id, TRIGGERS[id].name))}
              </>
            )}
          </nav>
          <div>
            {shown.length === 0 ? (
              <p className="text-muted-foreground py-14 text-center text-sm">Nenhum modelo com essa busca.</p>
            ) : everything && quick.length > 0 ? (
              <>
                <h3 className="mb-4 text-lg font-semibold">Recomendados</h3>
                {grid(quick)}
                {rest.length > 0 && <><h3 className="mt-8 mb-4 text-lg font-semibold">Mais modelos</h3>{grid(rest)}</>}
              </>
            ) : grid(shown)}
          </div>
        </div>
      </div>
    </div>
  );
}
