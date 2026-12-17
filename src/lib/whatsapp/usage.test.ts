import { describe, expect, it } from 'vitest';
import { automationLabel, costByAutomation, limitOfTier, sumPricing, type PricingCategory } from './usage';

describe('uso do WhatsApp', () => {
  it('lê o limite que a Meta informa', () => {
    expect(limitOfTier('TIER_250')).toBe(250);
    expect(limitOfTier('TIER_2K')).toBe(2000);
    expect(limitOfTier('TIER_100K')).toBe(100_000);
    expect(limitOfTier('TIER_UNLIMITED')).toBe(Infinity);
    expect(limitOfTier('TIER_NOT_SET')).toBeNull();
    expect(limitOfTier(undefined)).toBeNull();
  });

  it('soma por tipo e não inventa custo que a Meta não informou', () => {
    expect(
      sumPricing([
        { pricing_category: 'UTILITY', volume: 8, cost: 0.4 },
        { pricing_category: 'UTILITY', pricing_type: 'FREE_ENTRY_POINT', volume: 2, cost: 0 },
        { pricing_category: 'MARKETING_LITE', volume: 1, cost: 0.35 },
        { pricing_category: 'MARKETING', volume: 1, cost: 0.35 },
        { pricing_category: 'SERVICE', volume: 5 },
      ]),
    ).toEqual([
      { category: 'MARKETING', volume: 2, cost: 0.7 },
      { category: 'UTILITY', volume: 10, cost: 0.4 },
      { category: 'SERVICE', volume: 5, cost: null },
    ]);
  });

  it('separa o gasto de cada automação pelo preço médio do tipo', () => {
    const rows = [
      { automated: true, template_name: 'malybo_contrato_v2', total: 5 },
      { automated: true, template_name: null, total: 3 },
      { automated: true, template_name: 'apagado', total: 1 },
      { automated: false, template_name: 'malybo_contrato_v2', total: 9 },
    ];
    const result = costByAutomation(
      rows,
      [{ category: 'UTILITY', volume: 10, cost: 0.5 }],
      new Map<string, PricingCategory>([['malybo_contrato_v2', 'UTILITY']]),
    );
    expect(result.map((row) => [row.name, row.total, row.each, row.cost])).toEqual([
      ['Contrato para assinar', 5, 0.05, 0.25],
      ['Respostas e fluxos, sem modelo', 3, null, null],
      ['Apagado', 1, null, null],
    ]);
  });

  it('dá nome legível a modelos novos', () => {
    expect(automationLabel('malybo_aviso_de_teste_v3')).toBe('Aviso de teste');
  });
});
