"use client";

import { ExternalLink, List, Reply } from "lucide-react";
import { cn } from "@/lib/utils";
import type { SentButton, SentInteractivePayload } from "@/lib/whatsapp/interactive";
import { useTranslations } from "next-intl";

/**
 * WhatsApp-style read-only render of an interactive message. Used both
 * in the builder's live preview and by the inbox message bubble so a
 * sent buttons/list message shows the same way it does on the phone.
 *
 * Purely presentational — the buttons/rows are not clickable here (the
 * customer taps them on their own device).
 */
export function InteractivePreview({
  payload,
  className,
}: {
  payload: SentInteractivePayload;
  className?: string;
}) {
  const t = useTranslations("Inbox.interactiveEditor");
  if (payload.kind === "cards") {
    return (
      <div className={cn("w-full max-w-[260px] min-w-0 text-foreground", className)}>
        {payload.body ? <p className="mb-2 whitespace-pre-wrap break-words text-sm">{payload.body}</p> : null}
        <div className="flex snap-x gap-2 overflow-x-auto pb-1" tabIndex={0} role="group" aria-label="Cartões">
          {payload.cards.map((card, i) => (
            <div key={i} className={cn("shrink-0 snap-start overflow-hidden rounded-lg bg-foreground/5", payload.cards.length > 1 ? "w-[200px]" : "w-full")}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {card.image ? <img src={card.image} alt="" className="aspect-video w-full object-cover" /> : null}
              <div className="p-2.5">
                <p className="break-words text-sm font-semibold">{card.title}</p>
                {card.subtitle ? <p className="mt-0.5 break-words text-xs text-muted-foreground">{card.subtitle}</p> : null}
              </div>
              {card.buttons.map((b, j) => <PreviewButton key={b.id || j} button={b} fallback={t("previewButton")} />)}
            </div>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div
      className={cn(
        "w-full max-w-[260px] min-w-0 text-foreground",
        className,
      )}
    >
      {payload.kind === "buttons" && payload.image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={payload.image} alt="" className="mb-2 max-h-56 w-full rounded-lg object-cover" />
      ) : null}
      <div>
        {payload.header ? (
          <p className="mb-1 break-words text-sm font-semibold">
            {payload.header}
          </p>
        ) : null}
        <p className="whitespace-pre-wrap break-words text-sm">
          {payload.body || (
            <span className="text-muted-foreground">{t("previewBody")}</span>
          )}
        </p>
        {payload.footer ? (
          <p className="mt-1 break-words text-xs text-muted-foreground">
            {payload.footer}
          </p>
        ) : null}
      </div>

      {payload.kind === "buttons" ? (
        <div className="-mx-3 mt-2 -mb-2 flex flex-col">
          {payload.buttons.map((b, i) => <PreviewButton key={b.id || i} button={b} fallback={t("previewButton")} />)}
        </div>
      ) : (
        <button
          type="button"
          disabled
          className="-mx-3 mt-2 -mb-2 flex w-[calc(100%+1.5rem)] items-center justify-center gap-1.5 border-t border-foreground/10 py-2.5 text-sm font-medium text-[#00785c] [[data-visual=glass]_&]:text-[#7ff0cf]"
        >
          <List className="h-3.5 w-3.5" />
          <span className="truncate">{payload.button_label || "Menu"}</span>
        </button>
      )}
    </div>
  );
}

function PreviewButton({ button, fallback }: { button: SentButton; fallback: string }) {
  const Icon = button.url ? ExternalLink : Reply;
  return (
    <button
      type="button"
      disabled
      title={button.url}
      className="flex w-full items-center justify-center gap-1.5 border-t border-foreground/10 px-3 py-2.5 text-sm font-medium text-[#00785c] [[data-visual=glass]_&]:text-[#7ff0cf]"
    >
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate">{button.title || fallback}</span>
    </button>
  );
}

/** How the message arrives on the customer's WhatsApp, over the chat wallpaper. */
export function WhatsAppPreview({
  payload,
  text,
  className,
}: {
  payload?: SentInteractivePayload;
  text?: string;
  className?: string;
}) {
  return (
    <div className={cn("inbox-chat-surface flex min-h-40 items-start justify-end self-start rounded-3xl p-4 sm:min-h-72", className)}>
      <div className="inbox-message inbox-message-outgoing max-w-full min-w-24 rounded-2xl rounded-tr-md px-3 py-2">
        {payload ? (
          <InteractivePreview payload={payload} />
        ) : (
          <p className="text-sm break-words whitespace-pre-wrap">
            {text || <span className="text-muted-foreground">Sua mensagem</span>}
          </p>
        )}
      </div>
    </div>
  );
}
