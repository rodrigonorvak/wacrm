'use client';

import { useEffect, useState } from 'react';

import { createClient } from '@/lib/supabase/client';

export interface ContactOption { id: string; name: string; color?: string }

/** The tags and custom fields of the company. */
export interface ContactOptions {
  tags: ContactOption[];
  fields: ContactOption[];
  loading: boolean;
  /** Name of a tag or field that still exists. */
  nameOf: (id: unknown) => string | undefined;
}

export function useContactOptions(accountId: string): ContactOptions {
  const [{ tags, fields, loading }, setState] = useState<Pick<ContactOptions, 'tags' | 'fields' | 'loading'>>({ tags: [], fields: [], loading: true });
  useEffect(() => {
    let gone = false;
    const db = createClient();
    const load = async () => {
      const [tagRows, fieldRows] = await Promise.all([
        db.from('tags').select('id, name, color').eq('account_id', accountId).order('name'),
        db.from('custom_fields').select('id, field_name').eq('account_id', accountId).order('field_name'),
      ]);
      if (gone) return;
      setState((before) => ({
        // Offline for a moment: what was already on screen stays.
        tags: tagRows.error ? before.tags : ((tagRows.data ?? []) as ContactOption[]),
        fields: fieldRows.error ? before.fields
          : ((fieldRows.data ?? []) as { id: string; field_name: string }[]).map(({ id, field_name }) => ({ id, name: field_name })),
        loading: false,
      }));
    };
    void load();
    // Back from the tab where a tag or field was just created.
    window.addEventListener('focus', load);
    return () => {
      gone = true;
      window.removeEventListener('focus', load);
    };
  }, [accountId]);
  return { tags, fields, loading, nameOf: (id) => [...tags, ...fields].find((item) => item.id === id)?.name };
}
