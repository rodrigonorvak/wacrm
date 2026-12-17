'use client';

import { useEffect, useMemo, useState } from 'react';
import { Loader2, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { useAuth } from '@/hooks/use-auth';
import { createClient } from '@/lib/supabase/client';
import { PIPELINE_CARD_FIELDS, type PipelineCardField } from '@/lib/pipelines/card-fields';
import { Button } from '@/components/ui/button';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import type { PipelineCustomField } from '@/types';

/** Funnel settings: which data each lead has and what its card shows. Saves as you go. */
export function LeadFieldsEditor({
  pipelineId,
  visibleCardFields,
  onVisibleCardFieldsChange,
}: {
  pipelineId: string;
  visibleCardFields: PipelineCardField[];
  onVisibleCardFieldsChange: (fields: PipelineCardField[]) => void;
}) {
  const t = useTranslations('Pipelines.form');
  const supabase = useMemo(() => createClient(), []);
  const { accountId } = useAuth();
  const [fields, setFields] = useState<PipelineCustomField[]>([]);
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    let alive = true;
    void supabase
      .from('pipeline_custom_fields')
      .select('id, account_id, pipeline_id, field_name, show_on_card, position')
      .eq('pipeline_id', pipelineId)
      .order('position')
      .then(({ data }) => {
        if (alive) setFields((data ?? []) as PipelineCustomField[]);
      });
    return () => {
      alive = false;
    };
  }, [pipelineId, supabase]);

  async function add() {
    const fieldName = name.trim();
    if (!fieldName || !accountId || adding) return;
    setAdding(true);
    const { data, error } = await supabase
      .from('pipeline_custom_fields')
      .insert({ account_id: accountId, pipeline_id: pipelineId, field_name: fieldName, position: fields.length })
      .select('id, account_id, pipeline_id, field_name, show_on_card, position')
      .single();
    setAdding(false);
    if (error || !data) {
      toast.error(error?.code === '23505' ? 'Esse campo já existe neste funil.' : 'Não foi possível criar o campo.');
      return;
    }
    setFields((current) => [...current, data as PipelineCustomField]);
    setName('');
  }

  async function show(field: PipelineCustomField, visible: boolean) {
    const apply = (value: boolean) =>
      setFields((current) => current.map((item) => (item.id === field.id ? { ...item, show_on_card: value } : item)));
    apply(visible);
    const { error } = await supabase.from('pipeline_custom_fields').update({ show_on_card: visible }).eq('id', field.id);
    if (error) {
      apply(!visible);
      toast.error('Não foi possível salvar.');
    }
  }

  async function remove(field: PipelineCustomField) {
    const ok = await confirmAction({
      title: `Excluir o campo ${field.field_name}?`,
      description: 'O que já foi preenchido nele some de todos os leads deste funil.',
      confirmLabel: 'Excluir',
      destructive: true,
    });
    if (!ok) return;
    const { error } = await supabase.from('pipeline_custom_fields').delete().eq('id', field.id);
    if (error) {
      toast.error('Não foi possível excluir o campo.');
      return;
    }
    setFields((current) => current.filter((item) => item.id !== field.id));
  }

  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <h3 className="text-sm font-medium text-foreground">Dados do lead</h3>
        <span className="text-xs text-muted-foreground">No card</span>
      </div>
      <ul>
        {PIPELINE_CARD_FIELDS.map((field) => (
          <li key={field} className="flex min-h-11 items-center justify-between gap-4 text-sm">
            <span className="text-foreground">{t(`cardFieldOptions.${field}`)}</span>
            <Switch
              aria-label={`Mostrar ${t(`cardFieldOptions.${field}`)} no card`}
              checked={visibleCardFields.includes(field)}
              onCheckedChange={(on) =>
                onVisibleCardFieldsChange(
                  on ? [...visibleCardFields, field] : visibleCardFields.filter((item) => item !== field),
                )
              }
            />
          </li>
        ))}
        {fields.map((field) => (
          <li key={field.id} className="group flex min-h-11 items-center gap-2 text-sm">
            <span className="min-w-0 flex-1 truncate text-foreground">{field.field_name}</span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Excluir ${field.field_name}`}
              onClick={() => void remove(field)}
              className="text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-destructive max-lg:opacity-100"
            >
              <Trash2 className="size-4" />
            </Button>
            <Switch
              aria-label={`Mostrar ${field.field_name} no card`}
              checked={field.show_on_card}
              onCheckedChange={(on) => void show(field, on)}
            />
          </li>
        ))}
      </ul>
      <div className="mt-2 flex gap-2">
        <Input
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            void add();
          }}
          placeholder="Novo campo"
          aria-label="Nome do novo campo"
        />
        <Button type="button" size="lg" variant="outline" disabled={adding || !name.trim()} onClick={() => void add()}>
          {adding && <Loader2 className="size-4 animate-spin" />}
          Adicionar
        </Button>
      </div>
    </div>
  );
}
