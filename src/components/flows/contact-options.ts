'use client';

import { useEffect, useMemo, useState } from 'react';

import { needsPerson } from '@/lib/flows/actions';
import type { FlowChannel } from '@/lib/flows/types';
import { createClient } from '@/lib/supabase/client';

export interface ContactOption { id: string; name: string; color?: string }
export interface PipelineOption extends ContactOption {
  /** `manual`: only a person can put someone there, it asks for a value or a date. */
  stages: (ContactOption & { manual: boolean })[];
  /** Sends conversions to Meta. */
  meta: boolean;
}

interface Loaded {
  tags: ContactOption[];
  fields: ContactOption[];
  /** By user, and by the profile the deals point to. */
  members: (ContactOption & { profile: string })[];
  pipelines: PipelineOption[];
  flows: (ContactOption & { channel: FlowChannel; status: string })[];
}

/** What exists in the company to choose from. */
export interface ContactOptions extends Loaded {
  loading: boolean;
  /** Name of something that still exists. */
  nameOf: (id: unknown) => string | undefined;
}

const NOTHING: Loaded = { tags: [], fields: [], members: [], pipelines: [], flows: [] };

export function useContactOptions(accountId: string): ContactOptions {
  const [state, setState] = useState<Loaded & { loading: boolean }>({ ...NOTHING, loading: true });
  useEffect(() => {
    let gone = false;
    const db = createClient();
    const load = async () => {
      const [tags, fields, members, pipelines, flows, meta] = await Promise.all([
        db.from('tags').select('id, name, color').eq('account_id', accountId).order('name'),
        db.from('custom_fields').select('id, field_name').eq('account_id', accountId).order('field_name'),
        db.from('profiles').select('id, user_id, full_name').eq('account_id', accountId).order('full_name'),
        db.from('pipelines').select('id, name, pipeline_stages(id, name, position, stage_type)').eq('account_id', accountId).order('created_at'),
        db.from('flows').select('id, name, channel, status').eq('account_id', accountId).neq('status', 'archived').order('name'),
        db.from('meta_integrations').select('pipeline_id').eq('account_id', accountId).eq('is_active', true),
      ]);
      if (gone) return;
      // Offline for a moment: what was already on screen stays.
      const read = <Row, Item>({ data, error }: { data: unknown; error: unknown }, before: Item[], turn: (row: Row) => Item) =>
        (error ? before : ((data ?? []) as Row[]).map(turn));
      const toMeta = new Set(((meta.data ?? []) as { pipeline_id: string }[]).map((row) => row.pipeline_id));
      setState((before) => ({
        tags: read(tags, before.tags, (row: ContactOption) => row),
        fields: read(fields, before.fields, (row: { id: string; field_name: string }) => ({ id: row.id, name: row.field_name })),
        members: read(members, before.members, (row: { id: string; user_id: string; full_name: string | null }) => ({ id: row.user_id, profile: row.id, name: row.full_name || 'Sem nome' })),
        pipelines: read(pipelines, before.pipelines, (row: { id: string; name: string; pipeline_stages: { id: string; name: string; position: number; stage_type: string | null }[] | null }) => ({
          id: row.id, name: row.name, meta: toMeta.has(row.id),
          stages: [...(row.pipeline_stages ?? [])].sort((a, b) => a.position - b.position).map((stage) => ({ id: stage.id, name: stage.name, manual: needsPerson(stage) })),
        })),
        flows: read(flows, before.flows, (row: { id: string; name: string; channel: FlowChannel | null; status: string }) => ({ ...row, channel: row.channel ?? 'whatsapp' })),
        loading: false,
      }));
    };
    void load();
    // Back from the tab where something was just created.
    window.addEventListener('focus', load);
    return () => {
      gone = true;
      window.removeEventListener('focus', load);
    };
  }, [accountId]);

  return useMemo(() => {
    const names = new Map<unknown, string>([
      ...[...state.tags, ...state.fields, ...state.members, ...state.pipelines, ...state.flows].map(({ id, name }): [string, string] => [id, name]),
      ...state.members.map(({ profile, name }): [string, string] => [profile, name]),
      ...state.pipelines.flatMap(({ stages }) => stages.map(({ id, name }): [string, string] => [id, name])),
    ]);
    return { ...state, nameOf: (id) => names.get(id) };
  }, [state]);
}
