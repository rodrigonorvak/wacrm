'use client';

import { useRef, useState } from 'react';
import Image from 'next/image';
import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { Button } from '@/components/ui/button';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { MembersTab } from './members-tab';
import { SettingsBlock } from './settings-row';

const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

/** Company: its logo, shown on the colour it will sit on, and the team. */
export function CompanyPanel() {
  return (
    <div className="space-y-10 max-lg:space-y-3">
      <CompanyLogo />
      <MembersTab />
    </div>
  );
}

function CompanyLogo() {
  const t = useTranslations('Settings.profile');
  const { account, accountId, canEditSettings, refreshProfile } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const logo = account?.logo_url ?? null;

  const save = async (file: File | null) => {
    if (!accountId) return;
    if (file && !LOGO_TYPES.includes(file.type)) {
      toast.error(t('companyLogoUnsupportedImage'));
      return;
    }
    if (file && file.size > 5 * 1024 * 1024) {
      toast.error(t('companyLogoImageTooLarge'));
      return;
    }
    setSaving(true);
    try {
      const supabase = createClient();
      let logoUrl: string | null = null;
      if (file) {
        const path = `${accountId}/company-logo-${Date.now()}.${file.type.split('/')[1] || 'png'}`;
        const { error } = await supabase.storage
          .from('account-logos')
          .upload(path, file, { cacheControl: '31536000', contentType: file.type });
        if (error) throw error;
        logoUrl = supabase.storage.from('account-logos').getPublicUrl(path).data.publicUrl;
      }
      const { error } = await supabase.from('accounts').update({ logo_url: logoUrl }).eq('id', accountId);
      if (error) throw error;
      await refreshProfile();
      toast.success(t('companyLogoSaved'));
    } catch (error) {
      toast.error(
        t('companyLogoSaveFailed', { message: error instanceof Error ? error.message : 'Erro desconhecido' }),
      );
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    const ok = await confirmAction({
      title: 'Remover a logo da empresa?',
      description: 'O menu volta a mostrar a logo da Malybo.',
      confirmLabel: t('remove'),
      destructive: true,
    });
    if (ok) await save(null);
  };

  return (
    <SettingsBlock title={account?.name || t('companyLogoTitle')}>
      <div className="flex flex-wrap items-center gap-5">
        <div className="company-logo-stage flex h-24 w-60 items-center justify-center rounded-2xl px-6 max-sm:w-full">
          {logo ? (
            <Image src={logo} alt={account?.name ?? ''} width={200} height={56} unoptimized className="max-h-14 w-auto object-contain" />
          ) : (
            <Image src="/brand/malybo-logo.webp" alt="Malybo" width={160} height={44} className="h-auto w-36 object-contain" />
          )}
        </div>
        <div className="min-w-0 flex-1 basis-56">
          <p className="text-sm text-muted-foreground">{t('companyLogoDescription')}</p>
          {canEditSettings && (
            <div className="mt-3 flex gap-2">
              <Button variant="outline" disabled={saving} onClick={() => inputRef.current?.click()}>
                {saving && <Loader2 className="size-4 animate-spin" />}
                {logo ? t('companyLogoChange') : t('companyLogoUpload')}
              </Button>
              {logo && (
                <Button variant="ghost" disabled={saving} onClick={() => void remove()}>
                  {t('remove')}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={LOGO_TYPES.join(',')}
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void save(file);
        }}
      />
    </SettingsBlock>
  );
}
