"use client";

import { GitFork } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { AppSelect } from "@/components/ui/app-select";
import { Button } from "@/components/ui/button";
import { FIELD_META, type FormField, type FormLogicRule } from "@/lib/forms/types";

const NEXT = "__next__";

/** "Por resposta": se a resposta for X, vá para Y. */
export function LogicDialog({
  open,
  onOpenChange,
  field,
  fields,
  onChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  field: FormField;
  fields: FormField[];
  onChange: (logic: FormLogicRule[] | undefined) => void;
}) {
  const index = fields.findIndex((f) => f.id === field.id);
  const targets = fields.slice(index + 1);
  const rules = field.logic ?? [];
  const label = (f: FormField) => {
    const number = fields.filter((x) => FIELD_META[x.type].answers).findIndex((x) => x.id === f.id) + 1;
    const title = f.title.replace(/@\[[a-z0-9]+\]/g, "@").trim() || FIELD_META[f.type].label;
    return f.type === "thankyou" ? `Fim: ${title}` : `${number > 0 ? `${number}. ` : ""}${title}`;
  };

  const setRule = (optionId: string, goTo: string) => {
    const rest = rules.filter((rule) => rule.optionId !== optionId);
    const next = goTo === NEXT ? rest : [...rest, { optionId, goTo }];
    onChange(next.length ? next : undefined);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 p-0 sm:max-w-lg">
        <div className="flex items-center gap-3 border-b border-border px-5 py-4">
          <span className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <GitFork className="size-4.5" />
          </span>
          <div>
            <DialogTitle className="text-base font-semibold">Lógica por resposta</DialogTitle>
            <p className="text-xs text-muted-foreground">Se a resposta for X, vá para Y. Sem regra, segue para a próxima.</p>
          </div>
        </div>
        <div className="max-h-[60dvh] space-y-2 overflow-y-auto px-5 py-4">
          {(field.options ?? []).map((option) => {
            const rule = rules.find((r) => r.optionId === option.id);
            return (
              <div key={option.id} className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-sm">
                <span className="truncate rounded-lg bg-muted px-3 py-2 font-medium">{option.label || "Opção sem nome"}</span>
                <span className="text-muted-foreground">→</span>
                <AppSelect value={rule?.goTo ?? NEXT} onChange={(goTo) => setRule(option.id, goTo)}>
                  <option value={NEXT}>Seguir para a próxima</option>
                  {targets.map((target) => (
                    <option key={target.id} value={target.id}>
                      {label(target)}
                    </option>
                  ))}
                  <option value="end">Encerrar o formulário</option>
                </AppSelect>
              </div>
            );
          })}
          {!field.options?.length && <p className="text-sm text-muted-foreground">Adicione opções para criar regras.</p>}
        </div>
        <div className="flex justify-between border-t border-border px-5 py-3">
          <Button variant="ghost" onClick={() => onChange(undefined)} disabled={!rules.length}>
            Limpar regras
          </Button>
          <Button onClick={() => onOpenChange(false)}>Pronto</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
