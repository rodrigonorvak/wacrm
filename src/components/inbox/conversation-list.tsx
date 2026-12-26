"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  CONVERSATION_SELECT,
  instagramHandle,
  matchesContactFilters,
  normalizeConversations,
} from "@/lib/inbox/conversations";
import { cn } from "@/lib/utils";
import type { Conversation, ConversationStatus, Tag } from "@/types";
import { Search, ChevronDown, X, Clock, MessageCircle, SlidersHorizontal } from "lucide-react";
import { useScheduledContacts } from "@/hooks/use-scheduled-contacts";
import { AdSourceBadge } from "./ad-source-badge";
import { MobileConversationItem } from "./mobile-conversation-item";
import { useIsPhone } from "@/hooks/use-is-phone";
import { ChannelIcon, type FlowChannel } from "@/components/flows/channel-icons";
import { formatDistanceToNow } from "date-fns";
import { useLocale, useTranslations } from "next-intl";
import { inboxDateLocale } from "@/lib/inbox/date-locale";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useAuth } from "@/hooks/use-auth";
import { getCachedInbox, getCachedInboxTags, setCachedInbox, setCachedInboxTags } from "@/lib/inbox/inbox-cache";

interface ConversationListProps {
  activeConversationId: string | null;
  onSelect: (conversation: Conversation) => void;
  conversations: Conversation[];
  onConversationsLoaded: (conversations: Conversation[]) => void;
  /**
   * Increment to force the fetch effect below to refire. The parent
   * bumps this on realtime reconnect / tab visibility → visible so the
   * list catches up on any events sent while the WS was disconnected
   * or the tab was throttled. Optional so existing callers keep working.
   */
  resyncToken?: number;
}

const STATUS_COLORS: Record<ConversationStatus, string> = {
  open: "bg-primary",
  pending: "bg-amber-500",
  closed: "bg-muted-foreground",
};



const CHANNEL_NAMES: Record<FlowChannel, string> = {
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  messenger: "Messenger",
};

type InboxFilter = ConversationStatus | "all" | "unread" | "scheduled";

