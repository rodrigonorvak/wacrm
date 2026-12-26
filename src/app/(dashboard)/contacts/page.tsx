'use client';

import { PageBar, PageBarNote } from "@/components/layout/page-bar";
import { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { createClient } from '@/lib/supabase/client';
import { toast } from 'sonner';
import type { Contact, Tag, ContactTag } from '@/types';
import type { Pipeline, PipelineStage } from '@/types';
import { useAuth } from '@/hooks/use-auth';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Search,
  Plus,
  Upload,
  MoreHorizontal,
  Trash2,
  Loader2,
  Users,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  Filter,
  X,
  GitBranch,
} from 'lucide-react';
import { ContactForm } from '@/components/contacts/contact-form';
import { ContactDetailView } from '@/components/contacts/contact-detail-view';
import { MobileContactList, MobileContactListSkeleton } from '@/components/contacts/mobile-contact-list';
import { ContactTable, ContactTableSkeleton } from '@/components/contacts/contact-table';
import { ImportModal } from '@/components/contacts/import-modal';
import { CustomFieldsManager } from '@/components/contacts/custom-fields-manager';
import { TagsManager } from '@/components/contacts/tags-manager';
import { useCan } from '@/hooks/use-can';
import { GatedButton } from '@/components/ui/gated-button';
import { useTranslations } from 'next-intl';
import { AppSelect } from "@/components/ui/app-select";
import {
  CONTACTS_PAGE_SIZE,
  enrichContacts,
  getCachedContactsFirstPage,
  setCachedContactsFirstPage,
  type ContactWithTags,
} from "@/lib/contacts/contacts-cache";

const PAGE_SIZE = CONTACTS_PAGE_SIZE;

