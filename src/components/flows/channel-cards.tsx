"use client";

import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";
import { ChannelIcon, type FlowChannel } from "./channel-icons";

const CHANNELS: { id: FlowChannel; name: string }[] = [
  { id: "whatsapp", name: "WhatsApp" },
  { id: "instagram", name: "Instagram" },
  { id: "messenger", name: "Messenger" },
];

/**
 * One block per channel. The little conversation is an illustration: it
 * stands still and plays while the block is pointed at (or focused).
 */
export function ChannelCards({
  value,
  onChange,
  notes,
}: {
  value: FlowChannel;
  onChange: (channel: FlowChannel) => void;
  notes: Record<FlowChannel, string>;
}) {
  const t = useTranslations("Flows.list");
  return (
    <div
      role="radiogroup"
      aria-label={t("channel")}
      className="grid gap-4 max-lg:-mx-4 max-lg:auto-cols-[72%] max-lg:grid-flow-col max-lg:snap-x max-lg:scroll-px-4 max-lg:gap-3 max-lg:overflow-x-auto max-lg:px-4 max-lg:py-1 max-lg:[scrollbar-width:none] sm:max-lg:auto-cols-[40%] lg:grid-cols-3"
    >
      {CHANNELS.map(({ id, name }) => {
        const selected = value === id;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(id)}
            className={cn(
              "channel-card snap-start overflow-hidden rounded-3xl bg-card text-left outline-none focus-visible:ring-4 focus-visible:ring-primary/30",
              selected && "ring-2 ring-primary",
            )}
          >
            <div
              aria-hidden
              data-channel={id}
              className={cn(
                "channel-chat flex h-36 flex-col justify-center gap-2 px-5",
                id === "whatsapp" && "inbox-chat-surface",
              )}
            >
              <span className={cn("chat-in self-end", id === "whatsapp" && "wa-out")}>
                {t("demoCustomer")}
              </span>
              <span className="grid justify-items-start">
                <span
                  className={cn(
                    "chat-typing col-start-1 row-start-1 flex items-center gap-1",
                    id === "whatsapp" && "wa-in",
                  )}
                >
                  <i />
                  <i />
                  <i />
                </span>
                <span
                  className={cn("chat-reply col-start-1 row-start-1", id === "whatsapp" && "wa-in")}
                >
                  {t("demoReply")}
                </span>
              </span>
            </div>
            <div className="flex items-center gap-3 px-5 py-3.5">
              <ChannelIcon
                channel={id}
                className={cn("size-5 shrink-0", selected ? "text-primary" : "text-muted-foreground")}
              />
              <span className="text-sm font-semibold text-foreground">{name}</span>
              <span className="ml-auto truncate text-[13px] text-muted-foreground">{notes[id]}</span>
            </div>
          </button>
        );
      })}
    </div>
  );
}