export function ConversationList({
  activeConversationId,
  onSelect,
  conversations,
  onConversationsLoaded,
  resyncToken = 0,
}: ConversationListProps) {
  const t = useTranslations("Inbox.conversationList");
  const tScheduled = useTranslations("ScheduledMessages");
  const scheduledContacts = useScheduledContacts();
  
  const FILTER_OPTIONS: { label: string; value: InboxFilter }[] = useMemo(() => [
    { label: t("filterAll"), value: "all" },
    { label: t("filterUnread"), value: "unread" },
    { label: tScheduled("title"), value: "scheduled" },
    { label: t("filterOpen"), value: "open" },
    { label: t("filterPending"), value: "pending" },
    { label: t("filterClosed"), value: "closed" },
  ], [t, tScheduled]);

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<InboxFilter>("all");
  const { accountId } = useAuth();
  // Cached list (tab cache or menu-hover prefetch): no loading state, the
  // fetch below refreshes it quietly.
  const [loading, setLoading] = useState(() => !getCachedInbox(accountId));
  // Contact-based filters (issue #272). Tags use OR logic (a conversation
  // matches if its contact carries any selected tag), consistent with
  // Broadcast audience filtering. Company is an exact match on the field.
  const [tags, setTags] = useState<Tag[]>(() => getCachedInboxTags(accountId) ?? []);
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [selectedCompany, setSelectedCompany] = useState<string | null>(null);
  const [selectedChannel, setSelectedChannel] = useState<FlowChannel | null>(null);
  // Channels with conversations. With only one there is nothing to tell apart.
  const channels = useMemo(() => {
    const used = new Set(conversations.map((c) => c.channel ?? "whatsapp"));
    return (Object.keys(CHANNEL_NAMES) as FlowChannel[]).filter((c) => used.has(c));
  }, [conversations]);

  // Keep the latest callback in a ref so the fetch effect below can
  // have a stable, empty-dep identity. Previously the fetch useCallback
  // depended on `onConversationsLoaded`, which depends on the parent's
  // `deepLinkConvId` — so every URL change (including one the parent
  // triggered via router.replace after a click) caused a fresh
  // conversations fetch. That extra refetch was the trigger for the
  // deep-link auto-select running a second time and wiping the active
  // thread's messages.
  // Mutation lives in an effect (not render) per React 19's refs rule;
  // the fetch runs once on mount so it's fine to read the slightly
  // older value — the very next render updates the ref for any
  // subsequent async completion.
  const onConversationsLoadedRef = useRef(onConversationsLoaded);
  const accountIdRef = useRef(accountId);
  useEffect(() => {
    onConversationsLoadedRef.current = onConversationsLoaded;
    accountIdRef.current = accountId;
  });

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;

    (async () => {
      const { data, error } = await supabase
        .from("conversations")
        .select(CONVERSATION_SELECT)
        .order("last_message_at", { ascending: false });

      if (cancelled) return;

      if (error) {
        // Supabase errors have non-enumerable properties — log fields explicitly
        console.error("Failed to fetch conversations:", {
          message: error.message,
          details: error.details,
          hint: error.hint,
          code: error.code,
        });
        setLoading(false);
        return;
      }

      const loaded = normalizeConversations(data ?? []);
      setCachedInbox(accountIdRef.current, loaded);
      onConversationsLoadedRef.current(loaded);
      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
    // `resyncToken` is included so the parent can force a refetch when
    // the realtime channel reconnects or the tab regains focus — catches
    // up on any events sent while the WS was disconnected or throttled.
  }, [resyncToken]);

  // Tag definitions for the filter picker — loaded once so labels/colours
  // stay stable regardless of which conversations happen to be loaded.
  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;
    (async () => {
      const { data } = await supabase.from("tags").select("*").order("name");
      if (!cancelled && data) {
        setTags(data as Tag[]);
        setCachedInboxTags(accountIdRef.current, data as Tag[]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Company options are derived from the loaded conversations — there's no
  // separate companies table, and only companies with a live conversation
  // are worth offering as an inbox filter.
  const companies = useMemo(() => {
    const set = new Set<string>();
    for (const c of conversations) {
      const co = c.contact?.company?.trim();
      if (co) set.add(co);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [conversations]);

  const tagsById = useMemo(() => {
    const m = new Map<string, Tag>();
    for (const t of tags) m.set(t.id, t);
    return m;
  }, [tags]);

  const filtered = useMemo(() => {
    let result = conversations;

    if (filter === "unread") {
      result = result.filter((c) => c.unread_count > 0);
    } else if (filter === "scheduled") {
      result = result.filter((c) => !!c.contact_id && scheduledContacts.has(c.contact_id));
    } else if (filter !== "all") {
      result = result.filter((c) => c.status === filter);
    }

    // Contact-based filters (tags via OR logic, exact company match).
    if (selectedTagIds.length > 0 || selectedCompany !== null) {
      result = result.filter((c) =>
        matchesContactFilters(c, {
          tagIds: selectedTagIds,
          company: selectedCompany,
        })
      );
    }

    if (selectedChannel) {
      result = result.filter((c) => (c.channel ?? "whatsapp") === selectedChannel);
    }

    if (search.trim()) {
      const q = search.toLowerCase();
      result = result.filter((c) => {
        const name = c.contact?.name?.toLowerCase() ?? "";
        const phone = c.contact?.phone?.toLowerCase() ?? "";
        const lastMsg = c.last_message_text?.toLowerCase() ?? "";
        const handle = instagramHandle(c.contact)?.toLowerCase() ?? "";
        return name.includes(q) || phone.includes(q) || handle.includes(q) || lastMsg.includes(q);
      });
    }

    return result;
  }, [conversations, filter, search, selectedTagIds, selectedCompany, selectedChannel, scheduledContacts]);

  const toggleTag = useCallback((id: string) => {
    setSelectedTagIds((prev) =>
      prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]
    );
  }, []);

  const clearContactFilters = useCallback(() => {
    setSelectedTagIds([]);
    setSelectedCompany(null);
  }, []);

  const hasContactFilters = selectedTagIds.length > 0 || selectedCompany !== null;

  const handleSearchChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setSearch(e.target.value);
    },
    []
  );

  const handleSelect = useCallback(
    (conv: Conversation) => {
      onSelect(conv);
    },
    [onSelect]
  );

  const isPhone = useIsPhone();
  const activeFilter = FILTER_OPTIONS.find((o) => o.value === filter);

  return (
    // w-full on mobile so the list occupies the whole viewport when it's
    // the single pane showing; fixed 320px on desktop where it shares the
    // row with the thread + contact sidebar.
    <div className="flex h-full w-full flex-col bg-card max-lg:bg-transparent lg:w-80 lg:border-r lg:border-border">
      {/* Search + Filter */}
      <div className="space-y-2 border-b border-border p-3 max-lg:space-y-3 max-lg:border-0 max-lg:px-4 max-lg:pt-4">
        <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground max-lg:left-4 max-lg:size-[18px]" />
          <Input
            value={search}
            onChange={handleSearchChange}
            placeholder={t("searchPlaceholder")}
            className="max-lg:!rounded-full bg-[#f4f7fb] pl-9 placeholder-muted-foreground max-lg:h-12 max-lg:border-transparent max-lg:!bg-[var(--m-tile)] max-lg:pl-11 max-lg:text-[16px]"
          />
        </div>
          <DropdownMenu>
            <DropdownMenuTrigger aria-label="Mais filtros" className="relative flex size-12 shrink-0 items-center justify-center rounded-full bg-[var(--m-tile)] text-foreground active:scale-95 lg:hidden">
              <SlidersHorizontal className="size-[19px]" strokeWidth={1.9} />
              {(hasContactFilters || selectedChannel || ["scheduled", "open", "closed"].includes(filter)) && (
                <span className="absolute top-2.5 right-2.5 size-2.5 rounded-full bg-primary ring-2 ring-[var(--m-tile)]" />
              )}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-[60dvh] w-64 p-1.5">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Mostrar</DropdownMenuLabel>
                {FILTER_OPTIONS.filter((opt) => ["open", "closed", "scheduled"].includes(opt.value)).map((opt) => (
                  <DropdownMenuCheckboxItem
                    key={opt.value}
                    checked={filter === opt.value}
                    onCheckedChange={(checked) => setFilter(checked ? opt.value : "all")}
                    className="min-h-11 rounded-xl"
                  >
                    {opt.label}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuGroup>
              {channels.length > 1 && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>{t("channel")}</DropdownMenuLabel>
                    {channels.map((channel) => (
                      <DropdownMenuCheckboxItem
                        key={channel}
                        checked={selectedChannel === channel}
                        onCheckedChange={(checked) => setSelectedChannel(checked ? channel : null)}
                        className="min-h-11 rounded-xl"
                      >
                        <ChannelIcon channel={channel} className="size-5 text-muted-foreground" />
                        {CHANNEL_NAMES[channel]}
                      </DropdownMenuCheckboxItem>
                    ))}
                  </DropdownMenuGroup>
                </>
              )}
              {tags.length > 0 && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>{t("tags")}</DropdownMenuLabel>
                    {tags.map((tag) => (
                      <DropdownMenuCheckboxItem key={tag.id} checked={selectedTagIds.includes(tag.id)} onCheckedChange={() => toggleTag(tag.id)} className="min-h-11 rounded-xl">
                        <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} />
                        <span className="truncate">{tag.name}</span>
                      </DropdownMenuCheckboxItem>
                    ))}
                  </DropdownMenuGroup>
                </>
              )}
              {companies.length > 0 && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>{t("company")}</DropdownMenuLabel>
                    {companies.map((company) => (
                      <DropdownMenuCheckboxItem
                        key={company}
                        checked={selectedCompany === company}
                        onCheckedChange={(checked) => setSelectedCompany(checked ? company : null)}
                        className="min-h-11 rounded-xl"
                      >
                        <span className="truncate">{company}</span>
                      </DropdownMenuCheckboxItem>
                    ))}
                  </DropdownMenuGroup>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Phone: three main filters side by side; the rest is in the menu. */}
        <div role="group" aria-label="Filtrar conversas" className="grid grid-cols-3 gap-1 rounded-full bg-[var(--m-tile)] p-1 lg:hidden">
          {FILTER_OPTIONS.filter((opt) => ["all", "unread", "pending"].includes(opt.value)).map((opt) => (
            <button
              key={opt.value}
              type="button"
              aria-pressed={filter === opt.value}
              onClick={() => setFilter(opt.value)}
              className={cn(
                "h-10 min-w-0 truncate rounded-full px-2 text-[14px] font-medium transition-colors duration-200",
                filter === opt.value ? "bg-primary text-white" : "text-foreground",
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1 max-lg:hidden">
          <DropdownMenu>
            <DropdownMenuTrigger className="inline-flex items-center justify-center h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground rounded-md hover:bg-muted max-lg:hidden">
                {activeFilter?.label ?? t("filterAll")}
                <ChevronDown className="h-3 w-3" />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
            >
              {FILTER_OPTIONS.map((opt) => (
                <DropdownMenuItem
                  key={opt.value}
                  onClick={() => setFilter(opt.value)}
                  className={cn(
                    "text-sm",
                    filter === opt.value
                      ? "text-primary"
                      : "text-popover-foreground"
                  )}
                >
                  {opt.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          {channels.length > 1 && (
            <DropdownMenu>
              <DropdownMenuTrigger
                className={cn(
                  "inline-flex h-7 items-center justify-center gap-1 rounded-md px-2 text-xs hover:bg-muted",
                  selectedChannel ? "text-primary" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {selectedChannel ? CHANNEL_NAMES[selectedChannel] : t("channel")}
                <ChevronDown className="h-3 w-3" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-48">
                <DropdownMenuItem
                  onClick={() => setSelectedChannel(null)}
                  className={cn("text-sm", !selectedChannel && "text-primary")}
                >
                  {t("allChannels")}
                </DropdownMenuItem>
                {channels.map((channel) => (
                  <DropdownMenuItem
                    key={channel}
                    onClick={() => setSelectedChannel(channel)}
                    className={cn("text-sm", selectedChannel === channel && "text-primary")}
                  >
                    <ChannelIcon channel={channel} className="size-4" />
                    {CHANNEL_NAMES[channel]}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {tags.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger
                className={cn(
                  "inline-flex items-center justify-center h-7 gap-1 px-2 text-xs rounded-md hover:bg-muted",
                  selectedTagIds.length > 0
                    ? "text-primary"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {t("tags")}
                {selectedTagIds.length > 0 && (
                  <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                    {selectedTagIds.length}
                  </span>
                )}
                <ChevronDown className="h-3 w-3" />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="max-h-64 w-56"
              >
                {tags.map((t) => (
                  <DropdownMenuCheckboxItem
                    key={t.id}
                    checked={selectedTagIds.includes(t.id)}
                    onCheckedChange={() => toggleTag(t.id)}
                    className="text-sm text-popover-foreground"
                  >
                    <span className="flex items-center gap-2">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: t.color }}
                      />
                      <span className="truncate">{t.name}</span>
                    </span>
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {companies.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger
                className={cn(
                  "inline-flex max-w-40 items-center justify-center h-7 gap-1 px-2 text-xs rounded-md hover:bg-muted",
                  selectedCompany
                    ? "text-primary"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <span className="truncate">{selectedCompany ?? t("company")}</span>
                <ChevronDown className="h-3 w-3 shrink-0" />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="max-h-64 w-56"
              >
                <DropdownMenuItem
                  onClick={() => setSelectedCompany(null)}
                  className={cn(
                    "text-sm",
                    selectedCompany === null
                      ? "text-primary"
                      : "text-popover-foreground"
                  )}
                >
                  {t("allCompanies")}
                </DropdownMenuItem>
                {companies.map((co) => (
                  <DropdownMenuItem
                    key={co}
                    onClick={() => setSelectedCompany(co)}
                    className={cn(
                      "text-sm",
                      selectedCompany === co
                        ? "text-primary"
                        : "text-popover-foreground"
                    )}
                  >
                    <span className="truncate">{co}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        {hasContactFilters && (
          <div className="flex flex-wrap items-center gap-1">
            {selectedTagIds.map((id) => {
              const tag = tagsById.get(id);
              return (
                <button
                  key={id}
                  onClick={() => toggleTag(id)}
                  className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-foreground hover:bg-muted/70"
                >
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: tag?.color ?? "var(--muted-foreground)" }}
                  />
                  <span className="max-w-24 truncate">{tag?.name ?? t("tags")}</span>
                  <X className="h-3 w-3" />
                </button>
              );
            })}
            {selectedCompany && (
              <button
                onClick={() => setSelectedCompany(null)}
                className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-foreground hover:bg-muted/70"
              >
                <span className="max-w-24 truncate">{selectedCompany}</span>
                <X className="h-3 w-3" />
              </button>
            )}
            <button
              onClick={clearContactFilters}
              className="px-1 text-[11px] text-muted-foreground hover:text-foreground"
            >
              {t("clearAll")}
            </button>
          </div>
        )}
      </div>

      {/* Conversation Items.
          `min-h-0` is load-bearing: a flex child defaults to
          min-height:auto, so without it this ScrollArea grows to fit
          every conversation instead of shrinking to the remaining
          space — the list then overflows and gets clipped by the
          parent's overflow-hidden with no scrollbar (issue #229). */}
      <ScrollArea className="min-h-0 flex-1">
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <p className="text-sm text-muted-foreground">{t("noConversations")}</p>
          </div>
        ) : (
          <div className={cn("flex flex-col ", isPhone && "crm-stagger") + " max-lg:pb-[calc(104px+env(safe-area-inset-bottom))]"}>
            {filtered.map((conv) => (
              <ConversationItem
                key={conv.id}
                conversation={conv}
                isActive={conv.id === activeConversationId}
                onSelect={handleSelect}
                t={t}
                showChannel={channels.length > 1}
                hasScheduledMessage={!!conv.contact_id && scheduledContacts.has(conv.contact_id)}
              />
            ))}
          </div>
        )}
      </ScrollArea>
    </div>
  );
}

interface ConversationItemProps {
  conversation: Conversation;
  isActive: boolean;
  onSelect: (conversation: Conversation) => void;
  t: ReturnType<typeof useTranslations>;
  hasScheduledMessage: boolean;
  showChannel: boolean;
}

function ConversationItem({
  conversation,
  isActive,
  onSelect,
  t,
  hasScheduledMessage,
  showChannel,
}: ConversationItemProps) {
  const tScheduled = useTranslations("ScheduledMessages");
  const locale = useLocale();
  const contact = conversation.contact;
  const channel = conversation.channel ?? "whatsapp";
  const displayName = contact?.name || contact?.phone || t("unknown");
  const initials = displayName.charAt(0).toUpperCase();

  const isPhone = useIsPhone();

  const handleClick = useCallback(() => {
    onSelect(conversation);
  }, [onSelect, conversation]);

  const timeAgo = conversation.last_message_at
    ? formatDistanceToNow(new Date(conversation.last_message_at), {
        addSuffix: false,
        locale: inboxDateLocale(locale),
      })
    : "";

  if (isPhone) {
    return (
      <MobileConversationItem
        conversation={conversation}
        name={displayName}
        emptyText={t("noMessagesYet")}
        hasScheduledMessage={hasScheduledMessage}
        showChannel={showChannel}
        onSelect={handleClick}
      />
    );
  }

  return (
    <button
      onClick={handleClick}
      className={cn(
        "flex w-full items-start gap-3 px-3 py-3 text-left transition-colors hover:bg-muted/50 [-webkit-tap-highlight-color:transparent]",
        isActive && "bg-muted"
      )}
    >
      {/* Avatar */}
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-medium text-foreground">
        {contact?.avatar_url ? (
          <img
            src={contact.avatar_url}
            alt={displayName}
            className="h-10 w-10 rounded-full object-cover"
          />
        ) : (
          initials
        )}
      </div>

      {/* Content */}
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1.5 text-sm font-medium text-foreground">
            {showChannel && (
              <span role="img" aria-label={CHANNEL_NAMES[channel]} title={CHANNEL_NAMES[channel]} className="shrink-0 text-muted-foreground">
                <ChannelIcon channel={channel} className="size-3.5" />
              </span>
            )}
            <span className="truncate">{displayName}</span>
          </span>
          <span className="shrink-0 text-[10px] text-muted-foreground">{timeAgo}</span>
        </div>
        <div className="mt-0.5 flex items-center justify-between gap-2">
          <p className="truncate text-xs text-muted-foreground">
            {conversation.last_message_text || t("noMessagesYet")}
          </p>
          <div className="flex shrink-0 items-center gap-1.5">
            {hasScheduledMessage && (
              <span className="relative inline-flex text-primary" role="img" aria-label={tScheduled("indicator")} title={tScheduled("indicator")}>
                <MessageCircle className="size-4" />
                <Clock className="absolute -bottom-1 -right-1 size-3 rounded-full bg-card" />
              </span>
            )}
            {conversation.unread_count > 0 && (
              <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                {conversation.unread_count}
              </span>
            )}
            <span
              className={cn(
                "h-2 w-2 rounded-full",
                STATUS_COLORS[conversation.status]
              )}
              title={t(
                conversation.status === "open"
                  ? "filterOpen"
                  : conversation.status === "pending"
                    ? "filterPending"
                    : "filterClosed",
              )}
            />
          </div>
          {contact?.has_ad_referral && <div className="mt-1"><AdSourceBadge /></div>}
        </div>
      </div>
    </button>
  );
}
