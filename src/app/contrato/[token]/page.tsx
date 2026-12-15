import { ContractForm } from "./contract-form";

export default async function ContractFormPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <ContractForm token={token} />;
}
