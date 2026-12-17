"use client";

import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Lógica por resposta</DialogTitle>
          <DialogDescription>Escolha para onde cada resposta leva.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {(field.options ?? []).map((option) => {
            const rule = rules.find((r) => r.optionId === option.id);
            return (
              <div key={option.id} className="grid grid-cols-2 items-center gap-4 text-sm">
                <span className="truncate text-foreground">{option.label || "Opção sem nome"}</span>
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
        <DialogFooter>
          <Button variant="ghost" onClick={() => onChange(undefined)} disabled={!rules.length} className="sm:mr-auto">
            Limpar regras
          </Button>
          <Button onClick={() => onOpenChange(false)}>Pronto</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
