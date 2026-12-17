'use client';

import { useEffect, useState } from 'react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { AiPlayground } from '@/components/agents/ai-playground';
import { AiUsageCard } from '@/components/agents/ai-usage';
import { AiConfig } from '@/components/settings/ai-config';
import { SettingsPanelHead } from '@/components/settings/settings-panel-head';
import { FeatureLockedNotice, usePlatformFeatureAccess } from '@/components/platform/feature-access-provider';
import { useAuth } from '@/hooks/use-auth';
import { canEditSettings } from '@/lib/auth/roles';

type Tab = 'playground' | 'setup' | 'usage';

/** Settings section: set up the AI agent, test it and follow its usage. */
export function AgentsPanel() {
  const { accountRole } = useAuth();
  const { features, loading: featuresLoading } = usePlatformFeatureAccess();
  const canViewUsage = accountRole ? canEditSettings(accountRole) : false;
  const [tab, setTab] = useState<Tab>('playground');
  const [decided, setDecided] = useState(false);

  // Land first-time users on Setup, returning users on the Playground.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/ai/config');
        const data = await res.json().catch(() => ({}));
        if (!cancelled) setTab(data?.configured ? 'playground' : 'setup');
      } catch {
        if (!cancelled) setTab('setup');
      } finally {
        if (!cancelled) setDecided(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (featuresLoading) return <div className="crm-skeleton h-64" aria-busy />;
  if (!features.agents) return <FeatureLockedNotice featureKey="agents" />;

  return (
    <div>
      <SettingsPanelHead
        title="Agentes de IA"
        description="Configure, teste à vontade e só depois ative as respostas automáticas no atendimento."
      />

      {decided && (
        <Tabs
          value={tab}
          onValueChange={(v) => setTab(v as Tab)}
        >
          <TabsList>
            <TabsTrigger value="playground">
              Área de testes
            </TabsTrigger>
            <TabsTrigger value="setup">
              Configuração
            </TabsTrigger>
            {canViewUsage && (
              <TabsTrigger value="usage">
              Uso
              </TabsTrigger>
            )}
          </TabsList>

          <TabsContent value="playground" className="mt-4">
            <AiPlayground onGoToSetup={() => setTab('setup')} />
          </TabsContent>

          <TabsContent value="setup" className="mt-4">
            <AiConfig />
          </TabsContent>

          {canViewUsage && (
            <TabsContent value="usage" className="mt-4">
              <AiUsageCard />
            </TabsContent>
          )}
        </Tabs>
      )}
    </div>
  );
}
