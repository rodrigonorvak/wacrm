import { AccessForm } from "@/app/contrato/acesso/[token]/access-form";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <AccessForm endpoint={`/api/team-invite/${token}`} />;
}
