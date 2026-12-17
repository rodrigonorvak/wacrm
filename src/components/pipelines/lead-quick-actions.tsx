"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ScheduledMessageDialog } from "@/components/inbox/scheduled-message-dialog";
import type { LucideIcon } from "lucide-react";
import {
  AlarmClock,
  ArrowRight,
  BookOpenText,
  CalendarClock,
  ClipboardList,
  MessageCircle,
  Phone,
  Plus,
  Smartphone,
  SquarePen,
  Tag,
  CircleCheck,
  Trash2,
  X,
  MoreHorizontal,
} from "lucide-react";
import { OPEN_LEAD_ACTIONS_EVENT } from "@/components/layout/mobile-header";
import { useIsMaster } from "@/hooks/use-is-master";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface LeadQuickActionsProps {
  canManageLead: boolean;
  phone: string | null;
  conversationId: string | null;
  contactId: string | null;
  contactName: string | null;
  onAddNote: () => void;
  onScheduleAlert: () => void;
  onChangeStage: () => void;
  onEditInformation: () => void;
  onServiceSteps: () => void;
  onEditLabels: () => void;
  onEditSchedule: () => void;
  onDeleteLead: () => void;
}

type QuickAction = {
  label: string;
  icon: LucideIcon;
  color: string;
  onClick?: () => void;
  href?: string;
  external?: boolean;
  disabled?: boolean;
};

function phoneDigits(phone: string): string {
  return phone.replace(/\D/g, "");
}

