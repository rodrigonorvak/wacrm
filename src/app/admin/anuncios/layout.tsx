import { AdsTabs } from '@/components/admin/ads-tabs';

export default function AdsLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <AdsTabs />
      {children}
    </>
  );
}
