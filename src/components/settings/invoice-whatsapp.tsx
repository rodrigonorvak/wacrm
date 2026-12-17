'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { SettingsBlock } from './settings-row';

export interface InvoiceWhatsAppState {
  invoice_whatsapp_since: string | null;
  invoice_template_status: string | null;
  invoice_template_text: string;
  invoice_sends: {
    invoice_id: string;
    customer_name: string;
    invoice_number: string | null;
    value: number | null;
    status: 'sending' | 'sent' | 'failed';
    detail: string;
  }[];
}

const SEND_STATUS = { sending: 'Enviando', sent: 'Enviada', failed: 'Não enviada' };

function templateNote(status: string | null): string {
  if (status === 'APPROVED') return 'Mensagem aprovada pela Meta.';
  if (status === 'PENDING' || status === 'IN_APPEAL') return 'Mensagem em análise na Meta. Nada é enviado até ela aprovar.';
  if (status === 'REJECTED') return 'A Meta recusou esta mensagem. Nada é enviado.';
  return 'A Meta precisa aprovar esta mensagem antes do primeiro envio.';
}

/** Invoice PDF by WhatsApp: on/off, the message Meta has to approve and the last sends. */
export function InvoiceWhatsApp({
  state,
  onToggle,
  reload,
}: {
  state: InvoiceWhatsAppState;
  onToggle: (on: boolean) => Promise<boolean>;
  reload: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const status = state.invoice_template_status;
  const canSubmit = !['APPROVED', 'PENDING', 'IN_APPEAL'].includes(status ?? '');

  const toggle = async (on: boolean) => {
    setBusy(true);
    if (await onToggle(on)) {
      toast.success(on ? 'Envio de notas ligado' : 'Envio de notas desligado');
      await reload();
    }
    setBusy(false);
  };

  const submitTemplate = async () => {
    setBusy(true);
    const response = await fetch('/api/contracts/invoice-template', { method: 'POST' }).catch(() => null);
    const data = (await response?.json().catch(() => ({}))) as { error?: string } | undefined;
    if (response?.ok) toast.success('Mensagem enviada para análise da Meta');
    else toast.error(data?.error ?? 'Não foi possível enviar.');
    await reload();
    setBusy(false);
  };

  return (
    <SettingsBlock title="Nota fiscal pelo WhatsApp"><div className="space-y-4">
      <label className="flex items-start justify-between gap-4">
        <span>
          <span className="block text-sm font-medium text-foreground">Enviar o PDF quando a nota for autorizada</span>
          <span className="block text-sm text-muted-foreground">
            {state.invoice_whatsapp_since
              ? `Vale para notas emitidas desde ${state.invoice_whatsapp_since.split('-').reverse().join('/')}. `
              : 'Vale só para notas emitidas a partir do dia em que você ligar. '}
            Vai para o WhatsApp do cliente no CRM ou, se não houver, para o celular cadastrado no Asaas, das 8h às 20h.
          </span>
        </span>
        <Switch checked={!!state.invoice_whatsapp_since} disabled={busy} onCheckedChange={(checked) => void toggle(checked)} />
      </label>
      <div className="rounded-2xl bg-field p-4 text-sm">
        <p className="text-foreground">{state.invoice_template_text.replace('{{1}}', 'Maria').replace('{{2}}', '1.500,00')}</p>
        <p className="mt-2 text-muted-foreground">{templateNote(status)}</p>
        {canSubmit && (
          <Button className="mt-3" variant="outline" disabled={busy} onClick={() => void submitTemplate()}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null} Enviar para análise
          </Button>
        )}
      </div>
      {state.invoice_sends.length > 0 && (
        <ul className="divide-y divide-border text-sm">
          {state.invoice_sends.map((item) => (
            <li key={item.invoice_id} className="flex items-start justify-between gap-4 py-2.5">
              <span className="min-w-0">
                <span className="block truncate text-foreground">{item.customer_name || 'Cliente'}</span>
                <span className="block text-muted-foreground">
                  {[
                    item.invoice_number ? `Nota ${item.invoice_number}` : null,
                    item.value != null ? Number(item.value).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : null,
                    item.status === 'failed' ? item.detail : null,
                  ].filter(Boolean).join(' · ')}
                </span>
              </span>
              <span className={item.status === 'failed' ? 'shrink-0 text-red-600' : 'shrink-0 text-muted-foreground'}>
                {SEND_STATUS[item.status]}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div></SettingsBlock>
  );
}
