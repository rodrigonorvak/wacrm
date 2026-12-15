'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { AppSelect } from '@/components/ui/app-select';
import type { ContractModel, ModelDefaults } from '@/lib/contracts/models';
import { moneyInput, parseMoney } from '@/lib/contracts/money';
import { BILLING_LABELS, BILLING_TYPES, describeLength, formatBrl, type BillingType } from '@/lib/contracts/types';

function summary(d: ModelDefaults): string {
  const parts = [];
  const normal = d.monthly_value ? formatBrl(d.monthly_value) : 'o valor combinado';
  if (d.intro) parts.push(`${d.intro.count}x ${formatBrl(d.intro.value)}, depois ${normal}`);
  else if (d.goal) parts.push(`${formatBrl(d.goal.value)} até ${d.goal.text}, depois ${normal}`);
  else parts.push(d.monthly_value ? `${formatBrl(d.monthly_value)} por mês` : 'Valor definido na venda');
  parts.push(describeLength(d));
  if (d.split_days) parts.push(`1º pagamento em 2x (${d.split_days} dias)`);
  return parts.join(' · ');
}

/** Negotiation presets picked when a lead is moved to the sale column. */
export function ContractModels({ mainText }: { mainText: string }) {
  const [models, setModels] = useState<ContractModel[] | null>(null);
  const [editing, setEditing] = useState<ContractModel | 'new' | null>(null);

  const load = useCallback(async () => {
    const response = await fetch('/api/contracts/models', { cache: 'no-store' });
    if (!response.ok) {
      toast.error('Não foi possível carregar os modelos.');
      return;
    }
    setModels(((await response.json()) as { models: ContractModel[] }).models);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    void load();
  }, [load]);

  const remove = async (model: ContractModel) => {
    if (!(await confirmAction({ title: `Excluir o modelo "${model.name}"?`, description: 'Contratos já criados com ele não mudam.', confirmLabel: 'Excluir', destructive: true }))) return;
    const response = await fetch(`/api/contracts/models/${model.id}`, { method: 'DELETE' });
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok) {
      toast.error(data.error ?? 'Não foi possível excluir.');
      return;
    }
    toast.success('Modelo excluído');
    await load();
  };

  return (
    <>
      {!models ? (
        <Loader2 className="size-5 animate-spin text-muted-foreground" />
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {models.map((model) => (
            <li key={model.id} className="flex items-center gap-2 px-3.5 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">{model.name}</p>
                <p className="text-xs text-muted-foreground">
                  {summary(model.defaults)}
                  {model.body && ' · texto próprio'}
                </p>
              </div>
              <Button size="icon-sm" variant="ghost" aria-label={`Editar ${model.name}`} onClick={() => setEditing(model)}>
                <Pencil className="size-4" />
              </Button>
              <Button size="icon-sm" variant="ghost" aria-label={`Excluir ${model.name}`} onClick={() => void remove(model)}>
                <Trash2 className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Button variant="outline" onClick={() => setEditing('new')}>
        <Plus className="size-4" /> Adicionar modelo
      </Button>
      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto *:min-w-0 sm:max-w-lg">
          {editing && (
            <ModelForm
              key={editing === 'new' ? 'new' : editing.id}
              model={editing === 'new' ? null : editing}
              mainText={mainText}
              onClose={() => setEditing(null)}
              onSaved={() => {
                setEditing(null);
                void load();
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function ModelForm({
  model,
  mainText,
  onClose,
  onSaved,
}: {
  model: ContractModel | null;
  mainText: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const d = model?.defaults;
  const [name, setName] = useState(model?.name ?? '');
  const [monthly, setMonthly] = useState(moneyInput(d?.monthly_value));
  const [months, setMonths] = useState(String(d?.months ?? 12));
  const [billing, setBilling] = useState<BillingType>(d?.billing_type ?? 'UNDEFINED');
  const [openEnded, setOpenEnded] = useState(d?.open_ended === true);
  const [mode, setMode] = useState(d?.intro ? 'months' : d?.goal ? 'goal' : 'same');
  const [goalText, setGoalText] = useState(d?.goal?.text ?? '');
  const [introCount, setIntroCount] = useState(String(d?.intro?.count ?? 3));
  const [introValue, setIntroValue] = useState(moneyInput(d?.intro?.value ?? d?.goal?.value));
  const [split, setSplit] = useState(!!d?.split_days);
  const [splitDays, setSplitDays] = useState(String(d?.split_days ?? 15));
  const [notes, setNotes] = useState(d?.notes ?? '');
  const [ownText, setOwnText] = useState(!!model?.body);
  const [body, setBody] = useState(model?.body ?? '');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (ownText && !body.trim()) {
      toast.error('Cole o texto próprio ou desmarque a opção.');
      return;
    }
    if (monthly.trim() && !Number.isFinite(parseMoney(monthly))) {
      toast.error('Confira o valor da mensalidade.');
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(model ? `/api/contracts/models/${model.id}` : '/api/contracts/models', {
        method: model ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          body: ownText ? body : '',
          defaults: {
            monthly_value: monthly.trim() ? parseMoney(monthly) : null,
            months: Number(months),
            billing_type: billing,
            open_ended: openEnded,
            intro: mode === 'months' ? { count: Number(introCount), value: parseMoney(introValue) } : null,
            goal: mode === 'goal' ? { value: parseMoney(introValue), text: goalText } : null,
            split_days: split ? Number(splitDays) : null,
            notes,
          },
        }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        toast.error(data.error ?? 'Não foi possível salvar.');
        return;
      }
      toast.success('Modelo salvo');
      onSaved();
    } catch {
      toast.error('Sem conexão. Tente de novo.');
    } finally {
      setBusy(false);
    }
  };

  const digits = (value: string) => value.replace(/\D/g, '');

  return (
    <>
      <DialogHeader>
        <DialogTitle>{model ? 'Editar modelo' : 'Novo modelo'}</DialogTitle>
        <DialogDescription>Estes valores já vêm preenchidos na venda. Você ainda pode mudar cada um na hora.</DialogDescription>
      </DialogHeader>
      <div className="space-y-1.5">
        <Label htmlFor="cm-name">Nome</Label>
        <Input id="cm-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: 3 meses com desconto" />
      </div>
      <div className="grid gap-3 *:min-w-0 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="cm-monthly">{mode === 'same' ? 'Mensalidade (R$)' : 'Valor normal (R$)'}</Label>
          <Input id="cm-monthly" inputMode="decimal" value={monthly} onChange={(e) => setMonthly(e.target.value)} placeholder="Em branco: define na venda" />
        </div>
        <div className="space-y-1.5">
          <Label>Duração</Label>
          <AppSelect value={openEnded ? 'open' : 'fixed'} onChange={(value) => setOpenEnded(value === 'open')}>
            <option value="fixed">Prazo determinado</option>
            <option value="open">Prazo indeterminado</option>
          </AppSelect>
        </div>
        {!openEnded && (
          <div className="space-y-1.5">
            <Label htmlFor="cm-months">Quantos meses</Label>
            <Input id="cm-months" inputMode="numeric" value={months} onChange={(e) => setMonths(digits(e.target.value))} />
          </div>
        )}
      </div>
      <div className="space-y-1.5">
        <Label>Forma de pagamento</Label>
        <AppSelect value={billing} onChange={(value) => setBilling(value as BillingType)}>
          {BILLING_TYPES.map((type) => (
            <option key={type} value={type}>
              {BILLING_LABELS[type]}
            </option>
          ))}
        </AppSelect>
      </div>
      <div className="space-y-1.5">
        <Label>Valor da mensalidade</Label>
        <AppSelect value={mode} onChange={setMode}>
          <option value="same">O mesmo em todos os meses</option>
          <option value="months">Menor nos primeiros meses, depois o normal</option>
          <option value="goal">Menor até bater uma meta, depois o normal</option>
        </AppSelect>
      </div>
      {mode !== 'same' && (
        <div className="grid gap-3 *:min-w-0 sm:grid-cols-2">
          {mode === 'months' ? (
            <div className="space-y-1.5">
              <Label htmlFor="cm-intro-count">Quantos meses com desconto</Label>
              <Input id="cm-intro-count" inputMode="numeric" value={introCount} onChange={(e) => setIntroCount(digits(e.target.value))} />
            </div>
          ) : (
            <div className="space-y-1.5">
              <Label htmlFor="cm-goal">Meta para o valor subir</Label>
              <Input id="cm-goal" value={goalText} onChange={(e) => setGoalText(e.target.value)} placeholder="Ex.: 20 matrículas" />
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="cm-intro-value">{mode === 'goal' ? 'Valor até a meta (R$)' : 'Valor com desconto (R$)'}</Label>
            <Input id="cm-intro-value" inputMode="decimal" value={introValue} onChange={(e) => setIntroValue(e.target.value)} />
          </div>
        </div>
      )}
      <label className="flex items-center gap-2.5 text-sm">
        <Checkbox checked={split} onCheckedChange={(checked) => setSplit(checked === true)} />
        Primeiro pagamento em 2x
      </label>
      {split && (
        <div className="space-y-1.5">
          <Label htmlFor="cm-split">2ª parte quantos dias depois</Label>
          <Input id="cm-split" inputMode="numeric" value={splitDays} onChange={(e) => setSplitDays(digits(e.target.value))} />
        </div>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="cm-notes">Observações no contrato (opcional)</Label>
        <Textarea id="cm-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      <label className="flex items-center gap-2.5 text-sm">
        <Checkbox
          checked={ownText}
          onCheckedChange={(checked) => {
            setOwnText(checked === true);
            if (checked === true && !body) setBody(mainText);
          }}
        />
        Usar um texto de contrato só deste modelo
      </label>
      {ownText && (
        <Textarea
          aria-label="Texto do contrato deste modelo"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          className="min-h-[260px] font-mono text-xs leading-relaxed"
        />
      )}
      <div className="flex gap-2">
        <Button variant="outline" onClick={onClose} className="flex-1">
          Cancelar
        </Button>
        <Button onClick={() => void submit()} disabled={busy} className="flex-1">
          {busy && <Loader2 className="size-4 animate-spin" />} Salvar modelo
        </Button>
      </div>
    </>
  );
}
