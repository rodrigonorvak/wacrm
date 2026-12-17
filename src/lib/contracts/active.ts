import { isPaidStageName } from '@/lib/pipelines/paid-stage';
import { todayIso } from './money';
import { endDate, formatDateBr, type ContractStatus, type ContractTerms } from './types';

export interface ContractPeriod {
  status: ContractStatus;
  terms: Pick<ContractTerms, 'months' | 'open_ended' | 'start_date'>;
  client_signed_at: string | null;
  contractor_signed_at: string | null;
}

/** Last day of the contract; null = no end date. */
export function contractEnd(contract: ContractPeriod): string | null {
  if (contract.terms.open_ended) return null;
  const start = contract.terms.start_date ?? todayIso(new Date(contract.contractor_signed_at ?? Date.now()));
  return endDate(start, contract.terms.months);
}

/** Signed by both sides, not canceled and still inside the agreed period. */
export function isContractActive(contract: ContractPeriod, today = todayIso()): boolean {
  if (contract.status === 'canceled' || !contract.client_signed_at || !contract.contractor_signed_at) return false;
  const end = contractEnd(contract);
  return end === null || today <= end;
}

export interface ContractLightState {
  active: boolean;
  label: string;
}

/** The light of each lead. A renewal counts: one active contract is enough. */
export function contractLights(
  contracts: (ContractPeriod & { deal_id: string | null })[],
  today = todayIso(),
): Map<string, ContractLightState> {
  const lights = new Map<string, ContractLightState>();
  const lastEnd = new Map<string, string>();
  for (const contract of contracts) {
    const dealId = contract.deal_id;
    if (!dealId || contract.status === 'canceled') continue;
    const active = isContractActive(contract, today);
    const current = lights.get(dealId);
    if (current?.active && !active) continue;
    const signed = !!contract.client_signed_at && !!contract.contractor_signed_at;
    if (!signed) {
      if (!current) lights.set(dealId, { active: false, label: 'Contrato ainda não assinado' });
      continue;
    }
    const end = contractEnd(contract);
    // The longest period is the one shown.
    const rank = end ?? '9999-12-31';
    if (current?.active === active && rank <= (lastEnd.get(dealId) ?? '')) continue;
    lastEnd.set(dealId, rank);
    lights.set(dealId, {
      active,
      label: active
        ? end ? `Contrato ativo até ${formatDateBr(end)}` : 'Contrato ativo, sem data para acabar'
        : `Contrato vencido em ${formatDateBr(end!)}`,
    });
  }
  return lights;
}

/** Column of closed contracts: where the light shows and who gets seasonal greetings. */
export function isClosedStage(
  stage: { name?: string | null; stage_type?: string | null; contract_automation?: boolean | null } | null | undefined,
): boolean {
  return !!stage && (stage.stage_type === 'purchase' || !!stage.contract_automation || isPaidStageName(stage.name));
}