export function LeadQuickActions({
  canManageLead,
  phone,
  conversationId,
  contactId,
  contactName,
  onAddNote,
  onScheduleAlert,
  onChangeStage,
  onEditInformation,
  onServiceSteps,
  onEditLabels,
  onEditSchedule,
  onDeleteLead,
}: LeadQuickActionsProps) {
  const tScheduled = useTranslations("ScheduledMessages");
  const router = useRouter();
  const [expanded, setExpanded] = useState(false);
  const [scheduledMessageOpen, setScheduledMessageOpen] = useState(false);
  const isMaster = useIsMaster();
  const [scriptDialogOpen, setScriptDialogOpen] = useState(false);
  // The phone's top bar has a "more" button that opens this same list.
  useEffect(() => {
    const open = () => setExpanded(true);
    window.addEventListener(OPEN_LEAD_ACTIONS_EVENT, open);
    return () => window.removeEventListener(OPEN_LEAD_ACTIONS_EVENT, open);
  }, []);
  const cleanPhone = phone ? phoneDigits(phone) : "";
  const whatsappHref = conversationId
    ? `/inbox?c=${conversationId}`
    : cleanPhone
      ? `https://wa.me/${cleanPhone}`
      : undefined;
  const scriptsInboxHref = conversationId
    ? `/inbox?c=${conversationId}&scripts=1`
    : undefined;

  const actions: QuickAction[] = [
    ...(isMaster
      ? [{ label: "Script", icon: BookOpenText, color: "text-primary", onClick: () => setScriptDialogOpen(true) }]
      : []),
    { label: "Adicionar Nota", icon: MessageCircle, color: "text-blue-600", onClick: onAddNote, disabled: !canManageLead },
    { label: "Agendar Alerta", icon: AlarmClock, color: "text-orange-600", onClick: onScheduleAlert, disabled: !canManageLead },
    { label: tScheduled("title"), icon: CalendarClock, color: "text-blue-600", onClick: () => setScheduledMessageOpen(true), disabled: !contactId },
    { label: "Alterar Estágio", icon: CircleCheck, color: "text-emerald-600", onClick: onChangeStage, disabled: !canManageLead },
    { label: "Editar Informações", icon: SquarePen, color: "text-violet-600", onClick: onEditInformation, disabled: !canManageLead },
    { label: "Etapas de Atendimento", icon: ClipboardList, color: "text-indigo-600", onClick: onServiceSteps },
    { label: "Marcadores", icon: Tag, color: "text-pink-600", onClick: onEditLabels, disabled: !canManageLead },
    { label: "Inserir Data", icon: CalendarClock, color: "text-blue-600", onClick: onEditSchedule, disabled: !canManageLead },
    { label: "Excluir Lead", icon: Trash2, color: "text-red-600", onClick: onDeleteLead, disabled: !canManageLead },
    {
      label: "Ligar - Telefone Principal",
      icon: Phone,
      color: "text-cyan-600",
      href: cleanPhone ? `tel:${cleanPhone}` : undefined,
      external: true,
      disabled: !cleanPhone,
    },
    {
      label: "WhatsApp",
      icon: Smartphone,
      color: "text-green-600",
      href: whatsappHref,
      external: Boolean(whatsappHref?.startsWith("https://")),
      disabled: !whatsappHref,
    },
  ];

  function closeAndRun(action: QuickAction) {
    setExpanded(false);
    action.onClick?.();
  }

  return (
    <>
    {/* Phone: app-style action bar fixed at the bottom. */}
    <MobileActionBar
      whatsappHref={whatsappHref}
      callHref={cleanPhone ? `tel:${cleanPhone}` : undefined}
      canManageLead={canManageLead}
      onChangeStage={onChangeStage}
      onAddNote={onAddNote}
      onMore={() => setExpanded(true)}
    />
    {expanded && (
      <button
        type="button"
        aria-label="Fechar ações do lead"
        onClick={() => setExpanded(false)}
        className="fixed inset-0 z-40 bg-black/50 lg:hidden"
      />
    )}
    <div className="fixed right-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-50 flex max-h-[calc(100dvh-2rem)] flex-col items-end gap-2 sm:right-6 sm:bottom-6 max-lg:inset-x-0 max-lg:right-0 max-lg:bottom-0 max-lg:items-stretch">
      {expanded && (
        <nav
          id="lead-quick-actions-list"
          aria-label="Ações do lead"
          className="flex max-h-[calc(100dvh-6rem)] flex-col items-end gap-2 overflow-y-auto p-1 max-lg:max-h-[75dvh] max-lg:items-stretch max-lg:gap-0 max-lg:rounded-t-[32px] max-lg:bg-card max-lg:px-3 max-lg:pt-3 max-lg:pb-[calc(12px+env(safe-area-inset-bottom))] max-lg:shadow-[0_-8px_30px_rgb(0_0_0_/_15%)]"
        >
          {actions.map((action) => {
            const Icon = action.icon;
            const className = `inline-flex min-h-10 max-w-[min(21rem,calc(100vw-5rem))] items-center gap-2.5 rounded-full border border-border bg-background px-3.5 text-sm font-semibold text-foreground shadow-md transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-lg:min-h-[52px] max-lg:max-w-none max-lg:flex-row-reverse max-lg:justify-end max-lg:gap-3.5 max-lg:rounded-xl max-lg:border-0 max-lg:px-4 max-lg:text-[15px] max-lg:font-medium max-lg:shadow-none max-lg:active:bg-muted ${action.disabled ? "pointer-events-none opacity-45" : ""}`;
            const content = <><span className="truncate">{action.label}</span><Icon className={`size-4 shrink-0 max-lg:size-5 ${action.color}`} /></>;

            if (action.href && !action.disabled) {
              if (action.external) {
                return (
                  <a
                    key={action.label}
                    href={action.href}
                    title={action.label}
                    onClick={() => setExpanded(false)}
                    className={className}
                    {...(action.href.startsWith("https://") ? { target: "_blank", rel: "noreferrer" } : {})}
                  >
                    {content}
                  </a>
                );
              }
              return (
                <Link
                  key={action.label}
                  href={action.href}
                  title={action.label}
                  onClick={() => setExpanded(false)}
                  className={className}
                >
                  {content}
                </Link>
              );
            }

            return (
              <button
                key={action.label}
                type="button"
                title={action.label}
                disabled={action.disabled}
                onClick={() => closeAndRun(action)}
                className={className}
              >
                {content}
              </button>
            );
          })}
        </nav>
      )}
      <button
        type="button"
        aria-label={expanded ? "Fechar ações do lead" : "Abrir ações do lead"}
        aria-expanded={expanded}
        aria-controls="lead-quick-actions-list"
        title={expanded ? "Fechar" : "Ações do lead"}
        onClick={() => setExpanded((current) => !current)}
        className="flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform hover:bg-primary/90 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none max-lg:hidden"
      >
        {expanded ? <X className="size-5" /> : <Plus className="size-5" />}
      </button>
    </div>
    {contactId && (
      <ScheduledMessageDialog
        key={contactId}
        contactId={contactId}
        contactName={contactName}
        open={scheduledMessageOpen}
        onOpenChange={setScheduledMessageOpen}
        showTrigger={false}
      />
    )}
    <Dialog open={scriptDialogOpen} onOpenChange={setScriptDialogOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Script de atendimento</DialogTitle>
          <DialogDescription>
            {scriptsInboxHref
              ? "Abra a conversa na caixa de entrada para escolher o script e usar as mensagens no campo de envio."
              : "Este lead ainda não tem conversa no WhatsApp. Quando houver, você poderá abrir o script pela caixa de entrada."}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setScriptDialogOpen(false)}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={!scriptsInboxHref}
            data-warm-href={scriptsInboxHref ?? undefined}
            onClick={() => {
              if (!scriptsInboxHref) return;
              setScriptDialogOpen(false);
              router.push(scriptsInboxHref);
            }}
          >
            Abrir Conversa
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  );
}
function MobileActionBar({
  whatsappHref,
  callHref,
  canManageLead,
  onChangeStage,
  onAddNote,
  onMore,
}: {
  whatsappHref?: string;
  callHref?: string;
  canManageLead: boolean;
  onChangeStage: () => void;
  onAddNote: () => void;
  onMore: () => void;
}) {
  const circle =
    "flex size-[52px] shrink-0 items-center justify-center rounded-full bg-[var(--m-bar-item)] text-[var(--m-bar-icon)] transition-transform active:scale-95 disabled:opacity-40 [-webkit-tap-highlight-color:transparent]";
  const off = "pointer-events-none opacity-40";
  const whatsappExternal = Boolean(whatsappHref?.startsWith("https://"));
  return (
    <nav
      aria-label="Ações rápidas"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-4 pt-8 pb-[calc(12px+env(safe-area-inset-bottom))] lg:hidden"
    >
      <span aria-hidden="true" className="m-bar-fade absolute inset-0 -z-10 [--m-fade:var(--m-sheet)]" />
      <div className="pointer-events-auto mx-auto flex h-16 max-w-md items-center gap-1.5 rounded-full bg-[var(--m-bar)] p-1.5 shadow-[0_12px_32px_rgb(0_0_0_/_16%)] backdrop-blur-xl">
        {whatsappHref && !whatsappExternal ? (
          <Link href={whatsappHref} aria-label="Abrir conversa" className={circle}>
            <MessageCircle className="size-[21px]" strokeWidth={1.9} />
          </Link>
        ) : (
          <a href={whatsappHref} target="_blank" rel="noreferrer" aria-label="WhatsApp" className={`${circle} ${whatsappHref ? "" : off}`}>
            <MessageCircle className="size-[21px]" strokeWidth={1.9} />
          </a>
        )}
        <a href={callHref} aria-label="Ligar" className={`${circle} ${callHref ? "" : off}`}>
          <Phone className="size-[21px]" strokeWidth={1.9} />
        </a>
        <button type="button" onClick={onAddNote} disabled={!canManageLead} aria-label="Adicionar nota" className={circle}>
          <SquarePen className="size-[21px]" strokeWidth={1.9} />
        </button>
        <button type="button" onClick={onMore} aria-label="Mais ações" className={circle}>
          <MoreHorizontal className="size-[21px]" strokeWidth={1.9} />
        </button>
        <button
          type="button"
          onClick={onChangeStage}
          disabled={!canManageLead}
          className="flex h-[52px] min-w-0 flex-1 items-center justify-center gap-2 rounded-full bg-primary px-3 text-[14px] font-semibold whitespace-nowrap text-white transition-transform active:scale-95 disabled:opacity-40"
        >
          Etapa <ArrowRight className="size-[18px]" />
        </button>
      </div>
    </nav>
  );
}
