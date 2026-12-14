'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  BarChart3,
  FileText,
  FilePlus,
  LayoutTemplate,
  Loader2,
  Mail,
  Plus,
  Search,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { AutomationEmailHistory } from '@/components/email-campaigns/automation-email-history';
import { confirmAction } from "@/components/ui/confirm-dialog";

interface CampaignRow {
  id: string;
  name: string;
  subject: string;
  preheader: string;
  audience_type: 'all_contacts' | 'selected_contacts' | 'pipeline_stage';
  audience_contact_ids: string[];
  audience_member_count: number;
  status: 'draft' | 'scheduled' | 'sending' | 'sent' | 'failed' | 'archived';
  scheduled_at: string | null;
  sent_count: number;
  updated_at: string;
  sender: { id: string; name: string; from_email: string } | null;
}

export default function EmailCampaignsPage() {
  const t = useTranslations('EmailCampaigns');
  const locale = useLocale();
  const router = useRouter();
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [metrics, setMetrics] = useState({
    sent: 0,
    failed: 0,
    unsubscribed: 0,
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [tab, setTab] = useState<'campaigns' | 'automations'>('campaigns');
  const [statusFilter, setStatusFilter] = useState<
    CampaignRow['status'] | 'all'
  >('all');

  const loadCampaigns = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const response = await fetch('/api/email/campaigns', {
        cache: 'no-store',
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || t('loadFailed'));
      setCampaigns(payload.campaigns ?? []);
      setMetrics(payload.metrics ?? { sent: 0, failed: 0, unsubscribed: 0 });
    } catch (error) {
      setLoadError(true);
      toast.error(error instanceof Error ? error.message : t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadCampaigns();
  }, [loadCampaigns]);

  async function deleteDraft(campaign: CampaignRow) {
    if (!await confirmAction(t('deleteConfirm', { name: campaign.name }))) return;
    setDeletingId(campaign.id);
    try {
      const response = await fetch(`/api/email/campaigns/${campaign.id}`, {
        method: 'DELETE',
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || t('deleteFailed'));
      setCampaigns((current) =>
        current.filter((item) => item.id !== campaign.id)
      );
      toast.success(t('deleted'));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('deleteFailed'));
    } finally {
      setDeletingId(null);
    }
  }

  async function cancelSchedule(campaign: CampaignRow) {
    if (!await confirmAction(t('cancelScheduleConfirm', { name: campaign.name }))) {
      return;
    }
    setCancellingId(campaign.id);
    try {
      const response = await fetch(
        `/api/email/campaigns/${campaign.id}/cancel`,
        { method: 'POST' }
      );
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || t('cancelScheduleFailed'));
      }
      await loadCampaigns();
      toast.success(t('scheduleCancelled'));
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t('cancelScheduleFailed')
      );
    } finally {
      setCancellingId(null);
    }
  }

  function audienceLabel(campaign: CampaignRow): string {
    if (campaign.audience_type === 'all_contacts') return t('allContacts');
    if (campaign.audience_type === 'pipeline_stage')
      return t('pipelineAudienceCount', {
        count: campaign.audience_member_count,
      });
    return t('selectedContactsCount', {
      count: campaign.audience_member_count,
    });
  }

  const stats = [
    { key: 'statCampaigns', value: campaigns.length },
    { key: 'statSent', value: metrics.sent },
    { key: 'statFailed', value: metrics.failed },
    { key: 'statUnsubscribed', value: metrics.unsubscribed },
  ];
  const statusFilters: Array<CampaignRow['status'] | 'all'> = [
    'all',
    'draft',
    'scheduled',
    'sending',
    'sent',
    'failed',
    'archived',
  ];
  const normalizedSearch = searchQuery.trim().toLocaleLowerCase(locale);
  const filteredCampaigns = campaigns.filter((campaign) => {
    const matchesStatus =
      statusFilter === 'all' || campaign.status === statusFilter;
    const searchableText = [
      campaign.name,
      campaign.subject,
      campaign.sender?.name ?? '',
      campaign.sender?.from_email ?? '',
    ]
      .join(' ')
      .toLocaleLowerCase(locale);
    return (
      matchesStatus &&
      (!normalizedSearch || searchableText.includes(normalizedSearch))
    );
  });

  const statusTone: Record<CampaignRow['status'], string> = {
    draft: 'bg-muted-foreground/40',
    scheduled: 'bg-amber-500',
    sending: 'bg-sky-500',
    sent: 'bg-emerald-500',
    failed: 'bg-red-500',
    archived: 'bg-muted-foreground/25',
  };

  return (
    <div className="mx-auto w-full max-w-[960px] pt-2 pb-16">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-foreground text-xl font-semibold">{t('title')}</h1>
          <p className="text-muted-foreground mt-0.5 text-sm">{t('description')}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-warm-href="/broadcasts/email/senders"
            onClick={() => router.push('/broadcasts/email/senders')}
          >
            <Settings2 />
            {t('senders')}
          </Button>
          <Button type="button" size="sm" className="rounded-md" onClick={() => setChoosing(true)}>
            <Plus />
            {t('newCampaign')}
          </Button>
        </div>
      </header>

      <nav className="border-border mt-6 flex gap-6 border-b text-sm" aria-label={t('title')}>
        {(['campaigns', 'automations'] as const).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            aria-current={tab === key ? 'page' : undefined}
            className={`-mb-px border-b-2 pb-2.5 font-medium transition-colors ${
              tab === key
                ? 'border-foreground text-foreground'
                : 'text-muted-foreground hover:text-foreground border-transparent'
            }`}
          >
            {key === 'campaigns' ? t('statCampaigns') : t('automationTab')}
          </button>
        ))}
      </nav>

      {choosing && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('newCampaign')}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={(event) => {
            if (event.target === event.currentTarget) setChoosing(false);
          }}
        >
          <div className="bg-background crm-page-enter w-full max-w-lg rounded-lg p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-foreground text-base font-semibold">
                {t('chooseStartTitle')}
              </h2>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label={t('close')}
                onClick={() => setChoosing(false)}
              >
                <X />
              </Button>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {[
                { href: '/broadcasts/email/templates', icon: LayoutTemplate, title: t('startFromTemplate'), text: t('startFromTemplateDescription') },
                { href: '/broadcasts/email/new', icon: FilePlus, title: t('startFromScratch'), text: t('startFromScratchDescription') },
              ].map((option) => (
                <button
                  key={option.href}
                  type="button"
                  data-warm-href={option.href}
                  onClick={() => router.push(option.href)}
                  className="border-border hover:border-primary/50 hover:bg-primary/[0.03] rounded-md border p-4 text-left transition-colors"
                >
                  <option.icon className="text-primary size-5" />
                  <span className="text-foreground mt-3 block text-sm font-semibold">{option.title}</span>
                  <span className="text-muted-foreground mt-1 block text-[13px] leading-snug">{option.text}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'automations' ? (
        <div key="automations" className="crm-page-enter mt-6">
          <AutomationEmailHistory />
        </div>
      ) : (
        <div key="campaigns" className="crm-page-enter mt-6">
          {loading ? (
            <div className="bg-card border-border overflow-hidden rounded-lg border">
              {Array.from({ length: 3 }).map((_, index) => (
                <div key={index} className="border-border flex items-center gap-4 border-b px-5 py-4 last:border-0">
                  <div className="flex-1 space-y-2">
                    <div className="bg-muted h-4 w-48 animate-pulse rounded" />
                    <div className="bg-muted h-3 w-72 animate-pulse rounded" />
                  </div>
                  <div className="bg-muted h-5 w-20 animate-pulse rounded" />
                </div>
              ))}
            </div>
          ) : loadError ? (
            <div className="bg-card border-border rounded-lg border px-6 py-12 text-center">
              <p className="text-muted-foreground text-sm">{t('loadFailed')}</p>
              <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => void loadCampaigns()}>
                {t('retry')}
              </Button>
            </div>
          ) : campaigns.length === 0 ? (
            <div className="bg-card border-border flex flex-col items-center rounded-lg border px-6 py-16 text-center">
              <span className="bg-primary/10 text-primary flex size-12 items-center justify-center rounded-xl">
                <Mail className="size-6" />
              </span>
              <h2 className="text-foreground mt-4 font-semibold">{t('emptyTitle')}</h2>
              <p className="text-muted-foreground mt-1 max-w-sm text-sm">{t('emptyDescription')}</p>
              <Button type="button" size="sm" className="mt-5 rounded-md" onClick={() => setChoosing(true)}>
                <Plus />
                {t('newCampaign')}
              </Button>
            </div>
          ) : (
            <>
              <dl className="text-muted-foreground mb-5 flex flex-wrap gap-x-8 gap-y-2 text-sm">
                {stats.map((stat) => (
                  <div key={stat.key} className="flex items-baseline gap-2">
                    <dd className="text-foreground text-lg font-semibold tabular-nums">
                      {stat.value.toLocaleString(locale)}
                    </dd>
                    <dt>{t(stat.key)}</dt>
                  </div>
                ))}
              </dl>

              <div className="bg-card border-border overflow-hidden rounded-lg border">
                <div className="border-border flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-5 py-3">
                  <label className="flex min-w-[180px] flex-1 items-center gap-2">
                    <Search className="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(event) => setSearchQuery(event.target.value)}
                      placeholder={t('searchCampaigns')}
                      aria-label={t('searchCampaigns')}
                      className="text-foreground placeholder:text-muted-foreground min-w-0 flex-1 bg-transparent text-sm outline-none"
                    />
                  </label>
                  <div className="flex gap-1 overflow-x-auto" role="group" aria-label={t('filterByStatus')}>
                    {statusFilters.map((status) => {
                      const count =
                        status === 'all'
                          ? campaigns.length
                          : campaigns.filter((campaign) => campaign.status === status).length;
                      if (status !== 'all' && count === 0) return null;
                      return (
                        <button
                          key={status}
                          type="button"
                          aria-pressed={statusFilter === status}
                          onClick={() => setStatusFilter(status)}
                          className={`shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                            statusFilter === status
                              ? 'bg-foreground text-background'
                              : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                          }`}
                        >
                          {status === 'all' ? t('filterAll') : t(status)}
                          <span className="ml-1.5 opacity-60 tabular-nums">{count}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {filteredCampaigns.length === 0 ? (
                  <div className="px-6 py-12 text-center">
                    <p className="text-muted-foreground text-sm">{t('noCampaignMatches')}</p>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="mt-2"
                      onClick={() => {
                        setSearchQuery('');
                        setStatusFilter('all');
                      }}
                    >
                      {t('clearFilters')}
                    </Button>
                  </div>
                ) : (
                  <ul>
                    {filteredCampaigns.map((campaign) => {
                      const href =
                        campaign.status === 'draft'
                          ? `/broadcasts/email/${campaign.id}`
                          : `/broadcasts/email/${campaign.id}/report`;
                      const meta = [
                        campaign.sender?.name ?? t('senderMissing'),
                        audienceLabel(campaign),
                        campaign.scheduled_at
                          ? t('scheduledAt', { date: new Date(campaign.scheduled_at).toLocaleString(locale) })
                          : t('updatedAt', { date: new Date(campaign.updated_at).toLocaleDateString(locale) }),
                        campaign.sent_count > 0 ? t('sentCount', { count: campaign.sent_count }) : null,
                      ].filter(Boolean);
                      return (
                        <li
                          key={campaign.id}
                          className="border-border group hover:bg-muted/40 flex items-center gap-4 border-b px-5 py-3.5 transition-colors last:border-0"
                        >
                          <button
                            type="button"
                            data-warm-href={href}
                            onClick={() => router.push(href)}
                            className="flex min-w-0 flex-1 items-center gap-3 text-left"
                          >
                            {campaign.status === 'draft' ? (
                              <FileText className="text-muted-foreground size-4 shrink-0" />
                            ) : (
                              <BarChart3 className="text-muted-foreground size-4 shrink-0" />
                            )}
                            <span className="min-w-0">
                              <span className="text-foreground block truncate text-sm font-medium">
                                {campaign.name}
                                <span className="text-muted-foreground font-normal">
                                  {' — '}
                                  {campaign.subject || t('noSubject')}
                                </span>
                              </span>
                              <span className="text-muted-foreground mt-0.5 block truncate text-xs">
                                {meta.join(' · ')}
                              </span>
                            </span>
                          </button>
                          <span className="text-muted-foreground flex shrink-0 items-center gap-1.5 text-xs">
                            <span className={`size-1.5 rounded-full ${statusTone[campaign.status]}`} />
                            {t(campaign.status)}
                          </span>
                          <div className="flex w-8 shrink-0 justify-end">
                            {campaign.status === 'scheduled' && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                aria-label={t('cancelSchedule')}
                                onClick={() => void cancelSchedule(campaign)}
                                disabled={cancellingId === campaign.id}
                                className="opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                              >
                                {cancellingId === campaign.id ? <Loader2 className="animate-spin" /> : <X />}
                              </Button>
                            )}
                            {campaign.status === 'draft' && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                aria-label={t('delete')}
                                onClick={() => void deleteDraft(campaign)}
                                disabled={deletingId === campaign.id}
                                className="hover:text-destructive opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                              >
                                {deletingId === campaign.id ? <Loader2 className="animate-spin" /> : <Trash2 />}
                              </Button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
