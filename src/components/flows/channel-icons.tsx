import type { SVGProps } from "react";
import { cn } from "@/lib/utils";

export type FlowChannel = "whatsapp" | "instagram" | "messenger";

/** Plain one-colour marks, so they follow the text colour around them. */
export function ChannelIcon({
  channel,
  ...props
}: { channel: FlowChannel } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      {...props}
    >
      {channel === "whatsapp" && (
        <>
          <path d="M3.5 20.5l1.2-4.2A8.6 8.6 0 1 1 8 19.4z" />
          <path d="M9 8.3c-.6 2.900 3.300 6.900 6.400 6.700.900-.1 1.500-1 1.300-1.500l-1.900-1-1 1c-1.200-.4-2.400-1.600-2.800-2.800l1-1-.9-2c-.5-.3-1.900 0-2.100.6z" />
        </>
      )}
      {channel === "instagram" && (
        <>
          <rect x="3.500" y="3.500" width="17" height="17" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <path d="M16.900 7.100h.01" />
        </>
      )}
      {channel === "messenger" && (
        <>
          <path d="M12 3.500c-4.900 0-8.700 3.500-8.700 8.100 0 2.500 1.100 4.600 2.900 6.100v3l2.800-1.500c.9.300 1.900.4 3 .4 4.900 0 8.700-3.500 8.700-8S16.900 3.500 12 3.500z" />
          <path d="M7.500 13.700l3.200-3.300 2.600 2 3.200-2.200" />
        </>
      )}
    </svg>
  );
}

/** The mark on the colour of its channel. */
export function ChannelMark({ channel, className }: { channel?: FlowChannel; className?: string }) {
  const id = channel ?? "whatsapp";
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full text-white",
        id === "instagram" ? "bg-[linear-gradient(45deg,#f58529,#dd2a7b_55%,#8134af)]" : id === "messenger" ? "bg-[#0a7cff]" : "bg-[#25d366]",
        className,
      )}
    >
      <ChannelIcon channel={id} className="size-[62%]" />
    </span>
  );
}
