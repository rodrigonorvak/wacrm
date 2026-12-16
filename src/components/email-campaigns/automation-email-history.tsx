'use client';

import { useCallback, useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';

interface AutomationEmail {
  id: string;
  automation_name: string | null;
  recipient: string;
  subject: string | null;
  date: string;
  date_is_run_start: boolean;
}

export function AutomationEmailHistory() {
  const t = useTranslations('EmailCampaigns');
  const locale = useLocale();
  const [page, setPage] = useState(1);
  const [emails, setEmails] = useState<AutomationEmail[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);

  const load = useCallback(async (signal: AbortSignal) => {
    setLoading(true);
    setError(false);
    try {
      const response = await fetch(`/api/email/automation-history?page=${page}`, { signal, cache: 'no-store' });
      if (!response.ok) throw new Error(`Falha ao carregar o histórico da automação: ${response.status}`);
      const payload = await response.json() as { emails: AutomationEmail[]; hasMore: boolean };
      if (signal.aborted) return;
      setEmails(payload.emails);
      setHasMore(payload.hasMore);
    } catch (err) {
      if (signal.aborted) return;
      console.error('[automation-email-history] load failed:', err);
      setError(true);
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [page]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load, retry]);

  return (
    <section>
      <p className="text-muted-foreground mb-4 text-sm">{t('automationHistoryDescription')}</p>
      <div className="bg-card border-border overflow-hidden rounded-lg border">
        {loading ? (
          Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="border-border space-y-2 border-b px-5 py-4 last:border-0">
              <div className="bg-muted h-4 w-56 animate-pulse rounded" />
              <div className="bg-muted h-3 w-80 animate-pulse rounded" />
            </div>
          ))
        ) : error ? (
          <div className="px-6 py-12 text-center">
            <p className="text-muted-foreground text-sm">{t('automationHistoryError')}</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => setRetry((value) => value + 1)}>{t('retry')}</Button>
          </div>
        ) : emails.length === 0 ? (
          <p className="text-muted-foreground px-6 py-12 text-center text-sm">{t('automationHistoryEmpty')}</p>
        ) : (
          <ul>
            {emails.map((email) => (
              <li key={email.id} className="border-border flex items-start justify-between gap-4 border-b px-5 py-3.5 text-sm last:border-0">
                <div className="min-w-0">
                  <p className="text-foreground truncate font-medium">{email.subject ?? t('automationSubjectUnavailable')}</p>
                  <p className="text-muted-foreground mt-0.5 truncate text-xs">
                    {email.recipient}
                    {' · '}
                    {email.automation_name ?? t('automationNameUnavailable')}
                  </p>
                </div>
                <time dateTime={email.date} className="text-muted-foreground shrink-0 text-xs tabular-nums" title={email.date_is_run_start ? t('automationRunStarted') : t('automationSentAt')}>
                  {new Date(email.date).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })}
                </time>
              </li>
            ))}
          </ul>
        )}
      </div>
      {!loading && !error && (page > 1 || hasMore) && (
        <div className="mt-4 flex items-center justify-center gap-2">
          <Button variant="ghost" size="sm" disabled={page === 1} onClick={() => setPage((value) => value - 1)}>{t('automationPrevious')}</Button>
          <span className="text-muted-foreground text-xs">{t('automationPage', { page })}</span>
          <Button variant="ghost" size="sm" disabled={!hasMore} onClick={() => setPage((value) => value + 1)}>{t('automationNext')}</Button>
        </div>
      )}
    </section>
  );
}
