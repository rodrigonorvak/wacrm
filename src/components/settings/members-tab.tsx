'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Plus, Trash2 } from 'lucide-react';

import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { confirmAction } from '@/components/ui/confirm-dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useTranslations } from 'next-intl';
import { RequireRole } from '@/components/auth/require-role';
import { useAuth } from '@/hooks/use-auth';
import { usePresence } from '@/hooks/use-presence';
import type { AccountRole } from '@/lib/auth/roles';
import { presenceLabel } from '@/lib/presence';
import { PRESENCE_DOT_CLASS } from '@/components/presence/presence-dot';
import { CreateMemberDialog } from './create-member-dialog';
import { SettingsBlock } from './settings-row';

function initialsOf(name: string) {
  const parts = name.replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?';
}

interface Member {
  user_id: string;
  full_name: string;
  email: string | null;
  avatar_url: string | null;
  role: AccountRole;
  joined_at: string;
}

interface Invitation {
  id: string;
  role: 'admin' | 'agent' | 'viewer';
  label: string | null;
  created_at: string;
  expires_at: string;
}

// These roles are translated via `useTranslations("Settings.roles")` where they are used.
const EDITABLE_ROLES: { value: AccountRole }[] = [
  { value: 'admin' },
  { value: 'agent' },
  { value: 'viewer' },
];

function fmtExpiresIn(iso: string, t: (key: string, values?: Record<string, string | number>) => string): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return t('expired');
  const days = Math.floor(ms / (24 * 60 * 60 * 1000));
  if (days >= 1) return t('expiresInDays', { days });
  const hours = Math.max(1, Math.floor(ms / (60 * 60 * 1000)));
  return t('expiresInHours', { hours });
}

