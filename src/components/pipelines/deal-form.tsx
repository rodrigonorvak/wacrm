'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ChevronDown, Loader2, MoreHorizontal } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { useAuth } from '@/hooks/use-auth';
import { createClient } from '@/lib/supabase/client';
import { findExistingContact } from '@/lib/contacts/dedupe';
import { moneyInput, parseMoney } from '@/lib/contracts/money';
import { isPaidStageName } from '@/lib/pipelines/paid-stage';
import { cn } from '@/lib/utils';
import { AppSelect } from '@/components/ui/app-select';
import { Button } from '@/components/ui/button';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { DateField, TimeField } from '@/components/ui/date-field';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { Contact, Deal, DealCustomFieldValue, DealStatus, PipelineCustomField, PipelineStage, Profile } from '@/types';
import { ContactPicker, contactLabel, type PickedContact } from './contact-picker';

interface DealFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  deal?: Deal | null;
  pipelineId: string;
  stages: PipelineStage[];
  defaultStageId?: string;
  /** Integrated funnels only take people who already exist. */
  allowCreateContact?: boolean;
  /** Opens the list that adds many contacts at once. */
  onPickMany?: () => void;
  onSaved: () => void;
}

/** Short window to create a lead, and the same one to edit it. */
export function DealForm(props: DealFormProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        {/* Mounted on open, so each lead starts from its own data. */}
        {props.open && <DealFormBody key={props.deal?.id ?? `new-${props.defaultStageId}`} {...props} />}
      </DialogContent>
    </Dialog>
  );
}

const isPurchase = (stage?: PipelineStage) => isPaidStageName(stage?.name) || stage?.stage_type === 'purchase';