export default function ContactsPage() {
  const t = useTranslations('Contacts.page');
  const supabase = createClient();
  const { accountId, user } = useAuth();
  const canEdit = useCan('send-messages');
  const canEditSettings = useCan('edit-settings');

  // First page from the tab cache (or the menu-hover prefetch): the list
  // opens with its rows and refreshes quietly in the background.
  const [cachedFirstPage] = useState(() => getCachedContactsFirstPage(accountId));
  const [contacts, setContacts] = useState<ContactWithTags[]>(cachedFirstPage?.contacts ?? []);
  const [loading, setLoading] = useState(!cachedFirstPage);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [totalCount, setTotalCount] = useState(cachedFirstPage?.totalCount ?? 0);
  // Tag filter — contacts shown must have ANY of these tags (OR).
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);

  // Modals
  const [formOpen, setFormOpen] = useState(false);
  const [editContact, setEditContact] = useState<Contact | null>(null);
  const [editContactTags, setEditContactTags] = useState<ContactTag[]>([]);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailContactId, setDetailContactId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [customFieldsOpen, setCustomFieldsOpen] = useState(false);
  const [tagFilterOpen, setTagFilterOpen] = useState(false);
  const [tagsManagerOpen, setTagsManagerOpen] = useState(false);

  // Old Settings addresses for tags and custom fields land here.
  useEffect(() => {
    if (!canEditSettings) return;
    const target = new URLSearchParams(window.location.search).get('abrir');
    if (target !== 'etiquetas' && target !== 'campos') return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the address once
    if (target === 'etiquetas') setTagsManagerOpen(true);
    else setCustomFieldsOpen(true);
    window.history.replaceState(null, '', '/contacts');
  }, [canEditSettings]);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Contact | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Bulk selection (page-scoped — only the loaded rows are selectable)
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkPipelineOpen, setBulkPipelineOpen] = useState(false);
  const [manualPipelines, setManualPipelines] = useState<Pipeline[]>([]);
  const [manualStages, setManualStages] = useState<PipelineStage[]>([]);
  const [targetPipelineId, setTargetPipelineId] = useState('');
  const [targetStageId, setTargetStageId] = useState('');
  const [loadingManualPipelines, setLoadingManualPipelines] = useState(false);
  const [sendingToPipeline, setSendingToPipeline] = useState(false);

  // All tags for display
  const [tagsMap, setTagsMap] = useState<Record<string, Tag>>(cachedFirstPage?.tagsMap ?? {});

  // Guards against out-of-order fetch responses: each fetchContacts run
  // claims a sequence number and only the latest is allowed to commit its
  // results. Without this, rapidly toggling tag filters could let a slower
  // earlier request resolve last and render stale rows.
  const fetchSeq = useRef(0);

  const fetchTags = useCallback(async () => {
    const { data } = await supabase.from('tags').select('*');
    if (data) {
      const map: Record<string, Tag> = {};
      data.forEach((t) => (map[t.id] = t));
      setTagsMap(map);
      // Drop any filter selections whose tag no longer exists (e.g. a tag
      // deleted elsewhere) so it can't linger invisibly in the query.
      setSelectedTagIds((prev) => {
        const pruned = prev.filter((id) => map[id]);
        return pruned.length === prev.length ? prev : pruned;
      });
    }
  }, [supabase]);

  const fetchContacts = useCallback(async () => {
    const seq = ++fetchSeq.current;
    const isFirstPage = page === 0 && !search.trim() && selectedTagIds.length === 0;
    // Showing cached rows for the first page: refresh without a loading flash.
    if (!(isFirstPage && getCachedContactsFirstPage(accountId))) setLoading(true);
    // The visible rows are about to change — drop any selection that
    // referred to the old page/search results so the bulk bar can't
    // act on rows the user can no longer see.
    setSelected(new Set());

    const from = page * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;
    const term = search.trim();

    let contactRows: Contact[];
    let count: number;

    if (selectedTagIds.length > 0) {
      // Tag filter active — resolve it server-side (join + distinct +
      // windowed total count + pagination) so a tag covering many
      // contacts can't silently truncate the result or overflow an IN
      // clause. See migration 025_filter_contacts_by_tags.
      const { data, error } = await supabase.rpc('filter_contacts_by_tags', {
        p_tag_ids: selectedTagIds,
        p_search: term || null,
        p_limit: PAGE_SIZE,
        p_offset: from,
      });
      if (seq !== fetchSeq.current) return; // superseded by a newer fetch
      if (error) {
        toast.error(t('toastFailedLoad'));
        setLoading(false);
        return;
      }
      const rows = (data ?? []) as { contact: Contact; total_count: number }[];
      contactRows = rows.map((r) => r.contact);
      count = rows.length > 0 ? Number(rows[0].total_count) : 0;
    } else {
      let query = supabase
        .from('contacts')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false })
        .range(from, to);

      if (term) {
        const like = `%${term}%`;
        query = query.or(`name.ilike.${like},phone.ilike.${like},email.ilike.${like}`);
      }

      const { data, count: exactCount, error } = await query;
      if (seq !== fetchSeq.current) return; // superseded by a newer fetch
      if (error) {
        toast.error(t('toastFailedLoad'));
        setLoading(false);
        return;
      }
      contactRows = data ?? [];
      count = exactCount ?? 0;
    }

    setTotalCount(count);

    if (contactRows.length === 0) {
      setContacts([]);
      setLoading(false);
      return;
    }

    const enriched = await enrichContacts(supabase, contactRows, tagsMap);
    if (seq !== fetchSeq.current) return; // superseded by a newer fetch
    if (isFirstPage && accountId) {
      setCachedContactsFirstPage({ accountId, contacts: enriched, totalCount: count, tagsMap });
    }

    setContacts(enriched);
    setLoading(false);
  }, [supabase, page, search, selectedTagIds, tagsMap, t, accountId]);

  // Load-once-on-mount-ish data fetches. Each setter inside runs
  // inside an async promise completion (Supabase await), not
  // synchronously in the effect body, so the cascade the lint rule
  // warns about doesn't apply here.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchTags();
  }, [fetchTags]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchContacts();
  }, [fetchContacts]);

  function openAddForm() {
    setEditContact(null);
    setEditContactTags([]);
    setFormOpen(true);
  }

  async function openEditForm(contact: Contact) {
    const { data } = await supabase
      .from('contact_tags')
      .select('*')
      .eq('contact_id', contact.id);
    setEditContact(contact);
    setEditContactTags(data ?? []);
    setFormOpen(true);
  }

  function openDetail(contactId: string) {
    setDetailContactId(contactId);
    setDetailOpen(true);
  }

  function confirmDelete(contact: Contact) {
    setDeleteTarget(contact);
    setDeleteConfirmOpen(true);
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);

    const { error } = await supabase
      .from('contacts')
      .delete()
      .eq('id', deleteTarget.id);

    if (error) {
      toast.error(t('toastFailedDelete'));
    } else {
      toast.success(t('toastDeleted'));
      fetchContacts();
    }

    setDeleting(false);
    setDeleteConfirmOpen(false);
    setDeleteTarget(null);
  }

  const allOnPageSelected =
    contacts.length > 0 && contacts.every((c) => selected.has(c.id));

  function toggleSelectAll() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) {
        contacts.forEach((c) => next.delete(c.id));
      } else {
        contacts.forEach((c) => next.add(c.id));
      }
      return next;
    });
  }

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleBulkDelete() {
    const ids = [...selected];
    if (ids.length === 0) return;
    setDeleting(true);

    const { error } = await supabase.from('contacts').delete().in('id', ids);

    if (error) {
      toast.error(t('toastBulkFailedDelete'));
    } else {
      toast.success(t('toastBulkDeleted', { count: ids.length }));
      setSelected(new Set());
      fetchContacts();
    }
    setDeleting(false);
    setBulkDeleteOpen(false);
  }

  async function openBulkPipelinePicker() {
    if (!accountId) {
      toast.error('Sua conta não está carregada. Tente novamente.');
      return;
    }
    setLoadingManualPipelines(true);
    const { data, error } = await supabase
      .from('pipelines')
      .select('*')
      .eq('account_id', accountId)
      .eq('pipeline_type', 'standard')
      .order('created_at');
    setLoadingManualPipelines(false);
    if (error) {
      toast.error('Não foi possível carregar os funis manuais.');
      return;
    }
    const pipelines = (data ?? []) as Pipeline[];
    setManualPipelines(pipelines);
    setTargetPipelineId(pipelines[0]?.id ?? '');
    setTargetStageId('');
    setManualStages([]);
    setBulkPipelineOpen(true);
  }

  useEffect(() => {
    if (!bulkPipelineOpen || !targetPipelineId) return;
    let cancelled = false;
    void supabase
      .from('pipeline_stages')
      .select('*')
      .eq('pipeline_id', targetPipelineId)
      .order('position')
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          toast.error('Não foi possível carregar as etapas do funil.');
          setManualStages([]);
          return;
        }
        const stages = (data ?? []) as PipelineStage[];
        setManualStages(stages);
        setTargetStageId(stages[0]?.id ?? '');
      });
    return () => {
      cancelled = true;
    };
  }, [bulkPipelineOpen, targetPipelineId, supabase]);

  async function handleBulkSendToPipeline() {
    const contactIds = [...selected];
    if (contactIds.length === 0 || !targetPipelineId || !targetStageId || !accountId || !user) return;
    setSendingToPipeline(true);
    try {
      const { data: existing, error: existingError } = await supabase
        .from('deals')
        .select('contact_id')
        .eq('account_id', accountId)
        .eq('pipeline_id', targetPipelineId)
        .in('contact_id', contactIds);
      if (existingError) throw existingError;
      const alreadyAdded = new Set((existing ?? []).map((deal) => deal.contact_id));
      const contactsToAdd = contacts.filter((contact) =>
        contactIds.includes(contact.id) && !alreadyAdded.has(contact.id));
      if (contactsToAdd.length > 0) {
        const rows = contactsToAdd.map((contact) => ({
          user_id: user.id,
          account_id: accountId,
          pipeline_id: targetPipelineId,
          stage_id: targetStageId,
          contact_id: contact.id,
          title: contact.name?.trim() || contact.phone || contact.email || 'Novo lead',
          value: 0,
          currency: 'BRL',
          status: 'open',
        }));
        const { error } = await supabase.from('deals').insert(rows);
        if (error) throw error;
      }
      const skipped = contactIds.length - contactsToAdd.length;
      if (contactsToAdd.length > 0) {
        toast.success(`${contactsToAdd.length} contato(s) enviado(s) para o funil.${skipped ? ` ${skipped} já estavam nele.` : ''}`);
      } else {
        toast.info('Todos os contatos selecionados já estavam neste funil.');
      }
      setSelected(new Set());
      setBulkPipelineOpen(false);
      void fetchContacts();
    } catch (error) {
      console.error('Failed to add contacts to manual pipeline:', error);
      toast.error(error instanceof Error ? error.message : 'Não foi possível enviar os contatos para o funil.');
    } finally {
      setSendingToPipeline(false);
    }
  }

  const totalPages = Math.ceil(totalCount / PAGE_SIZE);
  const hasNext = page < totalPages - 1;
  const hasPrev = page > 0;

  // Tag filter helpers. Every change resets to page 0 — the result set
  // shrinks/grows so page N may no longer be valid (mirrors the search box).
  const allTags = Object.values(tagsMap).sort((a, b) =>
    a.name.localeCompare(b.name)
  );
  const hasActiveFilters = search.trim().length > 0 || selectedTagIds.length > 0;

  function toggleTagFilter(tagId: string) {
    setSelectedTagIds((prev) =>
      prev.includes(tagId)
        ? prev.filter((id) => id !== tagId)
        : [...prev, tagId]
    );
    setPage(0);
  }

  function clearTagFilters() {
    setSelectedTagIds([]);
    setPage(0);
  }

  return (
    <div className="space-y-5 max-md:space-y-3">
      <PageBar
        className="flex-nowrap gap-4"
        start={
          totalCount > 0 && (
            <span className="max-lg:hidden">
              <PageBarNote>
                {totalCount} {totalCount === 1 ? 'contato' : 'contatos'}
              </PageBarNote>
            </span>
          )
        }
      >
        <div className="flex min-w-0 flex-1 gap-2">
          <div className="relative w-full max-w-sm max-md:max-w-none lg:w-56 xl:w-72">
            <Search className="absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground max-md:size-[18px]" />
            <input
              id="contacts-search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                // Reset pagination when the query changes — the result
                // set shrinks/grows, page N may no longer be valid.
                setPage(0);
              }}
              placeholder={t('searchPlaceholder')}
              className="h-11 w-full truncate rounded-full bg-card lg:h-9 lg:bg-muted pr-4 pl-11 text-sm text-foreground outline-none transition-shadow placeholder:text-muted-foreground focus-visible:ring-4 focus-visible:ring-primary/15 max-md:h-12 max-md:bg-[var(--m-tile)] max-md:text-[16px]"
            />
          </div>

          <Popover open={tagFilterOpen} onOpenChange={setTagFilterOpen}>
            <PopoverTrigger
              render={
                <Button
                  variant="outline"
                  aria-label={t('filterByTags')}
                  className="relative h-11 shrink-0 rounded-full border-0 bg-card lg:h-9 lg:bg-muted px-4 text-foreground hover:bg-muted max-md:size-12 max-md:bg-[var(--m-tile)] max-md:p-0"
                />
              }
            >
              <Filter className="size-4 max-md:size-[19px]" />
              <span className="max-md:hidden lg:max-xl:hidden">{t('filterByTags')}</span>
              {selectedTagIds.length > 0 && (
                <span className="ml-1 inline-flex items-center justify-center rounded-full bg-primary px-1.5 text-[10px] font-semibold text-primary-foreground max-md:absolute max-md:top-0 max-md:right-0 max-md:ml-0">
                  {selectedTagIds.length}
                </span>
              )}
            </PopoverTrigger>
            <PopoverContent align="start" className="w-72 gap-1 p-2">
              {allTags.length === 0 ? (
                <p className="px-3 py-4 text-center text-sm text-muted-foreground">{t('noTagsYet')}</p>
              ) : (
                <div className="max-h-72 overflow-y-auto">
                  {allTags.map((tag) => (
                    <label
                      key={tag.id}
                      className="flex min-h-10 cursor-pointer items-center gap-3 rounded-xl px-3 py-2 transition-colors hover:bg-field"
                    >
                      <Checkbox
                        checked={selectedTagIds.includes(tag.id)}
                        onCheckedChange={() => toggleTagFilter(tag.id)}
                        aria-label={`Filtrar por ${tag.name}`}
                      />
                      <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} />
                      <span className="truncate text-sm text-popover-foreground">{tag.name}</span>
                    </label>
                  ))}
                </div>
              )}
              {(canEditSettings || selectedTagIds.length > 0) && (
                <div className="flex items-center justify-between">
                  {canEditSettings && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setTagFilterOpen(false);
                        setTagsManagerOpen(true);
                      }}
                    >
                      Gerenciar
                    </Button>
                  )}
                  {selectedTagIds.length > 0 && (
                    <Button variant="ghost" size="sm" onClick={clearTagFilters} className="ml-auto">
                      {t('clearAll')}
                    </Button>
                  )}
                </div>
              )}
            </PopoverContent>
          </Popover>
        </div>
        <div className="flex shrink-0 items-center gap-2 max-md:hidden">
          <DropdownMenu>
            <DropdownMenuTrigger aria-label="Mais opções" className="flex size-11 items-center justify-center rounded-full bg-card lg:size-9 text-foreground transition-colors hover:bg-muted data-popup-open:bg-muted">
              <MoreHorizontal className="size-[18px]" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-52">
              <DropdownMenuItem disabled={!canEdit} onClick={() => setImportOpen(true)}>
                <Upload className="size-4" /> Importar contatos
              </DropdownMenuItem>
              {canEditSettings && (
                <DropdownMenuItem onClick={() => setCustomFieldsOpen(true)}>
                  <SlidersHorizontal className="size-4" /> {t('customFieldsBtn')}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          <GatedButton
            canAct={canEdit}
            gateReason="adicionar ou importar contatos"
            onClick={openAddForm}
            className="h-11 rounded-full px-5 lg:h-9 lg:px-4"
          >
            <Plus className="size-4" />
            {t('addContactBtn')}
          </GatedButton>
        </div>
      </PageBar>

        {/* Active tag-filter chips */}
        {selectedTagIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {selectedTagIds.map((id) => {
              const tag = tagsMap[id];
              if (!tag) return null;
              return (
                <span
                  key={id}
                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium"
                  style={{
                    backgroundColor: tag.color + '20',
                    color: tag.color,
                  }}
                >
                  {tag.name}
                  <button
                    onClick={() => toggleTagFilter(id)}
                    aria-label={`Remover o filtro ${tag.name}`}
                    className="hover:opacity-70"
                  >
                    <X className="size-3" />
                  </button>
                </span>
              );
            })}
            <button
              onClick={clearTagFilters}
              className="text-xs text-muted-foreground hover:text-foreground px-1"
            >
              {t('clearAll')}
            </button>
          </div>
        )}

      {/* Bulk action bar: rises from the bottom while rows are picked. */}
      {selected.size > 0 && createPortal(
        <div className="bulk-bar fixed bottom-6 max-lg:bottom-28 left-1/2 z-40 flex -translate-x-1/2 items-center gap-1 rounded-full bg-[#1c2430] py-1.5 pr-1.5 pl-5 text-sm text-white shadow-[0_16px_40px_rgb(15_23_42/30%)] max-md:hidden">
          <span className="pr-3 font-medium whitespace-nowrap">{t('selectedCount', { count: selected.size })}</span>
          <button
            type="button"
            disabled={!canEdit || loadingManualPipelines}
            onClick={() => void openBulkPipelinePicker()}
            className="flex h-9 items-center gap-2 rounded-full px-4 whitespace-nowrap transition-colors hover:bg-white/15 disabled:opacity-50"
          >
            {loadingManualPipelines ? <Loader2 className="size-4 animate-spin" /> : <GitBranch className="size-4" />}
            Enviar para funil
          </button>
          <button
            type="button"
            disabled={!canEdit}
            onClick={() => setBulkDeleteOpen(true)}
            className="flex h-9 items-center gap-2 rounded-full px-4 whitespace-nowrap transition-colors hover:bg-red-500 disabled:opacity-50"
          >
            <Trash2 className="size-4" /> {t('deleteSelected')}
          </button>
          <button type="button" aria-label={t('clearSelection')} onClick={() => setSelected(new Set())} className="flex size-9 items-center justify-center rounded-full transition-colors hover:bg-white/15">
            <X className="size-4" />
          </button>
        </div>,
        document.body,
      )}

      {/* Phone: contact list */}
      <div className="md:hidden">
        {loading ? (
          <MobileContactListSkeleton />
        ) : contacts.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
            <Users className="size-8 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              {hasActiveFilters ? t('noContactsMatch') : t('noContactsYet')}
            </p>
          </div>
        ) : (
          <MobileContactList contacts={contacts} unnamed={t('unnamed')} onOpen={openDetail} />
        )}
      </div>

      {/* Phone: new contact */}
      {canEdit && (
        <button
          type="button"
          aria-label={t('addContactBtn')}
          onClick={openAddForm}
          className="bg-primary text-primary-foreground fixed right-4 bottom-[calc(92px+env(safe-area-inset-bottom))] z-40 flex size-14 items-center justify-center rounded-full shadow-[0_8px_24px_rgb(226_11_127_/_35%)] transition-transform active:scale-95 md:hidden"
        >
          <Plus className="size-6" />
        </button>
      )}

      <div className="max-md:hidden">
        {loading ? (
          <ContactTableSkeleton />
        ) : contacts.length === 0 ? (
          <div className="rounded-3xl bg-card px-6 py-20 text-center">
            <p className="text-lg font-semibold text-foreground">{hasActiveFilters ? t('noContactsMatch') : t('noContactsYet')}</p>
            {!hasActiveFilters && (
              <>
                <p className="mt-1 text-sm text-muted-foreground">Quem escrever no WhatsApp entra aqui sozinho.</p>
                <GatedButton canAct={canEdit} gateReason="adicionar ou importar contatos" onClick={openAddForm} className="mt-5 h-10 rounded-full px-5">
                  {t('addFirstContact')}
                </GatedButton>
              </>
            )}
          </div>
        ) : (
          <ContactTable
            contacts={contacts}
            selected={selected}
            unnamed={t('unnamed')}
            canEdit={canEdit}
            onToggle={toggleSelect}
            onToggleAll={toggleSelectAll}
            onOpen={openDetail}
            onEdit={(contact) => void openEditForm(contact)}
            onDelete={confirmDelete}
          />
        )}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between">
          <p className="text-xs text-muted-foreground">
            {t('showingPagination', {
              start: page * PAGE_SIZE + 1,
              end: Math.min((page + 1) * PAGE_SIZE, totalCount),
              total: totalCount
            })}
          </p>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="icon-sm"
              disabled={!hasPrev}
              onClick={() => setPage((p) => p - 1)}
              className="border-border text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30"
            >
              <ChevronLeft className="size-4" />
            </Button>
            <span className="text-xs text-muted-foreground px-2">
              {t('pageCount', { page: page + 1, total: totalPages })}
            </span>
            <Button
              variant="outline"
              size="icon-sm"
              disabled={!hasNext}
              onClick={() => setPage((p) => p + 1)}
              className="border-border text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30"
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
      )}

      {/* Contact Form Dialog */}
      <ContactForm
        open={formOpen}
        onOpenChange={setFormOpen}
        contact={editContact}
        contactTags={editContactTags}
        onSaved={() => {
          fetchContacts();
          fetchTags();
        }}
        onViewExisting={(id) => {
          setFormOpen(false);
          openDetail(id);
        }}
      />

      {/* Contact Detail Sheet */}
      <ContactDetailView
        open={detailOpen}
        onOpenChange={setDetailOpen}
        contactId={detailContactId}
        onUpdated={fetchContacts}
      />

      {/* Import Modal */}
      <ImportModal
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={fetchContacts}
      />

      {/* Custom Fields Manager (admin+) */}
      {canEditSettings && (
        <CustomFieldsManager
          open={customFieldsOpen}
          onOpenChange={setCustomFieldsOpen}
        />
      )}
      {canEditSettings && (
        <TagsManager
          open={tagsManagerOpen}
          onOpenChange={setTagsManagerOpen}
          tags={allTags}
          onChanged={fetchTags}
        />
      )}

      {/* Delete Confirmation */}
      <Dialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('deleteContactTitle')}</DialogTitle>
            <DialogDescription>
              {t('deleteContactDesc', { name: deleteTarget?.name || deleteTarget?.phone || '' })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeleteConfirmOpen(false)}
              className="border-border text-muted-foreground hover:bg-muted"
            >
              {t('cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={handleDelete}
              disabled={deleting}
            >
              {deleting && <Loader2 className="size-4 animate-spin" />}
              {t('deleteBtn')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk Delete Confirmation */}
      <Dialog open={bulkDeleteOpen} onOpenChange={setBulkDeleteOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {t('deleteBulkTitle')}
            </DialogTitle>
            <DialogDescription>
              {t('deleteBulkDesc', { count: selected.size })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setBulkDeleteOpen(false)}
              className="border-border text-muted-foreground hover:bg-muted"
            >
              {t('cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={handleBulkDelete}
              disabled={deleting}
            >
              {deleting && <Loader2 className="size-4 animate-spin" />}
              {t('deleteBtn')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={bulkPipelineOpen} onOpenChange={setBulkPipelineOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Enviar contatos para um funil manual</DialogTitle>
            <DialogDescription>
              {selected.size} contato(s) selecionado(s). Funis integrados não aparecem aqui.
              Contatos que já estão no funil escolhido serão ignorados.
            </DialogDescription>
          </DialogHeader>
          {manualPipelines.length === 0 ? (
            <p className="rounded-xl bg-muted/60 p-4 text-sm text-muted-foreground">
              Não há funis manuais disponíveis. Crie um funil do tipo Manual na página de Pipelines.
            </p>
          ) : (
            <div className="grid gap-4">
              <label className="grid gap-2 text-sm">
                Funil
                <AppSelect
                  value={targetPipelineId}
                  onChange={(next) => {
                    setTargetPipelineId(next);
                    setTargetStageId('');
                    setManualStages([]);
                  }}
                  className="h-10 rounded-md border border-border bg-background px-3 text-foreground"
                >
                  {manualPipelines.map((pipeline) => (
                    <option key={pipeline.id} value={pipeline.id}>{pipeline.name}</option>
                  ))}
                </AppSelect>
              </label>
              <label className="grid gap-2 text-sm">
                Etapa inicial
                <AppSelect
                  value={targetStageId}
                  onChange={(next) => setTargetStageId(next)}
                  disabled={manualStages.length === 0}
                  className="h-10 rounded-md border border-border bg-background px-3 text-foreground disabled:opacity-50"
                >
                  {manualStages.map((stage) => (
                    <option key={stage.id} value={stage.id}>{stage.name}</option>
                  ))}
                </AppSelect>
              </label>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setBulkPipelineOpen(false)}>
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={() => void handleBulkSendToPipeline()}
              disabled={sendingToPipeline || !targetPipelineId || !targetStageId}
            >
              {sendingToPipeline && <Loader2 className="size-4 animate-spin" />}
              Enviar contatos
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
