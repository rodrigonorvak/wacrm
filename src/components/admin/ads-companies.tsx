'use client';

import { useState } from 'react';
import { toast } from 'sonner';

import { AppSelect } from '@/components/ui/app-select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { CrmCompany, PlatformAdAccount } from '@/lib/platform-ads';

/** Says of which company of the CRM each ad account is: it then shows on that dashboard. */
export function AdsCompanies({
  open,
  onOpenChange,
  accounts,
  companies,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accounts: PlatformAdAccount[];
  companies: CrmCompany[];
  onChanged: () => Promise<void>;
}) {
  const [saving, setSaving] = useState<{ account: string; company: string } | null>(null);

  const choose = async (account: PlatformAdAccount, company: string) => {
    setSaving({ account: account.id, company });
    const response = await fetch('/api/platform-admin/ads/companies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ account: account.id, company: company || null }),
    }).catch(() => null);
    if (response?.ok) {
      await onChanged();
      const name = companies.find((item) => item.id === company)?.name;
      toast.success(name ? `${account.name} agora aparece para ${name}.` : `${account.name} não aparece mais para empresas.`);
    } else {
      const data = await response?.json().catch(() => null);
      toast.error(data?.error ?? 'Não foi possível salvar.');
    }
    setSaving(null);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Quem vê cada conta</DialogTitle>
          <DialogDescription>
            A empresa escolhida vê a Visão geral desta conta no dashboard dela, quando houver campanha rodando.
          </DialogDescription>
        </DialogHeader>
        <ul className="crm-stagger divide-y divide-border">
          {accounts.map((account) => (
            <li key={account.id} className="flex flex-col gap-2 py-3.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:gap-4">
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-medium break-words text-foreground">{account.name}</p>
                {account.portfolio && <p className="text-[13px] text-muted-foreground">{account.portfolio}</p>}
              </div>
              {account.source === 'platform' ? (
                <div className="w-full shrink-0 sm:w-60">
                  <AppSelect
                    aria-label={`Empresa que vê ${account.name}`}
                    className="h-11"
                    value={saving?.account === account.id ? saving.company : (account.crmCompanyId ?? '')}
                    disabled={saving !== null}
                    onChange={(company) => void choose(account, company)}
                  >
                    <option value="">Nenhuma empresa</option>
                    {companies.map((company) => (
                      <option key={company.id} value={company.id}>
                        {company.name}
                      </option>
                    ))}
                  </AppSelect>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Conectada por {account.company}</p>
              )}
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