function DealFormBody({
  onOpenChange,
  deal,
  pipelineId,
  stages,
  defaultStageId,
  allowCreateContact = false,
  onPickMany,
  onSaved,
}: DealFormProps) {
  const t = useTranslations('Pipelines.form');
  const supabase = useMemo(() => createClient(), []);
  const { accountId } = useAuth();

  const [contact, setContact] = useState<PickedContact | null>(
    deal?.contact ? { kind: 'existing', contact: deal.contact } : null,
  );
  const [email, setEmail] = useState('');
  const [title, setTitle] = useState(deal?.title ?? '');
  const [value, setValue] = useState(deal?.value ? moneyInput(deal.value) : '');
  const [stageId, setStageId] = useState(deal?.stage_id ?? (defaultStageId || stages[0]?.id || ''));
  const [assignedTo, setAssignedTo] = useState(deal?.assigned_to ?? '');
  const [closeDate, setCloseDate] = useState(deal?.expected_close_date ?? '');
  const [scheduledDate, setScheduledDate] = useState(deal?.scheduled_date ?? '');
  const [scheduledTime, setScheduledTime] = useState(deal?.scheduled_time?.slice(0, 5) ?? '');
  const [notes, setNotes] = useState(deal?.notes ?? '');
  const [customFields, setCustomFields] = useState<{ field: PipelineCustomField; value: string }[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [details, setDetails] = useState(!!deal);
  const [busy, setBusy] = useState(false);

  const stage = stages.find((item) => item.id === stageId);
  const purchase = isPurchase(stage);
  const schedule = stage?.stage_type === 'schedule';
  const contactName = !contact ? '' : contact.kind === 'new' ? contact.name.trim() : contactLabel(contact.contact);
  const leadTitle = title.trim() || contactName;
  // A lead whose contact was deleted can still be edited.
  const hasContact = !!contactName || (!!deal && !deal.contact);

  useEffect(() => {
    if (!accountId) return;
    let alive = true;
    void supabase
      .from('profiles')
      .select('id, user_id, full_name, email, account_id, account_role, created_at')
      .eq('account_id', accountId)
      .order('full_name')
      .then(({ data }) => {
        if (alive) setProfiles((data ?? []) as Profile[]);
      });
    return () => {
      alive = false;
    };
  }, [accountId, supabase]);

  const dealId = deal?.id;
  useEffect(() => {
    if (!accountId || !pipelineId) return;
    let alive = true;
    void (async () => {
      const [fields, values] = await Promise.all([
        supabase
          .from('pipeline_custom_fields')
          .select('id, account_id, pipeline_id, field_name, show_on_card, position')
          .eq('pipeline_id', pipelineId)
          .order('position'),
        dealId
          ? supabase.from('deal_custom_field_values').select('field_id, value').eq('deal_id', dealId)
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (!alive) return;
      if (fields.error || values.error) {
        toast.error('Não foi possível carregar os campos do funil.');
        return;
      }
      const saved = new Map(((values.data ?? []) as DealCustomFieldValue[]).map((item) => [item.field_id, item.value ?? '']));
      setCustomFields(
        ((fields.data ?? []) as PipelineCustomField[]).map((field) => ({ field, value: saved.get(field.id) ?? '' })),
      );
    })();
    return () => {
      alive = false;
    };
  }, [accountId, pipelineId, dealId, supabase]);

  /** The contact's id, creating the person first when needed. Null = stop, already told why. */
  async function resolveContactId(userId: string): Promise<string | null> {
    if (!contact) return null;
    if (contact.kind === 'existing') return contact.contact.id;
    const phone = contact.phone.trim();
    const duplicate = phone && accountId ? await findExistingContact(supabase, accountId, phone) : null;
    if (duplicate) {
      const { data } = await supabase.from('contacts').select('*').eq('id', duplicate.id).single();
      if (data) setContact({ kind: 'existing', contact: data as Contact });
      toast.error(
        data ? `Esse telefone já é de ${contactLabel(data as Contact)}. Confira e salve de novo.` : 'Já existe um contato com esse telefone.',
      );
      return null;
    }
    const { data, error } = await supabase
      .from('contacts')
      .insert({
        user_id: userId,
        account_id: accountId,
        name: contact.name.trim(),
        phone,
        email: email.trim() || null,
      })
      .select('*')
      .single();
    if (error || !data) {
      toast.error(error?.code === '23505' ? 'Já existe um contato com esse telefone.' : 'Não foi possível criar o contato.');
      return null;
    }
    // Saved: trying again after a later failure must not create the person twice.
    setContact({ kind: 'existing', contact: data as Contact });
    return data.id as string;
  }

  async function saveDeal(): Promise<string | null> {
    const payload = {
      title: leadTitle,
      value: parseMoney(value) || 0,
      currency: 'BRL',
      pipeline_id: pipelineId,
      stage_id: stageId,
      assigned_to: assignedTo || null,
      notes: notes.trim() || null,
      expected_close_date: closeDate || null,
      ...(schedule && scheduledDate && scheduledTime
        ? { scheduled_date: scheduledDate, scheduled_time: scheduledTime }
        : {}),
    };
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.user) {
      toast.error(t('toastNotSignedIn'));
      return null;
    }
    if (!accountId) {
      toast.error(t('toastNotLinked'));
      return null;
    }
    const contactId = contact ? await resolveContactId(session.user.id) : null;
    if (contact && !contactId) return null;

    if (deal) {
      const response = await fetch(`/api/deals/${deal.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, ...(contactId ? { contact_id: contactId } : {}) }),
      });
      if (response.ok) return deal.id;
      toast.error(t('toastFailedSave'));
      return null;
    }
    const { data, error } = await supabase
      .from('deals')
      .insert({ ...payload, contact_id: contactId, user_id: session.user.id, account_id: accountId, status: 'open' })
      .select('id')
      .single();
    if (error || !data) {
      toast.error(t('toastFailedCreate'));
      return null;
    }
    return data.id as string;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !leadTitle || !hasContact || !stageId) return;
    if (purchase && !(parseMoney(value) > 0)) {
      toast.error(t('paidAmountRequired'));
      return;
    }
    if (schedule && deal?.stage_id !== stageId && (!scheduledDate || !scheduledTime)) {
      toast.error(t('scheduledDateTimeRequired'));
      return;
    }
    setBusy(true);
    try {
      const savedId = await saveDeal();
      if (!savedId) return;
      const { error } = customFields.length
        ? await supabase.from('deal_custom_field_values').upsert(
            customFields.map((item) => ({
              account_id: accountId,
              pipeline_id: pipelineId,
              deal_id: savedId,
              field_id: item.field.id,
              value: item.value.trim() || null,
              updated_at: new Date().toISOString(),
            })),
            { onConflict: 'deal_id,field_id' },
          )
        : { error: null };
      if (error) toast.warning('O lead foi salvo, mas os campos do funil não.');
      else toast.success(deal ? t('toastUpdated') : t('toastCreated'));
      onOpenChange(false);
      onSaved();
    } catch {
      toast.error(deal ? t('toastFailedSave') : t('toastFailedCreate'));
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(status: DealStatus) {
    if (!deal) return;
    setBusy(true);
    const { error } = await supabase.from('deals').update({ status }).eq('id', deal.id);
    setBusy(false);
    if (error) {
      toast.error(t('toastFailedStatus'));
      return;
    }
    toast.success(t(status === 'won' ? 'toastMarkedWon' : status === 'lost' ? 'toastMarkedLost' : 'toastReopened'));
    onOpenChange(false);
    onSaved();
  }

  async function remove() {
    if (!deal) return;
    const ok = await confirmAction({
      title: t('deletePrompt'),
      description: 'O contato e a conversa continuam no CRM. Não dá para desfazer.',
      confirmLabel: t('deleteDeal'),
      destructive: true,
    });
    if (!ok) return;
    setBusy(true);
    const { error } = await supabase.from('deals').delete().eq('id', deal.id);
    setBusy(false);
    if (error) {
      toast.error(t('toastFailedDelete'));
      return;
    }
    toast.success(t('toastDeleted'));
    onOpenChange(false);
    onSaved();
  }

  return (
    <form onSubmit={submit} className="contents">
      <DialogHeader>
        <DialogTitle>{deal ? t('editDeal') : t('newDeal')}</DialogTitle>
      </DialogHeader>

      <div className="space-y-6">
        <ContactPicker accountId={accountId} value={contact} onChange={setContact} allowCreate={allowCreateContact || !!deal} />

        <div className="grid grid-cols-2 gap-4">
          <div className="min-w-0 space-y-2">
            <Label htmlFor="deal-stage">{t('stage')}</Label>
            <AppSelect
              id="deal-stage"
              value={stageId}
              onChange={(next) => {
                // What was typed is the estimate; the paid amount has to be told again.
                if (isPurchase(stages.find((item) => item.id === next)) && !purchase) setValue('');
                setStageId(next);
              }}
            >
              {stages.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </AppSelect>
          </div>
          <div className="min-w-0 space-y-2">
            <Label htmlFor="deal-value">{t(purchase ? 'paidAmount' : 'value')}</Label>
            <div className="relative">
              <span className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-sm text-muted-foreground">R$</span>
              <Input
                id="deal-value"
                inputMode="decimal"
                value={value}
                onChange={(event) => setValue(event.target.value)}
                placeholder="0,00"
                className="pl-11"
              />
            </div>
          </div>
        </div>

        {schedule && (
          <div className="crm-page-enter grid grid-cols-2 gap-4">
            <div className="min-w-0 space-y-2">
              <Label htmlFor="deal-scheduled-date">Data</Label>
              <DateField id="deal-scheduled-date" value={scheduledDate} onChange={setScheduledDate} />
            </div>
            <div className="min-w-0 space-y-2">
              <Label htmlFor="deal-scheduled-time">Horário</Label>
              <TimeField id="deal-scheduled-time" value={scheduledTime} onChange={setScheduledTime} />
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            aria-expanded={details}
            onClick={() => setDetails((current) => !current)}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground"
          >
            Mais detalhes
            <ChevronDown className={cn('size-4 text-muted-foreground transition-transform', details && 'rotate-180')} />
          </button>
          {!deal && !contact && onPickMany && (
            <button
              type="button"
              onClick={onPickMany}
              className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              Adicionar vários contatos
            </button>
          )}
        </div>

        {details && (
          <div className="crm-page-enter space-y-5">
            <div className="space-y-2">
              <Label htmlFor="deal-title">{t('title')}</Label>
              <Input
                id="deal-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder={contactName || 'Nome do contato'}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="min-w-0 space-y-2">
                <Label htmlFor="deal-owner">{t('assignedTo')}</Label>
                <AppSelect id="deal-owner" value={assignedTo} onChange={setAssignedTo}>
                  <option value="">{t('unassigned')}</option>
                  {profiles.map((profile) => (
                    <option key={profile.id} value={profile.id}>
                      {profile.full_name || profile.email}
                    </option>
                  ))}
                </AppSelect>
              </div>
              <div className="min-w-0 space-y-2">
                <Label htmlFor="deal-close">Previsão</Label>
                <DateField id="deal-close" value={closeDate} onChange={setCloseDate} placeholder="Sem data" clearable />
              </div>
            </div>
            {contact?.kind === 'new' && (
              <div className="space-y-2">
                <Label htmlFor="deal-contact-email">E-mail</Label>
                <Input id="deal-contact-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} />
              </div>
            )}
            {customFields.map(({ field, value: fieldValue }) => (
              <div key={field.id} className="space-y-2">
                <Label htmlFor={`deal-custom-${field.id}`}>{field.field_name}</Label>
                <Input
                  id={`deal-custom-${field.id}`}
                  value={fieldValue}
                  onChange={(event) =>
                    setCustomFields((current) =>
                      current.map((item) => (item.field.id === field.id ? { ...item, value: event.target.value } : item)),
                    )
                  }
                />
              </div>
            ))}
            <div className="space-y-2">
              <Label htmlFor="deal-notes">{t('notes')}</Label>
              <Textarea id="deal-notes" value={notes} onChange={(event) => setNotes(event.target.value)} className="min-h-24" />
            </div>
          </div>
        )}
      </div>

      <DialogFooter>
        {deal && (
          <DropdownMenu>
            <DropdownMenuTrigger
              disabled={busy}
              aria-label="Mais ações"
              className="flex size-11 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-field hover:text-foreground sm:mr-auto max-sm:order-last max-sm:w-full"
            >
              <MoreHorizontal className="size-5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {deal.status !== 'won' && <DropdownMenuItem onClick={() => void changeStatus('won')}>{t('markAsWon')}</DropdownMenuItem>}
              {deal.status !== 'lost' && <DropdownMenuItem onClick={() => void changeStatus('lost')}>{t('markAsLost')}</DropdownMenuItem>}
              {deal.status && deal.status !== 'open' && (
                <DropdownMenuItem onClick={() => void changeStatus('open')}>{t('reopenDeal')}</DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={() => void remove()}>
                {t('deleteDeal')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
          {t('cancel')}
        </Button>
        <Button type="submit" disabled={busy || !leadTitle || !hasContact || !stageId}>
          {busy && <Loader2 className="size-4 animate-spin" />}
          {deal ? t('saveChanges') : t('createDeal')}
        </Button>
      </DialogFooter>
    </form>
  );
}
