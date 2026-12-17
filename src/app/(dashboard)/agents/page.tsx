import { redirect } from 'next/navigation';

/** AI agents live in Settings; old links and bookmarks land there. */
export default function AgentsPage() {
  redirect('/settings?tab=agents');
}
