import { afterEach, expect, it, vi } from 'vitest';
import { CONTRACT_MESSAGES } from '@/lib/contracts/messages';
import { sendLinkButton } from './meta-api';

afterEach(() => vi.unstubAllGlobals());

it('manda o link como botão', async () => {
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ messages: [{ id: 'wamid.1' }] }) });
  vi.stubGlobal('fetch', fetchMock);
  const button = { body: 'Olá, Maria.', label: 'Ler e assinar', url: 'https://crm.malybo.com.br/contrato/assinar/t' };
  await expect(sendLinkButton({ phoneNumberId: '1', accessToken: 't', to: '5511', button })).resolves.toEqual({ messageId: 'wamid.1' });
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
    to: '5511',
    type: 'interactive',
    interactive: {
      type: 'cta_url',
      body: { text: 'Olá, Maria.' },
      action: { name: 'cta_url', parameters: { display_text: 'Ler e assinar', url: button.url } },
    },
  });
});

it('todo botão do contrato cabe no limite da Meta', () => {
  for (const message of Object.values(CONTRACT_MESSAGES)) expect(message.button.length).toBeLessThanOrEqual(20);
});
