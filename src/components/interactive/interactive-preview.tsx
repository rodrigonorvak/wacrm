"use client";

import { List, Reply } from "lucide-react";
import { cn } from "@/lib/utils";
import type { InteractiveMessagePayload } from "@/lib/whatsapp/interactive";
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
  payload: InteractiveMessagePayload;
  className?: string;
}) {
  const t = useTranslations("Inbox.interactiveEditor");
  return (
    <div
      className={cn(
        "w-full max-w-[260px] min-w-0 text-foreground",
        className,
      )}
    >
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
        <div className="-mx-3 mt-2 -mb-2 flex flex-col border-t border-foreground/10">
          {payload.buttons.map((b, i) => (
            <button
              key={b.id || i}
              type="button"
              disabled
              className="flex items-center justify-center gap-1.5 border-t border-foreground/10 py-2.5 text-sm font-medium text-[#00785c] [[data-visual=glass]_&]:text-[#7ff0cf] first:border-t-0"
            >
              <Reply className="h-3.5 w-3.5" />
              <span className="truncate">{b.title || t("previewButton")}</span>
            </button>
          ))}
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

/** How the message arrives on the customer's WhatsApp, over the chat wallpaper. */
export function WhatsAppPreview({
  payload,
  text,
  className,
}: {
  payload?: InteractiveMessagePayload;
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
