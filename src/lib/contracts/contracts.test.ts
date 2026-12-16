import crypto from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { addMonths, isValidCnpj, isValidCpf, parseClientData, parseTerms } from './types';
import { contractVariables, DEFAULT_CONTRACT_TEMPLATE, renderTemplate } from './template';
import { contractPdf } from './pdf';
import { decryptJson, encryptJson, hashToken, newFormToken, verifyHmacHex } from './crypto';

beforeAll(() => {
  process.env.ENCRYPTION_KEY = 'ab'.repeat(32);
});

const client = {
  person_type: 'PF',
  name: 'Maria da Silva',
  document: '529.982.247-25',
  birth_date: '10/05/1990',
  email: 'maria@exemplo.com',
  phone: '5511999998888',
  postal_code: '01310-000',
  address: 'Av. Paulista',
  address_number: '1000',
  city: 'São Paulo',
  state: 'sp',
};

describe('documentos', () => {
  it('valida CPF e CNPJ', () => {
    expect(isValidCpf('529.982.247-25')).toBe(true);
    expect(isValidCpf('111.111.111-11')).toBe(false);
    expect(isValidCpf('529.982.247-24')).toBe(false);
    expect(isValidCnpj('11.222.333/0001-81')).toBe(true);
    expect(isValidCnpj('11.222.333/0001-80')).toBe(false);
  });
});

describe('condições', () => {
  it('aceita termos válidos e parcelas especiais', () => {
    const { terms } = parseTerms({ monthly_value: '1500,5', months: 12, first_due_date: '2027-01-10', billing_type: 'PIX', intro: { count: 3, value: 500 } });
    expect(terms).toMatchObject({ monthly_value: 1500.5, months: 12, billing_type: 'PIX', intro: { count: 3, value: 500 } });
  });
  it('recusa parcelas especiais maiores que o prazo', () => {
    expect(parseTerms({ monthly_value: 100, months: 3, first_due_date: '2027-01-10', intro: { count: 3, value: 50 } }).error).toBeTruthy();
    expect(parseTerms({ monthly_value: 100, months: 3, first_due_date: '2027-02-30' }).error).toBeTruthy();
  });
  it('soma meses mantendo o dia (e o último dia do mês)', () => {
    expect(addMonths('2027-01-10', 3)).toBe('2027-04-10');
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2027-11-15', 2)).toBe('2028-01-15');
  });
});

describe('dados do cliente', () => {
  it('normaliza e valida', () => {
    const { data, error } = parseClientData(client);
    expect(error).toBeUndefined();
    expect(data).toMatchObject({ document: '52998224725', postal_code: '01310000', state: 'SP' });
  });
  it('exige responsável legal para CNPJ', () => {
    expect(parseClientData({ ...client, person_type: 'PJ', document: '11222333000181' }).error).toMatch(/responsável/);
  });
});

describe('contrato', () => {
  it('preenche o modelo e gera um PDF válido com acentos', async () => {
    const { data } = parseClientData(client);
    const { terms } = parseTerms({ monthly_value: 1500, months: 12, first_due_date: '2027-01-10', intro: { count: 2, value: 750 } });
    const vars = contractVariables({ client: data!, terms: terms!, paidAmount: 300, contractor: { name: 'Malybo', document: '11222333000181' } });
    const body = renderTemplate(DEFAULT_CONTRACT_TEMPLATE, vars);
    expect(body).toContain('Maria da Silva');
    expect(body).toContain('529.982.247-25');
    expect(body).toContain('todo dia 10');
    expect(body).toContain('As 2 (duas) primeiras mensalidades');
    expect(body).not.toMatch(/\{\{/);
    const pdf = await contractPdf('Contrato – teste ✓', body + '\nEmoji 🚀 e ção');
    const loaded = await PDFDocument.load(pdf);
    expect(loaded.getPageCount()).toBeGreaterThanOrEqual(1);
  });
});

describe('segurança', () => {
  it('criptografa e decifra', () => {
    const payload = encryptJson({ cpf: '52998224725' });
    expect(payload).not.toContain('52998224725');
    expect(decryptJson<{ cpf: string }>(payload).cpf).toBe('52998224725');
  });
  it('tokens são únicos e o hash é estável', () => {
    const a = newFormToken();
    expect(a).not.toBe(newFormToken());
    expect(hashToken(a)).toBe(hashToken(a));
  });
  it('confere a assinatura do webhook', () => {
    const body = '{"event":{"type":"document.finished"}}';
    const signature = crypto.createHmac('sha256', 'segredo').update(body).digest('hex');
    expect(verifyHmacHex('segredo', body, signature)).toBe(true);
    expect(verifyHmacHex('segredo', body + ' ', signature)).toBe(false);
    expect(verifyHmacHex('segredo', body, null)).toBe(false);
  });
});
