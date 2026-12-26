"use client";

import { useState } from "react";
import { ArrowRight, ChevronRight, List, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export interface FlowTemplateOption {
  slug: string;
  name: string;
  description: string;
}

type Line =
  | { from: "client" | "bot" | "note"; text: string }
  | { from: "options"; items: string[]; picked: number }
  | { from: "list"; label: string };

/** Short version of what each template does, as the customer sees it. */
const CHATS: Record<string, Line[]> = {
  welcome_menu: [
    { from: "client", text: "Oi" },
    { from: "bot", text: "Olá! Boas-vindas ao atendimento. Você já é cliente ou está chegando agora?" },
    { from: "options", items: ["Já sou cliente", "Novo cliente"], picked: 1 },
    { from: "client", text: "Novo cliente" },
    { from: "note", text: "Conversa passada para a equipe" },
  ],
  faq_bot: [
    { from: "client", text: "Tenho uma dúvida" },
    { from: "bot", text: "Como posso ajudar?" },
    { from: "list", label: "Ver assuntos" },
    { from: "client", text: "Horários de atendimento" },
    { from: "bot", text: "Atendemos de segunda a sexta, das 9h às 18h." },
  ],
  lead_capture: [
    { from: "client", text: "Olá, vi o anúncio" },
    { from: "bot", text: "Qual é o seu nome?" },
    { from: "client", text: "Marina" },
    { from: "bot", text: "Obrigado, Marina! Qual é o seu e-mail de trabalho?" },
    { from: "client", text: "marina@exemplo.com" },
    { from: "note", text: "Dados enviados para a equipe" },
  ],
};

/** Instagram has buttons where WhatsApp has a list. */
const INSTAGRAM_FAQ: Line[] = [
  { from: "client", text: "Tenho uma dúvida" },
  { from: "bot", text: "Como posso ajudar?" },
  { from: "options", items: ["Horários", "Preços", "Reembolso"], picked: 0 },
  { from: "client", text: "Horários" },
  { from: "bot", text: "Atendemos de segunda a sexta, das 9h às 18h." },
];

/** Plays the conversation once; changing the template plays the new one. */
export function ChatPreview({ slug, channel = "whatsapp" }: { slug: string; channel?: "whatsapp" | "instagram" }) {
  const instagram = channel === "instagram";
  const lines = instagram && slug === "faq_bot" ? INSTAGRAM_FAQ : CHATS[slug];
  if (!lines) return null;
  return (
    <div key={slug} data-channel={channel} className="flex flex-col justify-end gap-1.5" role="img" aria-label={`Exemplo da conversa no ${instagram ? "Instagram" : "WhatsApp"}`}>
      {lines.map((line, index) => {
        const style = { "--i": index } as React.CSSProperties;
        if (line.from === "note") {
          return <p key={index} style={style} className="chat-step mx-auto mt-2 rounded-lg bg-[#fdf3c8] px-3 py-1.5 text-center text-xs text-[#54450f]">{line.text}</p>;
        }
        if (line.from === "options") {
          return (
            <div key={index} style={style} className={cn("chat-step flex gap-1", instagram ? "flex-wrap gap-1.5" : "w-[82%] flex-col")}>
              {line.items.map((item, i) => (
                <span key={item} style={{ "--i": index } as React.CSSProperties} className={cn("wa-in wa-link px-3 py-2 text-center text-sm font-medium", instagram ? "rounded-full" : "rounded-lg", i === line.picked && "chat-picked")}>{item}</span>
              ))}
            </div>
          );
        }
        if (line.from === "list") {
          return (
            <span key={index} style={style} className="chat-step flex w-[82%] items-center justify-center gap-2 wa-in wa-link rounded-lg px-3 py-2 text-sm font-medium">
              <List className="size-4" aria-hidden /> {line.label}
            </span>
          );
        }
        return (
          <p key={index} style={style} className={cn(
            "chat-step w-fit max-w-[82%] px-3 py-2 text-sm leading-5",
            instagram ? "rounded-2xl" : "rounded-xl",
            // Seen from the customer's phone: what they wrote is on the right.
            line.from === "client" ? "wa-out self-end rounded-tr-sm" : "wa-in rounded-tl-sm",
          )}>{line.text}</p>
        );
      })}
    </div>
  );
}

export function FlowStarter({ channel, templates, canCreate, creating, onUse, onBlank, className }: {
  channel: "whatsapp" | "instagram";
  templates: FlowTemplateOption[];
  canCreate: boolean;
  creating: boolean;
  onUse: (slug: string) => void;
  onBlank: (name: string) => void;
  className?: string;
}) {
  const [active, setActive] = useState<string | null>(null);
  const [name, setName] = useState("");
  const current = active ?? templates[0]?.slug ?? "welcome_menu";

  return (
    <div className={cn("grid overflow-hidden rounded-3xl bg-card lg:grid-cols-[minmax(0,1fr)_minmax(0,400px)]", className)}>
      <div className="flex flex-col p-6 lg:p-9">
        <h2 className="max-w-[18ch] text-3xl leading-[1.1] font-semibold tracking-tight text-foreground max-lg:text-2xl">Escolha como a conversa começa</h2>
        <p className="mt-3 max-w-[46ch] text-[15px] text-muted-foreground">O cliente escreve no {channel === "instagram" ? "Direct" : "WhatsApp"} e o fluxo responde, pergunta e passa para a equipe.</p>
        <ul className="mt-7 -mx-3 space-y-1">
          {templates.map((template) => {
            const selected = template.slug === current;
            return (
              <li key={template.slug}>
                <button
                  type="button"
                  disabled={creating || !canCreate}
                  onMouseEnter={() => setActive(template.slug)}
                  onFocus={() => setActive(template.slug)}
                  onClick={() => onUse(template.slug)}
                  className={cn("group flex w-full items-center gap-4 rounded-2xl px-4 py-3.5 text-left transition-colors disabled:cursor-not-allowed", selected ? "bg-muted" : "hover:bg-muted/60")}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-foreground">{template.name}</span>
                    <span className="mt-0.5 block text-sm leading-5 text-muted-foreground">{template.description}</span>
                  </span>
                  <span className={cn("flex shrink-0 items-center gap-1 text-sm font-semibold text-primary transition-all duration-200", selected ? "opacity-100" : "-translate-x-2 opacity-0 max-lg:translate-x-0 max-lg:opacity-100")}>
                    <span className="max-sm:sr-only">Usar</span> <ChevronRight className="size-4" aria-hidden />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <form
          className="mt-auto pt-8"
          onSubmit={(event) => {
            event.preventDefault();
            if (name.trim()) onBlank(name.trim());
          }}
        >
          <label htmlFor="flow-name" className="text-sm font-medium text-foreground">Ou comece do zero</label>
          <div className="mt-2 flex items-center gap-2">
            <input
              id="flow-name"
              value={name}
              disabled={!canCreate}
              onChange={(event) => setName(event.target.value)}
              placeholder="Nome do fluxo"
              className="h-11 min-w-0 flex-1 rounded-full bg-muted px-5 text-[15px] text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-4 focus-visible:ring-primary/15"
            />
            <button type="submit" aria-label="Criar fluxo em branco" disabled={!name.trim() || creating || !canCreate} className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary text-white transition-all hover:bg-primary-hover disabled:opacity-40">
              {creating ? <Loader2 className="size-5 animate-spin" /> : <ArrowRight className="size-5" />}
            </button>
          </div>
        </form>
      </div>
      <div className={cn(channel === "whatsapp" ? "inbox-chat-surface" : "bg-muted/50", "flex min-h-[440px] flex-col justify-center px-6 py-8 max-lg:order-first max-lg:min-h-[360px]")}>
        <ChatPreview slug={current} channel={channel} />
      </div>
    </div>
  );
}
