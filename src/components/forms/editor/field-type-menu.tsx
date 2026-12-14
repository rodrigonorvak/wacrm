"use client";

import { useMemo, useState } from "react";
import {
  AlignLeft,
  AtSign,
  Building2,
  Calendar,
  CheckSquare,
  ChevronDown,
  CircleDollarSign,
  FileBadge,
  Gauge,
  Hand,
  Hash,
  IdCard,
  Link2,
  List,
  MapPin,
  MessageSquare,
  PartyPopper,
  Phone,
  ScrollText,
  Search,
  Type,
  User,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { FIELD_META, FORM_FIELD_TYPES, type FormFieldType } from "@/lib/forms/types";
import { cn } from "@/lib/utils";

export const FIELD_ICONS: Record<FormFieldType, typeof Type> = {
  welcome: Hand,
  name: User,
  email: AtSign,
  short_text: Type,
  long_text: AlignLeft,
  phone: Phone,
  date: Calendar,
  url: Link2,
  document: IdCard,
  cpf: FileBadge,
  cnpj: Building2,
  number: Hash,
  money: CircleDollarSign,
  address: MapPin,
  choice: CheckSquare,
  scale: Gauge,
  dropdown: List,
  statement: MessageSquare,
  terms: ScrollText,
  thankyou: PartyPopper,
};

const GROUPS: { id: "contact" | "text" | "choice" | "screen"; label: string }[] = [
  { id: "contact", label: "Contato" },
  { id: "text", label: "Texto e números" },
  { id: "choice", label: "Escolhas" },
  { id: "screen", label: "Telas" },
];

export function FieldTypeIcon({ type, className }: { type: FormFieldType; className?: string }) {
  const Icon = FIELD_ICONS[type];
  return (
    <span
      className={cn("flex size-6 shrink-0 items-center justify-center rounded-md text-white", className)}
      style={{ backgroundColor: FIELD_META[type].color }}
    >
      <Icon className="size-3.5" />
    </span>
  );
}

/** Searchable list of every question type, used to add or change a field. */
export function FieldTypeList({ onPick, current }: { onPick: (type: FormFieldType) => void; current?: FormFieldType }) {
  const [query, setQuery] = useState("");
  const types = useMemo(() => {
    const term = query.trim().toLowerCase();
    return FORM_FIELD_TYPES.filter((type) => !term || FIELD_META[type].label.toLowerCase().includes(term));
  }, [query]);
  return (
    <div className="flex max-h-[420px] flex-col">
      <label className="relative mb-1.5 block">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Pesquisar tipo…"
          className="h-8 w-full rounded-md border border-border bg-background pr-2 pl-8 text-sm outline-none focus:border-primary/50"
        />
      </label>
      <div className="-mx-1 overflow-y-auto px-1">
        {GROUPS.map((group) => {
          const items = types.filter((type) => FIELD_META[type].group === group.id);
          if (!items.length) return null;
          return (
            <div key={group.id} className="py-1">
              <p className="px-2 pt-1 pb-1 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">{group.label}</p>
              {items.map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => onPick(type)}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted",
                    current === type && "bg-primary/10 font-medium text-primary",
                  )}
                >
                  <FieldTypeIcon type={type} />
                  {FIELD_META[type].label}
                </button>
              ))}
            </div>
          );
        })}
        {!types.length && <p className="px-2 py-4 text-center text-sm text-muted-foreground">Nenhum tipo encontrado</p>}
      </div>
    </div>
  );
}

export function FieldTypeSelect({ value, onChange }: { value: FormFieldType; onChange: (type: FormFieldType) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className="inline-flex h-8 items-center gap-2 rounded-full border border-border bg-card pr-2.5 pl-1 text-sm font-medium transition-colors hover:bg-muted data-[popup-open]:bg-muted">
        <FieldTypeIcon type={value} className="size-6 rounded-full" />
        {FIELD_META[value].label}
        <ChevronDown className="size-3.5 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64">
        <FieldTypeList
          current={value}
          onPick={(type) => {
            onChange(type);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
