'use client';

import { useEffect, useState } from 'react';

import { createClient } from '@/lib/supabase/client';

/** Clicks on each button of the flow that opens a site. A button that changed address keeps what it had. */
export function useLinkClicks(flowId: string): Map<string, number> {
  const [clicks, setClicks] = useState<Map<string, number>>(() => new Map());
  useEffect(() => {
    let gone = false;
    const load = async () => {
      const { data } = await createClient().from('flow_links').select('button_id, clicks').eq('flow_id', flowId);
      if (gone || !data) return;
      const total = new Map<string, number>();
      for (const row of data as { button_id: string; clicks: number }[]) total.set(row.button_id, (total.get(row.button_id) ?? 0) + row.clicks);
      setClicks(total);
    };
    void load();
    window.addEventListener('focus', load);
    return () => {
      gone = true;
      window.removeEventListener('focus', load);
    };
  }, [flowId]);
  return clicks;
}
