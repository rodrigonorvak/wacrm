'use client';

/** Triggers of "Eventos de contato": what each one asks, and the conditions they all accept. */

import { CalendarDays, Contact, Plus, SquarePen, Tag, TagX, Trash2, UserPlus, type LucideIcon } from 'lucide-react';

import { cn } from '@/lib/utils';
import {
  MAX_CONDITIONS, MAX_DATE_DAYS, SYSTEM_FIELDS, conditionReady, conditionsOf,
} from '@/lib/flows/contact-trigger';
import type {
  ContactCondition, ContactDateTriggerConfig, ContactTriggerId, CustomFieldTriggerConfig, SystemField, SystemFieldTriggerConfig, TagTriggerConfig,
} from '@/lib/flows/types';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Block, Choice, FIELD, Toggle } from './comment-setup';
import type { ContactOption, ContactOptions } from './contact-options';

export const CONTACT_ICON: Record<ContactTriggerId, LucideIcon> = {
  contact_created: UserPlus,
  custom_field_changed: SquarePen,
  system_field_changed: Contact,
  tag_added: Tag,
  tag_removed: TagX,
  contact_date: CalendarDays,
};

const SYSTEM = Object.entries(SYSTEM_FIELDS).map(([id, name]) => ({ id, name }));
const GONE = 'Item apagado';

const OPERATORS: Record<ContactCondition['operator'], string> = {
  equals: 'é igual a',
  not_equals: 'é diferente de',
  contains: 'contém',
  present: 'está preenchido',
  absent: 'está vazio',
};
const TAG_OPERATORS: Partial<typeof OPERATORS> = { present: 'está no contato', absent: 'não está no contato' };