/** Who has access to the account, and the invites still waiting. */
export function MembersTab() {
  const t = useTranslations('Settings.members');
  const tRoles = useTranslations('Settings.roles');
  const { user, canManageMembers } = useAuth();
  const { getPresence, getRow, now } = usePresence();

  const [members, setMembers] = useState<Member[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [loading, setLoading] = useState(true);

  const [createMemberOpen, setCreateMemberOpen] = useState(false);
  const [pendingMemberAction, setPendingMemberAction] = useState<string | null>(
    null,
  );

  const loadEverything = useCallback(async () => {
    try {
      const [mres, ires] = await Promise.all([
        fetch('/api/account/members', { cache: 'no-store' }),
        canManageMembers
          ? fetch('/api/account/invitations', { cache: 'no-store' })
          : Promise.resolve(null),
      ]);

      if (!mres.ok) {
        const payload = await mres.json().catch(() => ({}));
        toast.error(payload.error || 'Não foi possível carregar os membros');
        return;
      }
      const mdata = (await mres.json()) as { members: Member[] };
      setMembers(mdata.members);

      if (ires) {
        if (!ires.ok) {
          const payload = await ires.json().catch(() => ({}));
          toast.error(payload.error || 'Não foi possível carregar os convites');
          return;
        }
        const idata = (await ires.json()) as { invitations: Invitation[] };
        setInvitations(idata.invitations);
      } else {
        setInvitations([]);
      }
    } catch (err) {
      console.error('[MembersTab] load error:', err);
      toast.error('Não foi possível conectar ao servidor');
    } finally {
      setLoading(false);
    }
  }, [canManageMembers]);

  useEffect(() => {
    void loadEverything();
  }, [loadEverything]);

  async function handleRoleChange(member: Member, nextRole: AccountRole) {
    if (member.role === nextRole) return;
    // Optimistic update — flip the dropdown immediately so the UI
    // feels snappy. If the server PATCH fails we revert below so
    // the dropdown doesn't lie about the persisted state.
    const previousRole = member.role;
    setPendingMemberAction(member.user_id);
    setMembers((prev) =>
      prev.map((m) =>
        m.user_id === member.user_id ? { ...m, role: nextRole } : m,
      ),
    );
    try {
      const res = await fetch(`/api/account/members/${member.user_id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: nextRole }),
      });
      if (!res.ok) {
        // Revert the optimistic flip. The toast on its own wasn't
        // enough — the dropdown was left showing the new role
        // forever, so the next interaction operated on a wrong
        // baseline (re-trying the same change would no-op via the
        // `member.role === nextRole` guard at the top).
        setMembers((prev) =>
          prev.map((m) =>
            m.user_id === member.user_id ? { ...m, role: previousRole } : m,
          ),
        );
        const payload = await res.json().catch(() => ({}));
        toast.error(payload.error || 'Não foi possível mudar o papel');
        return;
      }
      toast.success(t('updatedToast', { name: member.full_name || t('unnamed'), role: tRoles(nextRole) }));
    } catch (err) {
      // Same revert on network failure.
      setMembers((prev) =>
        prev.map((m) =>
          m.user_id === member.user_id ? { ...m, role: previousRole } : m,
        ),
      );
      console.error('[MembersTab] role change error:', err);
      toast.error('Não foi possível conectar ao servidor');
    } finally {
      setPendingMemberAction(null);
    }
  }

  async function handleRemove(removingMember: Member) {
    setPendingMemberAction(removingMember.user_id);
    try {
      const res = await fetch(
        `/api/account/members/${removingMember.user_id}`,
        { method: 'DELETE' },
      );
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        toast.error(payload.error || 'Não foi possível remover o membro');
        return;
      }
      toast.success(t('removedToast', { name: removingMember.full_name || t('unnamed') }));
      setMembers((prev) =>
        prev.filter((m) => m.user_id !== removingMember.user_id),
      );
    } catch (err) {
      console.error('[MembersTab] remove error:', err);
      toast.error('Não foi possível conectar ao servidor');
    } finally {
      setPendingMemberAction(null);
    }
  }

  async function handleRevoke(invite: Invitation) {
    try {
      const res = await fetch(`/api/account/invitations/${invite.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        toast.error(payload.error || 'Não foi possível revogar o convite');
        return;
      }
      toast.success(t('revokedToast'));
      setInvitations((prev) => prev.filter((i) => i.id !== invite.id));
    } catch (err) {
      console.error('[MembersTab] revoke error:', err);
      toast.error('Não foi possível conectar ao servidor');
    }
  }

  async function confirmRemove(member: Member) {
    const ok = await confirmAction({
      title: `Remover ${member.full_name || member.email || t('unnamed')}?`,
      description: 'A pessoa sai desta conta na hora. O login dela não é excluído.',
      confirmLabel: t('removeBtn'),
      destructive: true,
    });
    if (ok) await handleRemove(member);
  }

  return (
    <SettingsBlock
      title={t('title')}
      action={
        <RequireRole min="admin">
          <Button variant="outline" onClick={() => setCreateMemberOpen(true)}>
            <Plus className="size-4" />
            {t('createMember')}
          </Button>
        </RequireRole>
      }
    >
      {loading ? (
        <div className="space-y-2" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="crm-skeleton h-14 rounded-2xl" />
          ))}
        </div>
      ) : (
        <ul className="-mx-3">
          {members.map((member) => {
            const isSelf = member.user_id === user?.id;
            const canChange = canManageMembers && member.role !== 'owner' && !isSelf;
            const isBusy = pendingMemberAction === member.user_id;
            const presence = getPresence(member.user_id);
            const presenceText = presenceLabel(presence, getRow(member.user_id)?.last_seen_at ?? null, now);
            const name = member.full_name || member.email || t('unnamed');
            return (
              <li
                key={member.user_id}
                className="group flex items-center gap-x-3.5 gap-y-2 rounded-2xl px-3 py-2.5 max-md:flex-wrap transition-colors hover:bg-field/60"
              >
                <div className="relative shrink-0">
                  <Avatar className="size-11">
                    {member.avatar_url ? <AvatarImage src={member.avatar_url} alt="" /> : null}
                    <AvatarFallback className="bg-field text-sm font-medium text-foreground">{initialsOf(name)}</AvatarFallback>
                  </Avatar>
                  {presence !== 'offline' && (
                    <span className={`absolute right-0 bottom-0 size-3 rounded-full ring-2 ring-card ${PRESENCE_DOT_CLASS[presence]}`} />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground">
                    {name}
                    {isSelf && <span className="font-normal text-muted-foreground"> ({t('you').toLowerCase()})</span>}
                  </p>
                  <p className="truncate text-sm text-muted-foreground">{member.email ?? presenceText}</p>
                </div>
                <span className="w-48 shrink-0 truncate text-sm text-muted-foreground max-md:hidden">{presenceText}</span>
                {canChange ? (
                  <Select
                    value={member.role}
                    onValueChange={(v) => v && handleRoleChange(member, v as AccountRole)}
                  >
                    <SelectTrigger size="sm" className="w-36 shrink-0 max-md:order-last max-md:ml-[58px] max-md:w-[calc(100%-58px)]" disabled={isBusy} aria-label={`Função de ${name}`}>
                      <SelectValue>{tRoles(member.role)}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {EDITABLE_ROLES.map((r) => (
                        <SelectItem key={r.value} value={r.value}>
                          {tRoles(r.value)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <span className="w-36 shrink-0 pl-3 text-sm text-muted-foreground max-md:w-auto">{tRoles(member.role)}</span>
                )}
                <span className={canManageMembers ? 'flex w-9 shrink-0 max-md:w-auto' : 'hidden'}>
                  {canChange && (
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled={isBusy}
                      onClick={() => void confirmRemove(member)}
                      aria-label={`Remover ${name}`}
                      className="text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-destructive max-lg:opacity-100"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {invitations.length > 0 && (
        <div className="mt-8">
          <h3 className="mb-2 text-base font-semibold text-foreground">{t('pendingInvitations')}</h3>
          <ul className="-mx-3">
            {invitations.map((inv) => (
              <li key={inv.id} className="flex items-center gap-4 rounded-2xl px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground">{inv.label || t('untitledInvite')}</p>
                  <p className="truncate text-sm text-muted-foreground">
                    {tRoles(inv.role)} · {fmtExpiresIn(inv.expires_at, t)}
                  </p>
                </div>
                <Button variant="ghost" onClick={() => handleRevoke(inv)}>
                  {t('revoke')}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <CreateMemberDialog
        open={createMemberOpen}
        onOpenChange={setCreateMemberOpen}
        onCreated={loadEverything}
      />
    </SettingsBlock>
  );
}
