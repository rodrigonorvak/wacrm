import { AccessForm } from "./access-form";

export default async function ContractAccessPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <AccessForm endpoint={`/api/contracts/access/${token}`} />;
}
