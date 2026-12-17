'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';

import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useTranslations } from 'next-intl';
import { SettingsRow } from './settings-row';

const MIN_PASSWORD = 8;

export function PasswordForm() {
  const t = useTranslations('Settings.profile');
  const { profile } = useAuth();
  const supabase = createClient();

  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile?.email) {
      toast.error(t('cannotChangeNoEmail'));
      return;
    }
    if (next.length < MIN_PASSWORD) {
      setConfirmError(t('passwordTooShort', { min: MIN_PASSWORD }));
      return;
    }
    if (next !== confirm) {
      setConfirmError(t('passwordMismatch'));
      return;
    }
    setConfirmError(null);
    setSaving(true);

    try {
      // Supabase doesn't expose a "verify password without issuing a
      // session" API, so we re-authenticate with the provided current
      // password. If it matches, the session refreshes silently; if it
      // doesn't, we abort before calling updateUser.
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: profile.email,
        password: current,
      });
      if (signInError) {
        toast.error(t('currentPasswordIncorrect'));
        return;
      }

      const { error: updateError } = await supabase.auth.updateUser({
        password: next,
      });
      if (updateError) {
        toast.error(t('passwordUpdateFailed', { message: updateError.message }));
        return;
      }

      setCurrent('');
      setNext('');
      setConfirm('');
      setOpen(false);
      toast.success(t('passwordUpdated'));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro desconhecido';
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <SettingsRow
      title={t('passwordTitle')}
      description={t('passwordDesc', { min: MIN_PASSWORD })}
      action={
        <Button type="button" variant="outline" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
          {open ? t('cancel') : t('changePassword')}
        </Button>
      }
    >
      {open && (
        <form onSubmit={onSubmit} className="crm-page-enter mt-5 max-w-sm space-y-4">
          {(
            [
              ['current-password', t('currentPassword'), current, setCurrent, 'current-password'],
              ['new-password', t('newPassword'), next, setNext, 'new-password'],
              ['confirm-password', t('confirmPassword'), confirm, setConfirm, 'new-password'],
            ] as const
          ).map(([id, label, value, set, autoComplete], index) => (
            <div key={id} className="space-y-2">
              <Label htmlFor={id}>{label}</Label>
              <Input
                id={id}
                type="password"
                value={value}
                onChange={(event) => set(event.target.value)}
                autoComplete={autoComplete}
                minLength={index === 0 ? undefined : MIN_PASSWORD}
                autoFocus={index === 0}
                disabled={saving}
                required
              />
            </div>
          ))}
          {confirmError && <p className="text-sm text-destructive">{confirmError}</p>}
          <Button type="submit" size="lg" disabled={saving || !current || !next || !confirm}>
            {saving && <Loader2 className="size-4 animate-spin" />}
            {saving ? t('updating') : t('updatePassword')}
          </Button>
        </form>
      )}
    </SettingsRow>
  );
}