export function Pick({ label, value, options, onChange, empty, placeholder, className }: {
  label: string;
  value: string;
  options: ContactOption[];
  onChange: (id: string) => void;
  /** Shown instead of the list when there is nothing to choose. */
  empty?: React.ReactNode;
  placeholder: string;
  className?: string;
}) {
  if (options.length === 0 && !value && empty) return <p className="text-muted-foreground text-[13px] leading-relaxed">{empty}</p>;
  return (
    <Select value={value} onValueChange={(id) => id && onChange(id as string)}>
      <SelectTrigger size="sm" aria-label={label} className={cn('border-input w-full bg-[var(--flow-card)] data-[size=sm]:h-10 data-[size=sm]:rounded-md', className)}>
        <SelectValue>{(id: string) => (id ? options.find((item) => item.id === id)?.name ?? GONE : <span className="text-muted-foreground">{placeholder}</span>)}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {options.map(({ id, name }) => <SelectItem key={id} value={id}>{name}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

const Where = ({ what }: { what: string }) => (
  <>
    {what}{' '}
    <a href="/contacts" target="_blank" rel="noreferrer" className="text-primary hover:underline">Criar em Contatos</a>
  </>
);
export const noTags = <Where what="A empresa ainda não tem etiquetas." />;
const noFields = <Where what="A empresa ainda não tem campos do usuário." />;

interface FormProps {
  type: ContactTriggerId;
  config: Record<string, unknown>;
  onChange: (patch: Record<string, unknown>) => void;
  options: ContactOptions;
  instagram: boolean;
}

export function ContactTriggerForm({ type, config, onChange, options, instagram }: FormProps) {
  return (
    <>
      <EventFields type={type} config={config} onChange={onChange} options={options} instagram={instagram} />
      <Conditions conditions={conditionsOf(config)} onChange={(conditions) => onChange({ conditions })} options={options} />
      <p className="text-muted-foreground mt-3 text-xs leading-relaxed">
        {type === 'contact_date' ? 'Começa no horário marcado, de Brasília.' : 'Começa em até 1 minuto depois do evento.'}{' '}
        Se a pessoa estiver em outro fluxo ou com alguém da equipe, espera a vez por até 24 horas.
      </p>
      <p className="text-muted-foreground text-xs leading-relaxed">
        {instagram ? 'Vale para contatos que já têm conversa no Instagram. Ele' : 'Vale para contatos com telefone. O WhatsApp'} só entrega mensagens de fluxo a quem escreveu para você nas últimas 24 horas. Para os outros, valem os blocos que não enviam mensagem, como etiqueta e condição.
      </p>
    </>
  );
}

function EventFields({ type, config, onChange, options, instagram }: FormProps) {
  switch (type) {
    case 'contact_created':
      return (
        <Block>
          <p className="text-sm leading-relaxed">{instagram
            ? 'Vale para quem entra no CRM pelo Instagram, na primeira conversa.'
            : 'Vale para todo contato novo com telefone: por mensagem, formulário, cadastro manual, importação ou integração.'}</p>
        </Block>
      );
    case 'custom_field_changed':
      return (
        <Block>
          <p className="mb-2.5 text-sm">O campo do usuário</p>
          <Pick
            label="Campo do usuário" value={(config as Partial<CustomFieldTriggerConfig>).field_id ?? ''} options={options.fields}
            onChange={(field_id) => onChange({ field_id })} empty={!options.loading && noFields} placeholder="Escolha o campo"
          />
        </Block>
      );
    case 'system_field_changed':
      return (
        <Block>
          <p className="mb-2.5 text-sm">O campo do sistema</p>
          <Pick
            label="Campo do sistema" value={(config as Partial<SystemFieldTriggerConfig>).field ?? ''} options={SYSTEM}
            onChange={(field) => onChange({ field })} placeholder="Escolha o campo"
          />
        </Block>
      );
    case 'tag_added':
    case 'tag_removed':
      return <TagFields config={config as Partial<TagTriggerConfig>} onChange={onChange} options={options} />;
    case 'contact_date':
      return <DateFields config={config as Partial<ContactDateTriggerConfig>} onChange={onChange} options={options} />;
  }
}

function TagFields({ config, onChange, options }: {
  config: Partial<TagTriggerConfig>;
  onChange: (patch: Partial<TagTriggerConfig>) => void;
  options: ContactOptions;
}) {
  const chosen = config.tag_ids ?? [];
  // A chosen tag that was deleted still shows, so it can be taken out.
  const gone = options.loading ? [] : chosen.filter((id) => !options.tags.some((tag) => tag.id === id)).map((id) => ({ id, name: GONE }));
  const list: ContactOption[] = [...options.tags, ...gone];
  return (
    <>
      <Choice name="tags" checked={config.tags === 'chosen'} onSelect={() => onChange({ tags: 'chosen' })} label="uma etiqueta específica">
        {list.length === 0 && !options.loading ? <p className="text-muted-foreground text-[13px]">{noTags}</p> : (
          <div className="flex max-h-60 flex-wrap gap-1.5 overflow-y-auto">
            {list.map(({ id, name, color }) => {
              const on = chosen.includes(id);
              return (
                <button
                  key={id} type="button" aria-pressed={on}
                  onClick={() => onChange({ tag_ids: on ? chosen.filter((other) => other !== id) : [...chosen, id] })}
                  className={cn('flex h-9 max-w-full items-center gap-2 rounded-md border px-3 text-[13px] transition-colors', on ? 'border-primary bg-primary-soft' : 'border-input hover:border-primary bg-[var(--flow-card)]')}
                >
                  <span className="size-2.5 shrink-0 rounded-full" style={{ background: color ?? 'var(--flow-line)' }} aria-hidden />
                  <span className="truncate">{name}</span>
                </button>
              );
            })}
          </div>
        )}
        {chosen.length > 1 && <p className="text-muted-foreground mt-2 text-xs">Basta uma delas.</p>}
      </Choice>
      <Choice name="tags" checked={config.tags !== 'chosen'} onSelect={() => onChange({ tags: 'any' })} label="qualquer etiqueta" />
    </>
  );
}

const CREATED = 'created_at';

function DateFields({ config, onChange, options }: {
  config: Partial<ContactDateTriggerConfig>;
  onChange: (patch: Partial<ContactDateTriggerConfig>) => void;
  options: ContactOptions;
}) {
  const days = config.days ?? 0;
  return (
    <>
      <Block>
        <p className="mb-2.5 text-sm">A data do contato</p>
        <Pick
          label="Data do contato" value={config.source === CREATED ? CREATED : config.field_id ?? ''} placeholder="Escolha o campo com a data"
          options={[{ id: CREATED, name: 'Data de entrada no CRM' }, ...options.fields]}
          onChange={(id) => onChange(id === CREATED ? { source: CREATED, field_id: '' } : { source: 'custom_field', field_id: id })}
        />
        {config.source !== CREATED && (
          <p className="text-muted-foreground mt-2 text-xs leading-relaxed">
            O campo precisa ter a data no formato 31/12/2026. Outros textos são ignorados.
          </p>
        )}
      </Block>
      <Block>
        <p className="mb-2.5 text-sm">Quando começar</p>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <input
            type="number" min={0} max={MAX_DATE_DAYS} value={days} aria-label="Quantos dias" className={cn(FIELD, 'h-10 w-20')}
            onChange={(e) => onChange({ days: Math.min(MAX_DATE_DAYS, Math.max(0, Math.trunc(Number(e.target.value)) || 0)) })}
          />
          {days === 1 ? 'dia' : 'dias'}
          <Pick
            label="Antes ou depois" value={config.when ?? 'before'} placeholder="" className="w-28"
            options={[{ id: 'before', name: 'antes' }, { id: 'after', name: 'depois' }]}
            onChange={(when) => onChange({ when: when as ContactDateTriggerConfig['when'] })}
          />
          <label className="flex basis-full items-center gap-2">
            às
            <input type="time" value={config.time ?? ''} aria-label="Horário" className={cn(FIELD, 'h-10 w-28')} onChange={(e) => onChange({ time: e.target.value })} />
          </label>
        </div>
        {days === 0 && <p className="text-muted-foreground mt-2 text-xs">Com 0, começa no próprio dia.</p>}
      </Block>
      <Toggle label="Repetir todo ano" on={Boolean(config.yearly)} onChange={(yearly) => onChange({ yearly })}>
        <p className="text-muted-foreground text-xs leading-relaxed">Vale só o dia e o mês, como em um aniversário. Quem nasceu em 29/02 conta em 28/02 nos anos sem esse dia.</p>
      </Toggle>
    </>
  );
}

function Conditions({ conditions, onChange, options }: {
  conditions: ContactCondition[];
  onChange: (conditions: ContactCondition[]) => void;
  options: ContactOptions;
}) {
  const set = (at: number, patch: Partial<ContactCondition>) =>
    onChange(conditions.map((item, i) => (i === at ? { ...item, ...patch } : item)));
  const add = (subject: ContactCondition['subject'], key: string) =>
    onChange([...conditions, { subject, key, operator: subject === 'tag' ? 'present' : 'equals' }]);
  return (
    <div className="mt-4 flex flex-col gap-2">
      {conditions.length > 0 && <h4 className="mb-1 text-[15px] font-medium">{conditions.length > 1 ? 'Só se todas forem verdade' : 'Só se'}</h4>}
      {conditions.map((condition, i) => {
        const { subject, key, operator, value } = condition;
        const names = subject === 'tag' ? TAG_OPERATORS : OPERATORS;
        const title = subject === 'tag' ? 'Etiqueta' : subject === 'system_field' ? SYSTEM_FIELDS[key as SystemField] : options.nameOf(key) ?? (options.loading ? '' : GONE);
        return (
          <div key={i} className="flow-in">
            <Block>
              <div className="mb-2 flex min-h-8 items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-sm">{title}</span>
                <button type="button" onClick={() => onChange(conditions.filter((_, at) => at !== i))} aria-label={`Remover condição: ${title}`} className="text-muted-foreground hover:text-foreground -mr-1 flex size-8 items-center justify-center">
                  <Trash2 className="size-4" />
                </button>
              </div>
              <div className="flex flex-col gap-2">
                {subject === 'tag' && (
                  <Pick label="Etiqueta da condição" value={key} options={options.tags} onChange={(id) => set(i, { key: id })} empty={!options.loading && noTags} placeholder="Escolha a etiqueta" />
                )}
                <Pick
                  label="Como comparar" value={operator} placeholder="" onChange={(id) => set(i, { operator: id as ContactCondition['operator'] })}
                  options={Object.entries(names).map(([id, name]) => ({ id, name: name! }))}
                />
                {subject !== 'tag' && operator !== 'present' && operator !== 'absent' && (
                  <input value={value ?? ''} maxLength={200} placeholder="Escreva o valor" aria-label={`Valor de ${title}`} aria-invalid={!conditionReady(condition)} onChange={(e) => set(i, { value: e.target.value })} className={cn(FIELD, 'h-10')} />
                )}
              </div>
            </Block>
          </div>
        );
      })}
      {conditions.length < MAX_CONDITIONS && (
        <DropdownMenu>
          <DropdownMenuTrigger className="text-primary flex min-h-9 items-center gap-1.5 self-start text-sm hover:underline">
            <Plus className="size-4" /> Condição
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-80 w-64">
            <DropdownMenuGroup>
              <DropdownMenuLabel className="text-muted-foreground px-2 py-1.5 text-xs font-normal">Filtros gerais</DropdownMenuLabel>
              <DropdownMenuItem onClick={() => add('tag', '')} className="gap-2.5 py-2"><Tag className="size-4" /> Etiqueta</DropdownMenuItem>
              {options.fields.map(({ id, name }) => (
                <DropdownMenuItem key={id} onClick={() => add('custom_field', id)} className="gap-2.5 py-2"><SquarePen className="size-4" /> <span className="truncate">{name}</span></DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel className="text-muted-foreground px-2 py-1.5 text-xs font-normal">Campos do sistema</DropdownMenuLabel>
              {SYSTEM.map(({ id, name }) => (
                <DropdownMenuItem key={id} onClick={() => add('system_field', id)} className="gap-2.5 py-2"><Contact className="size-4" /> {name}</DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

/** One line under the trigger. `nameOf` is missing where the names were not loaded. */
export function contactTriggerDetail(id: ContactTriggerId, config: Record<string, unknown>, nameOf?: ContactOptions['nameOf']): string {
  const count = conditionsOf(config).length;
  const more = count ? ` · ${count} ${count === 1 ? 'condição' : 'condições'}` : '';
  const field = (key: unknown) => (nameOf ? nameOf(key) ?? GONE : 'Um campo');
  switch (id) {
    case 'contact_created':
      return `Uma vez por contato${more}`;
    case 'custom_field_changed':
      return (config.field_id ? field(config.field_id) : 'Escolha o campo') + more;
    case 'system_field_changed':
      return (SYSTEM_FIELDS[config.field as SystemField] ?? 'Escolha o campo') + more;
    case 'tag_added':
    case 'tag_removed': {
      const { tags, tag_ids = [] } = config as Partial<TagTriggerConfig>;
      if (tags !== 'chosen') return `Qualquer etiqueta${more}`;
      if (!tag_ids.length) return `Escolha a etiqueta${more}`;
      return (nameOf ? tag_ids.map((tag) => nameOf(tag) ?? GONE).join(', ') : tag_ids.length > 1 ? `${tag_ids.length} etiquetas` : '1 etiqueta') + more;
    }
    case 'contact_date': {
      const { source, field_id, days = 0, when, time, yearly } = config as Partial<ContactDateTriggerConfig>;
      if (source !== CREATED && !field_id) return 'Escolha a data';
      const date = source === CREATED ? 'entrada no CRM' : nameOf ? field(field_id) : 'uma data do contato';
      const day = days === 0 ? 'No dia de' : `${days} ${days === 1 ? 'dia' : 'dias'} ${when === 'before' ? 'antes de' : 'depois de'}`;
      return `${day} ${date}, às ${time}${yearly ? ' · todo ano' : ''}${more}`;
    }
  }
}
