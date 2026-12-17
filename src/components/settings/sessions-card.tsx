'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';

import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { SettingsRow } from './settings-row';
import { useTranslations } from 'next-intl';

export function SessionsCard() {
  const t = useTranslations('Settings.profile');
  const supabase = createClient();
  const [signingOut, setSigningOut] = useState(false);

  const signOutEverywhere = async () => {
    const ok = await confirmAction({
      title: t('signOutConfirmTitle'),
      description: t('signOutConfirmDesc'),
      confirmLabel: t('signOutEverywhere'),
    });
    if (!ok) return;
    setSigningOut(true);
    try {
      // "global" ends the session on every device, this one included.
      const { error } = await supabase.auth.signOut({ scope: 'global' });
      if (error) {
        toast.error(t('signOutFailed', { message: error.message }));
        return;
      }
      window.location.href = '/login';
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro desconhecido');
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <SettingsRow
      title={t('sessionsTitle')}
      description={t('sessionsDesc')}
      action={
        <Button type="button" variant="outline" disabled={signingOut} onClick={() => void signOutEverywhere()}>
          {signingOut && <Loader2 className="size-4 animate-spin" />}
          {t('signOutAll')}
        </Button>
      }
    />
  );
}
