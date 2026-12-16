'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { toast } from 'sonner';
import { Camera, Building2, Loader2, Upload, Trash2, Mail, CircleAlert } from 'lucide-react';

import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from '@/components/ui/avatar';
import { useLocale, useTranslations } from 'next-intl';
import { SettingsPanelHead } from './settings-panel-head';

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const ALLOWED_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

// Rough email shape check — the real validator is Supabase Auth, which
// rejects anything malformed when we call updateUser({ email }). We
// just want to stop obvious typos before making a network call.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function ProfileForm() {
  const t = useTranslations('Settings.profile');
  const tRoles = useTranslations('Settings.roles');
  const locale = useLocale();
  const {
    user,
    profile,
    account,
    accountId,
    canEditSettings,
    refreshProfile,
  } = useAuth();
  const role = profile?.role ?? 'user';
  const roleLabels: Record<string, string> = {
    owner: tRoles('owner'),
    admin: tRoles('admin'),
    agent: tRoles('agent'),
    viewer: tRoles('viewer'),
    user: tRoles('user'),
  };
  const supabase = createClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const companyLogoInputRef = useRef<HTMLInputElement>(null);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [pendingAvatar, setPendingAvatar] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [removeAvatar, setRemoveAvatar] = useState(false);
  const [saving, setSaving] = useState(false);
  const [emailChangePending, setEmailChangePending] = useState(false);
  const [companyLogoFile, setCompanyLogoFile] = useState<File | null>(null);
  const [companyLogoPreview, setCompanyLogoPreview] = useState<string | null>(null);
  const [removeCompanyLogo, setRemoveCompanyLogo] = useState(false);
  const [savingCompanyLogo, setSavingCompanyLogo] = useState(false);

  // Seed form state once the profile loads.
  useEffect(() => {
    if (!profile) return;
    setFullName(profile.full_name ?? '');
    setEmail(profile.email ?? '');
  }, [profile]);

  // Cleanup object URLs to avoid leaks.
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      if (companyLogoPreview) URL.revokeObjectURL(companyLogoPreview);
    };
  }, [companyLogoPreview]);

  const currentAvatar =
    previewUrl ?? (!removeAvatar ? profile?.avatar_url ?? null : null);
  const currentCompanyLogo =
    companyLogoPreview ?? (!removeCompanyLogo ? account?.logo_url ?? null : null);

  const initial = (fullName || profile?.full_name || profile?.email || 'U')
    .charAt(0)
    .toUpperCase();

  const onPickFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // reset so the same file can be re-picked
    if (!file) return;

    if (!ALLOWED_MIME.has(file.type)) {
      toast.error(t('unsupportedImage'), {
        description: t('unsupportedImageDesc'),
      });
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      toast.error(t('imageTooLarge'), {
        description: t('imageTooLargeDesc'),
      });
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPendingAvatar(file);
    setPreviewUrl(URL.createObjectURL(file));
    setRemoveAvatar(false);
  };

  const onRemoveAvatar = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPendingAvatar(null);
    setPreviewUrl(null);
    setRemoveAvatar(true);
  };

  const onPickCompanyLogo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!ALLOWED_MIME.has(file.type)) {
      toast.error(t('companyLogoUnsupportedImage'));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error(t('companyLogoImageTooLarge'));
      return;
    }

    if (companyLogoPreview) URL.revokeObjectURL(companyLogoPreview);
    setCompanyLogoFile(file);
    setCompanyLogoPreview(URL.createObjectURL(file));
    setRemoveCompanyLogo(false);
  };

  const saveCompanyLogo = async () => {
    if (!accountId || !canEditSettings) return;

    setSavingCompanyLogo(true);
    try {
      let logoUrl = account?.logo_url ?? null;
      if (companyLogoFile) {
        const extension = companyLogoFile.type.split('/')[1] || 'png';
        const path = `${accountId}/company-logo-${Date.now()}.${extension}`;
        const { error: uploadError } = await supabase.storage
          .from('account-logos')
          .upload(path, companyLogoFile, {
            cacheControl: '31536000',
            contentType: companyLogoFile.type,
          });
        if (uploadError) throw uploadError;
        logoUrl = supabase.storage.from('account-logos').getPublicUrl(path)
          .data.publicUrl;
      } else if (removeCompanyLogo) {
        logoUrl = null;
      } else {
        return;
      }

      const { error: updateError } = await supabase
        .from('accounts')
        .update({ logo_url: logoUrl })
        .eq('id', accountId);
      if (updateError) throw updateError;

      setCompanyLogoFile(null);
      setCompanyLogoPreview(null);
      setRemoveCompanyLogo(false);
      await refreshProfile();
      toast.success(t('companyLogoSaved'));
    } catch (error) {
      toast.error(t('companyLogoSaveFailed', {
        message: error instanceof Error ? error.message : 'Erro desconhecido',
      }));
    } finally {
      setSavingCompanyLogo(false);
    }
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !profile) return;

    const trimmedName = fullName.trim();
    if (!trimmedName) {
      toast.error(t('nameRequired'));
      return;
    }
    const trimmedEmail = email.trim();
    if (!EMAIL_RE.test(trimmedEmail)) {
      toast.error(t('invalidEmail'));
      return;
    }

    setSaving(true);
    try {
      let nextAvatarUrl: string | null = profile.avatar_url ?? null;

      // Upload a newly-staged image, if any.
      if (pendingAvatar) {
        const {
          data: { user: authenticatedUser },
          error: authError,
        } = await supabase.auth.getUser();
        if (authError || !authenticatedUser) {
          throw new Error(
            t('uploadFailed', {
              message: authError?.message ?? 'No authenticated user',
            }),
          );
        }

        const ext =
          pendingAvatar.name.split('.').pop()?.toLowerCase() || 'png';
        const path = `${authenticatedUser.id}/avatar-${Date.now()}.${ext}`;
        const { error: uploadError } = await supabase.storage
          .from('avatars')
          .upload(path, pendingAvatar, {
            cacheControl: '3600',
            contentType: pendingAvatar.type,
          });
        if (uploadError) {
          throw new Error(t('uploadFailed', { message: uploadError.message }));
        }
        const {
          data: { publicUrl },
        } = supabase.storage.from('avatars').getPublicUrl(path);
        nextAvatarUrl = publicUrl;
      } else if (removeAvatar) {
        nextAvatarUrl = null;
      }

      // Persist name + avatar to profiles.
      const { error: updateError } = await supabase
        .from('profiles')
        .update({
          full_name: trimmedName,
          avatar_url: nextAvatarUrl,
        })
        .eq('user_id', user.id);
      if (updateError) {
        throw new Error(t('saveFailed', { message: updateError.message }));
      }

      // Email change goes through Supabase Auth, which emails a
      // confirmation to both the old and new addresses. We don't
      // touch profiles.email — Supabase will push the change there
      // after the user clicks the link (handled by the handle_new_user
      // trigger pattern in production deployments).
      let emailSent = false;
      if (trimmedEmail.toLowerCase() !== profile.email.toLowerCase()) {
        const { error: emailError } = await supabase.auth.updateUser({
          email: trimmedEmail,
        });
        if (emailError) {
          // Partial success: name/avatar saved but email didn't.
          toast.success(t('profileSaved'));
          toast.error(t('emailChangeFailed', { message: emailError.message }));
          setSaving(false);
          await refreshProfile();
          return;
        }
        emailSent = true;
      }

      setEmailChangePending(emailSent);
      setPendingAvatar(null);
      setPreviewUrl(null);
      setRemoveAvatar(false);
      await refreshProfile();

      toast.success(
        emailSent
          ? t('profileSavedEmailCheck')
          : t('profileSaved'),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro desconhecido';
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const dirty =
    !!profile &&
    (fullName.trim() !== (profile.full_name ?? '') ||
      email.trim().toLowerCase() !== (profile.email ?? '').toLowerCase() ||
      pendingAvatar !== null ||
      removeAvatar);

  const joined = user?.created_at
    ? new Date(user.created_at).toLocaleDateString(locale, {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : '—';

  return (
    <section className="max-w-3xl animate-in fade-in-50 duration-200">
      <SettingsPanelHead
        title={t('title')}
        description={t('description')}
        className="max-lg:hidden"
      />
      <form onSubmit={onSubmit} className="space-y-5">
        {/* Phone: the photo is the button that changes it. */}
        <div className="flex flex-col items-center pt-1 pb-2 text-center lg:hidden">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={saving}
            aria-label={currentAvatar ? t('changePhoto') : t('uploadPhoto')}
            className="relative rounded-full transition-transform active:scale-95"
          >
            <Avatar className="size-28">
              {currentAvatar ? <AvatarImage src={currentAvatar} alt="" /> : null}
              <AvatarFallback className="bg-primary text-[40px] font-medium text-white">{initial}</AvatarFallback>
            </Avatar>
            <span className="absolute right-0 bottom-0 flex size-10 items-center justify-center rounded-full bg-[var(--foreground)] text-[var(--background)] ring-4 ring-[var(--background)]">
              <Camera className="size-[18px]" strokeWidth={1.9} />
            </span>
          </button>
          <p className="mt-4 max-w-full truncate text-[22px] leading-tight font-semibold tracking-tight text-foreground">
            {fullName || profile?.email}
          </p>
          <p className="mt-1 text-[14px] text-muted-foreground">
            {[roleLabels[role] ?? role, account?.name].filter(Boolean).join(' · ')}
          </p>
          {currentAvatar && (
            <button type="button" onClick={onRemoveAvatar} disabled={saving} className="mt-1 h-10 px-4 text-[13px] font-medium text-muted-foreground">
              Remover foto
            </button>
          )}
        </div>
        <div className="divide-y divide-border border-y border-border">
          <div className="grid gap-3 py-5 max-lg:hidden sm:grid-cols-[180px_minmax(0,1fr)] sm:items-start">
            <div>
              <p className="text-sm font-medium text-foreground">{t('photoSection')}</p>
              <p className="mt-1 text-xs text-muted-foreground">{t('photoHint')}</p>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <Avatar size="lg" className="size-14">
                {currentAvatar ? (
                  <AvatarImage src={currentAvatar} alt={fullName || 'Avatar'} />
                ) : null}
                <AvatarFallback className="bg-primary/10 text-base text-primary">
                  {initial}
                </AvatarFallback>
              </Avatar>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={onPickFile}
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => fileInputRef.current?.click()}
                disabled={saving}
              >
                <Upload className="size-4" />
                {currentAvatar ? t('changePhoto') : t('uploadPhoto')}
              </Button>
              {currentAvatar && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={onRemoveAvatar}
                  disabled={saving}
                  className="text-muted-foreground hover:text-foreground"
                >
                  <Trash2 className="size-4" />
                  {t('remove')}
                </Button>
              )}
            </div>
          </div>

          <div className="grid gap-3 py-5 sm:grid-cols-[180px_minmax(0,1fr)] sm:items-center">
            <Label htmlFor="profile-full-name" className="text-foreground">
              {t('displayName')}
            </Label>
            <Input
              id="profile-full-name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Ada Lovelace"
              maxLength={120}
              disabled={saving}
              required
            />
          </div>

          <div className="grid gap-3 py-5 sm:grid-cols-[180px_minmax(0,1fr)] sm:items-start">
            <Label htmlFor="profile-email" className="pt-2 text-foreground">
              {t('email')}
            </Label>
            <div className="space-y-3">
              <Input
                id="profile-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={saving}
                required
              />
              {emailChangePending && (
                <p className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700">
                  <Mail className="mt-0.5 size-3.5 shrink-0" />
                  <span>
                    {t.rich('emailChangeHint', {
                      oldEmail: profile?.email || '',
                      newEmail: email,
                      bold: (chunks: React.ReactNode) => <strong>{chunks}</strong>
                    })}
                  </span>
                </p>
              )}
            </div>
          </div>

          <div className="grid gap-3 py-5 sm:grid-cols-[180px_minmax(0,1fr)] sm:items-start">
            <div>
              <p className="text-sm font-medium text-foreground">{t('accountDetails')}</p>
            </div>
            <dl className="grid grid-cols-1 gap-x-8 gap-y-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-muted-foreground">{t('role')}</dt>
                <dd className="mt-1 font-mono text-foreground">{roleLabels[role] ?? role}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">{t('joined')}</dt>
                <dd className="mt-1 text-foreground">{joined}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-muted-foreground">{t('userId')}</dt>
                <dd className="mt-1 break-all font-mono text-xs text-muted-foreground">{user?.id ?? '—'}</dd>
              </div>
            </dl>
          </div>
        </div>

        {!profile && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <CircleAlert className="size-4" />
            {t('loading')}
          </p>
        )}

        <div className="flex justify-end">
          <Button type="submit" disabled={saving || !dirty || !profile}>
            {saving ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                {t('saving')}
              </>
            ) : (
              t('saveChanges')
            )}
          </Button>
        </div>
      </form>

      <div className="mt-8 border-t border-border pt-6 max-lg:mt-3 max-lg:rounded-[26px] max-lg:border-0 max-lg:bg-card max-lg:p-5">
        <div className="mb-4">
          <h3 className="text-sm font-semibold text-foreground">
            {t('companyLogoTitle')}
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            {t('companyLogoDescription')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex h-16 w-40 items-center justify-center overflow-hidden rounded-md border border-border bg-muted px-3">
            {currentCompanyLogo ? (
              <Image
                unoptimized
                width={160}
                height={48}
                src={currentCompanyLogo}
                alt={account?.name || t('companyLogoTitle')}
                className="max-h-12 max-w-full object-contain"
              />
            ) : (
              <Building2 className="size-7 text-muted-foreground" />
            )}
          </div>
          {canEditSettings && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={companyLogoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={onPickCompanyLogo}
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => companyLogoInputRef.current?.click()}
                disabled={savingCompanyLogo}
              >
                <Upload className="size-4" />
                {account?.logo_url ? t('companyLogoChange') : t('companyLogoUpload')}
              </Button>
              {account?.logo_url && !removeCompanyLogo && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    if (companyLogoPreview) URL.revokeObjectURL(companyLogoPreview);
                    setCompanyLogoFile(null);
                    setCompanyLogoPreview(null);
                    setRemoveCompanyLogo(true);
                  }}
                  disabled={savingCompanyLogo}
                >
                  <Trash2 className="size-4" />
                  {t('companyLogoRemove')}
                </Button>
              )}
              <Button
                type="button"
                onClick={saveCompanyLogo}
                disabled={savingCompanyLogo || (!companyLogoFile && !removeCompanyLogo)}
              >
                {savingCompanyLogo ? t('saving') : t('companyLogoSave')}
              </Button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
