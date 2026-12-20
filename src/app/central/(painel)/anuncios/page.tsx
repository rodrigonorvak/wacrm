import { AdsOverviewPanel } from '@/components/admin/ads-overview-panel';

export default async function AdminAdsPage({ searchParams }: { searchParams: Promise<{ vincular?: string }> }) {
  return <AdsOverviewPanel assign={(await searchParams).vincular === '1'} />;
}
