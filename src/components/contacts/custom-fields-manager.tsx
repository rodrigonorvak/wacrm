'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { CustomField } from '@/types';
import { NameList } from './name-list';

/**
 * The extra fields every contact has. Only the list of fields lives here; each
 * contact's values are filled in on the contact. The database also refuses
 * changes from who is not an admin.
 */
export function CustomFieldsManager({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useTranslations('Contacts.customFields');
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
        </DialogHeader>
        {open && <FieldList />}
      </DialogContent>
    </Dialog>
  );
}

function FieldList() {
  const t = useTranslations('Contacts.customFields');
  const supabase = useMemo(() => createClient(), []);
  const { user, accountId } = useAuth();
  const [fields, setFields] = useState<CustomField[] | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.from('custom_fields').select('*').order('field_name');
    setFields((data as CustomField[] | null) ?? []);
  }, [supabase]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- set after the request
    if (accountId) void load();
  }, [accountId, load]);

  const taken = (name: string, exceptId?: string) => {
    const clash = (fields ?? []).some((f) => f.id !== exceptId && f.field_name.toLowerCase() === name.toLowerCase());
    if (clash) toast.error(t('toastDuplicate', { name }));
    return clash;
  };

  return (
    <NameList
      items={fields ?? []}
      loading={!fields}
      nameOf={(field) => field.field_name}
      empty={t('empty')}
      placeholder={t('fieldName')}
      onCreate={async (name) => {
        if (!accountId || !user) {
          toast.error(t('toastNoAccount'));
          return false;
        }
        if (taken(name)) return false;
        const { error } = await supabase
          .from('custom_fields')
          .insert({ field_name: name, field_type: 'text', user_id: user.id, account_id: accountId });
        if (error) {
          toast.error(t('toastCreateFailed'));
          return false;
        }
        await load();
        return true;
      }}
      onRename={async (field, name) => {
        if (taken(name, field.id)) return false;
        const { error } = await supabase.from('custom_fields').update({ field_name: name }).eq('id', field.id);
        if (error) {
          toast.error(t('toastRenameFailed'));
          return false;
        }
        await load();
        return true;
      }}
      onDelete={async (field) => {
        const ok = await confirmAction({
          title: `Excluir o campo ${field.field_name}?`,
          description: 'O valor salvo em todos os contatos também some. Não dá para desfazer.',
          confirmLabel: 'Excluir',
          destructive: true,
        });
        if (!ok) return;
        const { error } = await supabase.from('custom_fields').delete().eq('id', field.id);
        if (error) toast.error(t('toastDeleteFailed'));
        else await load();
      }}
    />
  );
}
