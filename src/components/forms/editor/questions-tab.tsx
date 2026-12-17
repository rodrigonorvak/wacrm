"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ChevronDown,
  ChevronUp,
  Copy,
  GitFork,
  GripVertical,
  ImagePlus,
  Loader2,
  MoreHorizontal,
  Plus,
  Ruler,
  Shuffle,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { AppSelect } from "@/components/ui/app-select";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { FieldTypeIcon, FieldTypeList, FieldTypeSelect } from "./field-type-menu";
import { LogicDialog } from "./logic-dialog";
import type { CrmTargets } from "./use-crm-targets";
import { uploadFormImage } from "./upload";
import {
  FIELD_META,
  answerFieldName,
  createField,
  newFieldId,
  resolveTheme,
  type FormCrmTarget,
  type FormField,
  type FormFieldType,
  type FormRow,
} from "@/lib/forms/types";
import { cn } from "@/lib/utils";

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

type Props = {
  form: FormRow;
  setFields: (fields: FormField[]) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
  crm: CrmTargets;
};

/** "@[id]" is stored; the editor shows "@{N}" with the question number. */
function questionNumbers(fields: FormField[]) {
  const byId = new Map<string, number>();
  const byNumber = new Map<number, string>();
  let n = 0;
  for (const field of fields) {
    if (!FIELD_META[field.type].answers) continue;
    n += 1;
    byId.set(field.id, n);
    byNumber.set(n, field.id);
  }
  return { byId, byNumber };
}

function toDisplay(text: string, byId: Map<string, number>) {
  return text.replace(/@\[([a-z0-9]+)\]/g, (whole, id: string) => (byId.has(id) ? `@{${byId.get(id)}}` : ""));
}

function fromDisplay(text: string, byNumber: Map<number, string>) {
  return text.replace(/@\{(\d+)\}/g, (whole, n: string) => {
    const id = byNumber.get(Number(n));
    return id ? `@[${id}]` : whole;
  });
}

export function plainTitle(field: FormField, byId: Map<string, number>) {
  return toDisplay(field.title, byId).replace(/@\{(\d+)\}/g, "@$1") || "";
}

export function QuestionsTab({ form, setFields, selectedId, onSelect, crm }: Props) {
  const fields = form.fields;
  const selectedIndex = Math.max(
    fields.findIndex((f) => f.id === selectedId),
    0,
  );
  const selected = fields[selectedIndex];
  const numbers = useMemo(() => questionNumbers(fields), [fields]);
  const [addOpen, setAddOpen] = useState(false);
  const [listAddOpen, setListAddOpen] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const updateField = (id: string, patch: Partial<FormField>) => {
    setFields(fields.map((field) => (field.id === id ? { ...field, ...patch } : field)));
  };

  const addField = (type: FormFieldType) => {
    const field = createField(type);
    const next = [...fields];
    // New questions go after the selected one, but never after the endings.
    let at = fields.length ? selectedIndex + 1 : 0;
    const firstEnding = next.findIndex((f) => f.type === "thankyou");
    if (type !== "thankyou" && firstEnding >= 0 && at > firstEnding) at = firstEnding;
    if (type === "welcome") at = 0;
    next.splice(at, 0, field);
    setFields(next);
    onSelect(field.id);
    setAddOpen(false);
    setListAddOpen(false);
  };

  const duplicateField = (field: FormField) => {
    const copy: FormField = {
      ...structuredClone(field),
      id: newFieldId(),
      options: field.options?.map((o) => ({ ...o, id: newFieldId() })),
      logic: undefined,
    };
    const at = fields.findIndex((f) => f.id === field.id) + 1;
    const next = [...fields];
    next.splice(at, 0, copy);
    setFields(next);
    onSelect(copy.id);
  };

  const removeField = async (field: FormField) => {
    if (fields.length <= 1) {
      toast.error("O formulário precisa de pelo menos um campo");
      return;
    }
    const ok = await confirmAction({
      title: "Deletar campo?",
      description: `“${plainTitle(field, numbers.byId) || FIELD_META[field.type].label}” sai do formulário. As respostas já recebidas continuam salvas.`,
      confirmLabel: "Deletar",
      destructive: true,
    });
    if (!ok) return;
    const index = fields.findIndex((f) => f.id === field.id);
    const next = fields
      .filter((f) => f.id !== field.id)
      .map((f) => ({
        ...f,
        title: f.title.replaceAll(`@[${field.id}]`, ""),
        logic: f.logic?.filter((rule) => rule.goTo !== field.id),
      }));
    setFields(next);
    onSelect(next[Math.max(index - 1, 0)]?.id);
  };

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = fields.findIndex((f) => f.id === active.id);
    const to = fields.findIndex((f) => f.id === over.id);
    setFields(arrayMove(fields, from, to));
  };

  const move = (delta: number) => {
    const target = fields[selectedIndex + delta];
    if (target) onSelect(target.id);
  };

  return (
    <div className="flex h-full min-h-0">
      {/* Question list */}
      <aside className="hidden w-72 shrink-0 flex-col border-r border-border bg-card/50 md:flex">
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={fields.map((f) => f.id)} strategy={verticalListSortingStrategy}>
              {fields.map((field) => (
                <SortableRow
                  key={field.id}
                  field={field}
                  number={numbers.byId.get(field.id)}
                  title={plainTitle(field, numbers.byId)}
                  active={field.id === selected?.id}
                  onSelect={() => onSelect(field.id)}
                  onDuplicate={() => duplicateField(field)}
                  onRemove={() => void removeField(field)}
                />
              ))}
            </SortableContext>
          </DndContext>
        </div>
        <div className="border-t border-border p-2">
          <Popover open={listAddOpen} onOpenChange={setListAddOpen}>
            <PopoverTrigger className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-primary/40 text-sm font-semibold text-primary transition-colors hover:bg-primary/5">
              <Plus className="size-4" />
              Adicionar campo
            </PopoverTrigger>
            <PopoverContent side="top" align="start" className="w-64">
              <FieldTypeList onPick={addField} />
            </PopoverContent>
          </Popover>
        </div>
      </aside>

      {/* Selected question */}
      <section className="relative min-w-0 flex-1 overflow-y-auto bg-muted/30">
        {selected ? (
          <div className="mx-auto flex max-w-3xl flex-col gap-3 px-4 py-6 sm:px-8">
            <QuestionToolbar
              field={selected}
              fields={fields}
              onChange={(patch) => updateField(selected.id, patch)}
              onChangeType={(type) => {
                const fresh = createField(type);
                updateField(selected.id, {
                  type,
                  options: fresh.options ?? selected.options,
                  scaleMin: fresh.scaleMin,
                  scaleMax: fresh.scaleMax,
                  scaleMinLabel: fresh.scaleMinLabel,
                  scaleMaxLabel: fresh.scaleMaxLabel,
                  termsText: selected.termsText ?? fresh.termsText,
                  crmTarget: fresh.crmTarget,
                  logic: undefined,
                  title: selected.title || fresh.title,
                });
              }}
              onDuplicate={() => duplicateField(selected)}
              onRemove={() => void removeField(selected)}
              formId={form.id}
              accountId={form.account_id}
            />
            <QuestionCard
              key={selected.id}
              field={selected}
              form={form}
              number={numbers.byId.get(selected.id)}
              numbers={numbers}
              onChange={(patch) => updateField(selected.id, patch)}
            />
            {FIELD_META[selected.type].answers && (
              <CrmTargetRow field={selected} crm={crm} onChange={(patch) => updateField(selected.id, patch)} />
            )}
            {selected.type === "thankyou" && form.pipeline_id && crm.stages.length > 0 && (
              <EndingStageRow field={selected} crm={crm} onChange={(patch) => updateField(selected.id, patch)} />
            )}
            <div className="md:hidden">
              <Popover open={addOpen} onOpenChange={setAddOpen}>
                <PopoverTrigger className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-primary/40 text-sm font-semibold text-primary">
                  <Plus className="size-4" /> Adicionar campo
                </PopoverTrigger>
                <PopoverContent className="w-64">
                  <FieldTypeList onPick={addField} />
                </PopoverContent>
              </Popover>
            </div>
          </div>
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            Adicione um campo para começar.
          </div>
        )}

        <div className="absolute top-1/2 right-3 hidden -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-border bg-card shadow-sm lg:flex">
          <button
            type="button"
            aria-label="Campo anterior"
            disabled={selectedIndex <= 0}
            onClick={() => move(-1)}
            className="flex size-9 items-center justify-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-30"
          >
            <ChevronUp className="size-4" />
          </button>
          <Popover open={addOpen} onOpenChange={setAddOpen}>
            <PopoverTrigger
              aria-label="Adicionar campo"
              className="flex size-9 items-center justify-center border-y border-border text-primary transition-colors hover:bg-primary/5"
            >
              <Plus className="size-4" />
            </PopoverTrigger>
            <PopoverContent side="left" className="w-64">
              <FieldTypeList onPick={addField} />
            </PopoverContent>
          </Popover>
          <button
            type="button"
            aria-label="Próximo campo"
            disabled={selectedIndex >= fields.length - 1}
            onClick={() => move(1)}
            className="flex size-9 items-center justify-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-30"
          >
            <ChevronDown className="size-4" />
          </button>
        </div>
      </section>
    </div>
  );
}

function SortableRow({
  field,
  number,
  title,
  active,
  onSelect,
  onDuplicate,
  onRemove,
}: {
  field: FormField;
  number?: number;
  title: string;
  active: boolean;
  onSelect: () => void;
  onDuplicate: () => void;
  onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: field.id });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "group relative mb-1 flex items-center gap-2 rounded-xl border px-2 py-2 transition-colors",
        active ? "border-primary/40 bg-primary/8 shadow-sm" : "border-transparent hover:bg-muted",
        isDragging && "z-10 bg-card shadow-lg",
      )}
    >
      <button
        type="button"
        aria-label="Arrastar"
        className="absolute top-1/2 left-0 flex h-6 w-3 -translate-y-1/2 cursor-grab items-center justify-center text-muted-foreground opacity-0 group-hover:opacity-100 active:cursor-grabbing"
        {...attributes}
        {...listeners}
      >
        <GripVertical className="size-3" />
      </button>
      <button type="button" onClick={onSelect} className="flex min-w-0 flex-1 items-center gap-2 text-left">
        <span className="w-4 shrink-0 text-right text-xs font-semibold text-muted-foreground">{number ?? ""}</span>
        <FieldTypeIcon type={field.type} />
        <span className="min-w-0 flex-1">
          <span className={cn("block truncate text-sm", title ? "text-foreground" : "text-muted-foreground")}>
            {title || "Adicione uma pergunta..."}
          </span>
          <span className="block text-[11px] text-muted-foreground">
            {FIELD_META[field.type].label}
            {field.required && FIELD_META[field.type].answers ? " · obrigatória" : ""}
            {field.logic?.length ? " · lógica" : ""}
          </span>
        </span>
      </button>
      <div className="flex shrink-0 opacity-0 transition-opacity group-hover:opacity-100">
        <button
          type="button"
          aria-label="Duplicar campo"
          onClick={onDuplicate}
          className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-background hover:text-foreground"
        >
          <Copy className="size-3.5" />
        </button>
        <button
          type="button"
          aria-label="Deletar campo"
          onClick={onRemove}
          className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-background hover:text-destructive"
        >
          <Trash2 className="size-3.5" />
        </button>
      </div>
    </div>
  );
}

function QuestionToolbar({
  field,
  fields,
  onChange,
  onChangeType,
  onDuplicate,
  onRemove,
  formId,
  accountId,
}: {
  field: FormField;
  fields: FormField[];
  onChange: (patch: Partial<FormField>) => void;
  onChangeType: (type: FormFieldType) => void;
  onDuplicate: () => void;
  onRemove: () => void;
  formId: string;
  accountId: string;
}) {
  const [logicOpen, setLogicOpen] = useState(false);
  const [limitOpen, setLimitOpen] = useState(false);
  const answers = FIELD_META[field.type].answers;
  const textual = ["short_text", "long_text", "name", "document", "url", "number"].includes(field.type);
  const hasLogic = field.type === "choice" || field.type === "dropdown";

  return (
    <div className="flex flex-wrap items-center gap-2">
      <FieldTypeSelect value={field.type} onChange={onChangeType} />
      {answers && field.type !== "terms" && (
        <label className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-full border border-border bg-card px-3 text-sm">
          <Switch checked={!!field.required} onCheckedChange={(checked) => onChange({ required: checked })} />
          Obrigatória
        </label>
      )}
      {field.type !== "thankyou" && (
        <MediaButton field={field} onChange={onChange} formId={formId} accountId={accountId} />
      )}
      <DropdownMenu>
        <DropdownMenuTrigger className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-sm transition-colors hover:bg-muted data-[popup-open]:bg-muted">
          <MoreHorizontal className="size-4" />
          Opções
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-60">
          {textual && (
            <DropdownMenuItem onClick={() => setLimitOpen(true)}>
              <Ruler className="size-4" />
              Limite de caracteres
              {field.maxLength ? <span className="ml-auto text-xs text-muted-foreground">{field.maxLength}</span> : null}
            </DropdownMenuItem>
          )}
          {hasLogic && (
            <DropdownMenuItem onClick={() => setLogicOpen(true)}>
              <GitFork className="size-4" />
              Lógica
              {field.logic?.length ? <span className="ml-auto text-xs text-primary">{field.logic.length}</span> : null}
            </DropdownMenuItem>
          )}
          {field.type === "choice" && (
            <>
              <DropdownMenuItem onClick={() => onChange({ allowMultiple: !field.allowMultiple, logic: undefined })}>
                <CheckIcon on={!!field.allowMultiple} />
                Permitir várias respostas
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onChange({ allowOther: !field.allowOther })}>
                <CheckIcon on={!!field.allowOther} />
                Opção “Outro”
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onChange({ randomize: !field.randomize })}>
                <Shuffle className="size-4" />
                Embaralhar opções
                {field.randomize && <span className="ml-auto text-xs text-primary">ligado</span>}
              </DropdownMenuItem>
            </>
          )}
          <DropdownMenuItem onClick={onDuplicate}>
            <Copy className="size-4" />
            Duplicar campo
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={onRemove}>
            <Trash2 className="size-4" />
            Deletar campo
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Popover open={limitOpen} onOpenChange={setLimitOpen}>
        <PopoverTrigger render={<span />} />
        <PopoverContent className="w-64">
          <p className="text-sm font-medium">Limite de caracteres</p>
          <input
            type="number"
            min={0}
            autoFocus
            value={field.maxLength ?? ""}
            onChange={(event) => onChange({ maxLength: Number(event.target.value) || undefined })}
            placeholder="Sem limite"
            className="h-9 rounded-md border border-border bg-background px-2.5 text-sm outline-none focus:border-primary/50"
          />
        </PopoverContent>
      </Popover>

      {hasLogic && (
        <LogicDialog open={logicOpen} onOpenChange={setLogicOpen} field={field} fields={fields} onChange={(logic) => onChange({ logic })} />
      )}
    </div>
  );
}

function CheckIcon({ on }: { on: boolean }) {
  return (
    <span className={cn("flex size-4 items-center justify-center rounded border", on ? "border-primary bg-primary text-primary-foreground" : "border-border")}>
      {on && <span className="size-1.5 rounded-full bg-current" />}
    </span>
  );
}

function MediaButton({
  field,
  onChange,
  formId,
  accountId,
}: {
  field: FormField;
  onChange: (patch: Partial<FormField>) => void;
  formId: string;
  accountId: string;
}) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState(field.mediaUrl ?? "");
  const [shownUrl, setShownUrl] = useState(field.mediaUrl);
  if (shownUrl !== field.mediaUrl) {
    setShownUrl(field.mediaUrl);
    setUrl(field.mediaUrl ?? "");
  }
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        className={cn(
          "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors hover:bg-muted data-[popup-open]:bg-muted",
          field.mediaUrl ? "border-primary/40 bg-primary/5 text-primary" : "border-border bg-card",
        )}
      >
        <ImagePlus className="size-4" />
        Imagem/Vídeo
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80">
        <p className="text-sm font-medium">Imagem ou vídeo acima da pergunta</p>
        <input
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          onBlur={() => onChange({ mediaUrl: url.trim() || undefined })}
          placeholder="Cole o link da imagem, YouTube ou Vimeo"
          className="h-9 rounded-md border border-border bg-background px-2.5 text-sm outline-none focus:border-primary/50"
        />
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md border border-border text-sm hover:bg-muted"
          >
            {uploading ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
            Enviar imagem
          </button>
          {field.mediaUrl && (
            <button
              type="button"
              onClick={() => {
                onChange({ mediaUrl: undefined });
                setUrl("");
              }}
              className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-sm text-destructive hover:bg-destructive/10"
            >
              <X className="size-4" /> Remover
            </button>
          )}
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            setUploading(true);
            const uploaded = await uploadFormImage(accountId, formId, file);
            setUploading(false);
            if (uploaded) {
              onChange({ mediaUrl: uploaded });
              setUrl(uploaded);
            }
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/** Auto-growing text area that looks like the text it edits. */
function InlineText({
  value,
  onChange,
  placeholder,
  className,
  style,
  onKeyDown,
  inputRef,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  className?: string;
  style?: React.CSSProperties;
  onKeyDown?: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  inputRef?: React.RefObject<HTMLTextAreaElement | null>;
}) {
  const localRef = useRef<HTMLTextAreaElement>(null);
  const ref = inputRef ?? localRef;
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${node.scrollHeight}px`;
  }, [value, ref]);
  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={onKeyDown}
      placeholder={placeholder}
      className={cn("w-full resize-none overflow-hidden bg-transparent outline-none placeholder:opacity-40", className)}
      style={style}
    />
  );
}

function QuestionCard({
  field,
  form,
  number,
  numbers,
  onChange,
}: {
  field: FormField;
  form: FormRow;
  number?: number;
  numbers: ReturnType<typeof questionNumbers>;
  onChange: (patch: Partial<FormField>) => void;
}) {
  const theme = resolveTheme(form.theme);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const [mentionOpen, setMentionOpen] = useState(false);
  const previous = form.fields
    .slice(0, form.fields.findIndex((f) => f.id === field.id))
    .filter((f) => FIELD_META[f.type].answers);

  const insertMention = (target: FormField) => {
    const node = titleRef.current;
    const display = toDisplay(field.title, numbers.byId);
    const caret = node?.selectionStart ?? display.length;
    const before = display.slice(0, caret).replace(/@$/, "");
    const after = display.slice(caret);
    const next = `${before}@{${numbers.byId.get(target.id)}} ${after}`;
    onChange({ title: fromDisplay(next, numbers.byNumber) });
    setMentionOpen(false);
    requestAnimationFrame(() => node?.focus());
  };

  const style = {
    fontFamily: `"${theme.font}", ui-sans-serif, system-ui, sans-serif`,
    backgroundColor: theme.backgroundColor,
    backgroundImage: theme.backgroundImage ? `url("${theme.backgroundImage}")` : undefined,
    backgroundSize: "cover",
    backgroundPosition: "center",
  } as React.CSSProperties;
  const answerSoft = `color-mix(in srgb, ${theme.answerColor} 8%, transparent)`;
  const answerLine = `color-mix(in srgb, ${theme.answerColor} 45%, transparent)`;

  return (
    <div className="form-field-enter overflow-hidden rounded-2xl border border-border shadow-sm" style={style}>
      <div className="px-6 py-10 sm:px-12 sm:py-14">
        <div className="flex gap-3">
          {number !== undefined && (
            <span className="mt-1.5 shrink-0 text-sm font-semibold" style={{ color: theme.answerColor }}>
              {number} →
            </span>
          )}
          <div className="min-w-0 flex-1">
            {field.mediaUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={field.mediaUrl} alt="" className="mb-4 max-h-48 rounded-lg object-cover" onError={(e) => (e.currentTarget.style.display = "none")} />
            )}
            <div className="relative">
              <InlineText
                inputRef={titleRef}
                value={toDisplay(field.title, numbers.byId)}
                onChange={(value) => {
                  onChange({ title: fromDisplay(value, numbers.byNumber) });
                  setMentionOpen(value.endsWith("@") && previous.length > 0);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape") setMentionOpen(false);
                }}
                placeholder={field.type === "thankyou" ? "Obrigado por participar!" : "Faça sua pergunta aqui..."}
                className={field.type === "welcome" || field.type === "thankyou" ? "text-3xl font-semibold" : "text-2xl font-semibold"}
                style={{ color: theme.questionColor }}
              />
              {mentionOpen && (
                <div className="form-field-enter absolute top-full left-0 z-20 mt-1 w-72 rounded-lg bg-popover p-1.5 text-popover-foreground shadow-lg ring-1 ring-foreground/10">
                  <p className="px-2 pt-1 pb-1.5 text-xs font-medium text-muted-foreground">Mencionar resposta de</p>
                  {previous.map((target) => (
                    <button
                      key={target.id}
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => insertMention(target)}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
                    >
                      <span className="text-xs font-semibold text-muted-foreground">{numbers.byId.get(target.id)}</span>
                      <span className="truncate">{plainTitle(target, numbers.byId) || FIELD_META[target.type].label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <InlineText
              value={field.description ?? ""}
              onChange={(value) => onChange({ description: value || undefined })}
              placeholder="Se desejar, adicione uma descrição..."
              className="mt-2 text-lg"
              style={{ color: theme.questionColor, opacity: 0.7 }}
            />
            {(field.type !== "thankyou" && field.type !== "welcome" && field.type !== "statement") && (
              <p className="mt-1 text-[11px] opacity-50" style={{ color: theme.questionColor }}>
                Mencione outra pergunta com @, use Shift+Enter para quebra de linha
              </p>
            )}

            <div className="mt-7">
              <AnswerEditor field={field} onChange={onChange} theme={theme} answerSoft={answerSoft} answerLine={answerLine} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function AnswerEditor({
  field,
  onChange,
  theme,
  answerSoft,
  answerLine,
}: {
  field: FormField;
  onChange: (patch: Partial<FormField>) => void;
  theme: ReturnType<typeof resolveTheme>;
  answerSoft: string;
  answerLine: string;
}) {
  const buttonStyle = { backgroundColor: theme.buttonColor, color: "#fff", borderRadius: theme.radius } as React.CSSProperties;
  const fieldClass = "rounded-md border border-black/10 bg-white/70 px-2.5 py-1.5 text-sm text-gray-800 outline-none focus:border-black/30";

  if (field.type === "choice" || field.type === "dropdown") {
    const options = field.options ?? [];
    const setOptions = (next: typeof options) => onChange({ options: next });
    return (
      <div className="flex max-w-md flex-col gap-2">
        {options.map((option, index) => (
          <div
            key={option.id}
            className="group flex items-center gap-3 border px-3 py-1.5"
            style={{ borderRadius: theme.radius, borderColor: answerLine, backgroundColor: answerSoft, color: theme.answerColor }}
          >
            <span className="flex size-6 shrink-0 items-center justify-center rounded border text-xs font-bold" style={{ borderColor: theme.answerColor }}>
              {field.type === "choice" ? LETTERS[index] : index + 1}
            </span>
            <input
              value={option.label}
              onChange={(event) => setOptions(options.map((o) => (o.id === option.id ? { ...o, label: event.target.value } : o)))}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  const next = [...options];
                  next.splice(index + 1, 0, { id: newFieldId(), label: "" });
                  setOptions(next);
                  requestAnimationFrame(() => {
                    const inputs = (event.currentTarget.closest(".flex-col") as HTMLElement | null)?.querySelectorAll("input");
                    (inputs?.[index + 1] as HTMLInputElement | undefined)?.focus();
                  });
                }
              }}
              placeholder={`Opção ${index + 1}`}
              className="min-w-0 flex-1 bg-transparent text-lg outline-none placeholder:opacity-40"
            />
            <button
              type="button"
              aria-label="Remover opção"
              onClick={() => setOptions(options.filter((o) => o.id !== option.id))}
              className="opacity-0 transition-opacity group-hover:opacity-70 hover:!opacity-100"
            >
              <X className="size-4" />
            </button>
          </div>
        ))}
        {field.allowOther && field.type === "choice" && (
          <div className="flex items-center gap-3 border border-dashed px-3 py-2 opacity-70" style={{ borderRadius: theme.radius, borderColor: answerLine, color: theme.answerColor }}>
            <span className="flex size-6 items-center justify-center rounded border text-xs font-bold" style={{ borderColor: theme.answerColor }}>
              {LETTERS[options.length]}
            </span>
            Outro…
          </div>
        )}
        <button
          type="button"
          onClick={() => setOptions([...options, { id: newFieldId(), label: "" }])}
          className="self-start text-sm font-medium underline-offset-4 hover:underline"
          style={{ color: theme.answerColor }}
        >
          + Adicionar opção
        </button>
        {field.type === "dropdown" && (
          <BulkOptions onAdd={(labels) => setOptions([...options, ...labels.map((label) => ({ id: newFieldId(), label }))])} />
        )}
      </div>
    );
  }

  if (field.type === "scale") {
    const min = field.scaleMin ?? 0;
    const max = field.scaleMax ?? 10;
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {Array.from({ length: max - min + 1 }, (_, i) => min + i).map((step) => (
            <span
              key={step}
              className="flex h-11 min-w-10 flex-1 items-center justify-center border text-lg font-semibold"
              style={{ borderRadius: theme.radius, borderColor: answerLine, backgroundColor: answerSoft, color: theme.answerColor }}
            >
              {step}
            </span>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm text-gray-600">
          De
          <AppSelect aria-label="Início da escala" value={min} onChange={(next) => onChange({ scaleMin: Number(next) })} className="w-20">
            {[0, 1].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </AppSelect>
          até
          <AppSelect aria-label="Fim da escala" value={max} onChange={(next) => onChange({ scaleMax: Number(next) })} className="w-20">
            {[3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </AppSelect>
          <input value={field.scaleMinLabel ?? ""} onChange={(e) => onChange({ scaleMinLabel: e.target.value })} placeholder="Rótulo do início" className={`${fieldClass} flex-1`} />
          <input value={field.scaleMaxLabel ?? ""} onChange={(e) => onChange({ scaleMaxLabel: e.target.value })} placeholder="Rótulo do fim" className={`${fieldClass} flex-1`} />
        </div>
      </div>
    );
  }

  if (field.type === "terms") {
    return (
      <div className="space-y-3">
        <textarea
          value={field.termsText ?? ""}
          onChange={(e) => onChange({ termsText: e.target.value })}
          rows={5}
          placeholder="Cole aqui o texto dos termos"
          className="w-full rounded-lg border border-black/10 bg-white/70 p-3 text-sm text-gray-800 outline-none focus:border-black/30"
        />
        <span className="inline-flex items-center gap-2 border px-4 py-2 text-base" style={{ borderRadius: theme.radius, borderColor: answerLine, color: theme.answerColor, backgroundColor: answerSoft }}>
          <span className="size-4 rounded border" style={{ borderColor: theme.answerColor }} />
          Li e aceito
        </span>
      </div>
    );
  }

  if (field.type === "welcome" || field.type === "statement") {
    return (
      <div className="flex items-center gap-3">
        <input
          value={field.buttonLabel ?? ""}
          onChange={(e) => onChange({ buttonLabel: e.target.value || undefined })}
          placeholder={field.type === "welcome" ? "Começar" : "Continuar"}
          className="w-40 px-4 py-2.5 text-base font-semibold outline-none placeholder:text-white/70"
          style={buttonStyle}
        />
        <span className="text-xs text-gray-500">texto do botão</span>
      </div>
    );
  }

  if (field.type === "thankyou") {
    return (
      <div className="max-w-md space-y-2 rounded-xl border border-black/10 bg-white/70 p-3 text-sm text-gray-700">
        <p className="font-medium">Botão no final (opcional)</p>
        <input value={field.redirectUrl ?? ""} onChange={(e) => onChange({ redirectUrl: e.target.value.trim() || undefined })} placeholder="https://seu-site.com/obrigado" className={`${fieldClass} w-full`} />
        <input value={field.buttonLabel ?? ""} onChange={(e) => onChange({ buttonLabel: e.target.value || undefined })} placeholder="Texto do botão (ex.: Falar no WhatsApp)" className={`${fieldClass} w-full`} />
        <label className="flex items-center gap-2">
          <Checkbox checked={!!field.autoRedirect} onCheckedChange={(checked) => onChange({ autoRedirect: checked === true })} />
          Levar automaticamente para o link após 2 segundos
        </label>
      </div>
    );
  }

  const placeholders: Partial<Record<FormFieldType, string>> = {
    email: "nome@exemplo.com",
    phone: "(11) 99999-9999",
    date: "dd/mm/aaaa",
    url: "https://",
    cpf: "000.000.000-00",
    cnpj: "00.000.000/0000-00",
    number: "0",
    money: "R$ 0,00",
    address: "CEP, rua, número, cidade…",
  };
  return (
    <input
      value={field.placeholder ?? ""}
      onChange={(e) => onChange({ placeholder: e.target.value || undefined })}
      placeholder={placeholders[field.type] ?? "Sua resposta..."}
      className="w-full border-0 border-b-2 bg-transparent pb-2 text-2xl outline-none placeholder:opacity-40"
      style={{ color: theme.answerColor, borderColor: answerLine }}
      title="Texto de exemplo que aparece no campo"
    />
  );
}

function BulkOptions({ onAdd }: { onAdd: (labels: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className="self-start text-xs text-gray-500 underline-offset-4 hover:underline">Colar lista de opções</PopoverTrigger>
      <PopoverContent align="start" className="w-80">
        <p className="text-sm font-medium">Uma opção por linha</p>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} className="rounded-md border border-border bg-background p-2 text-sm outline-none" />
        <button
          type="button"
          onClick={() => {
            onAdd(text.split("\n").map((line) => line.trim()).filter(Boolean));
            setText("");
            setOpen(false);
          }}
          className="h-8 rounded-md bg-primary text-sm font-medium text-primary-foreground"
        >
          Adicionar
        </button>
      </PopoverContent>
    </Popover>
  );
}

const CRM_TARGET_LABEL: Record<Exclude<FormCrmTarget, "custom">, string> = {
  none: "Não salvar no lead",
  name: "Nome do contato",
  email: "E-mail do contato",
  phone: "Telefone (WhatsApp)",
  company: "Empresa",
};

function EndingStageRow({ field, crm, onChange }: { field: FormField; crm: CrmTargets; onChange: (patch: Partial<FormField>) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-sm">
      <span className="font-medium text-foreground">Quem termina aqui entra no funil em</span>
      <AppSelect
        value={field.crmStageId ?? ""}
        onChange={(next) => onChange({ crmStageId: next || undefined })}
        className="min-w-56"
      >
        <option value="">Etapa padrão do formulário</option>
        {crm.stages.map((stage) => (
          <option key={stage.id} value={stage.id}>
            {stage.name}
          </option>
        ))}
      </AppSelect>
    </div>
  );
}

function CrmTargetRow({ field, crm, onChange }: { field: FormField; crm: CrmTargets; onChange: (patch: Partial<FormField>) => void }) {
  const target = field.crmTarget ?? "custom";
  const value = target === "custom" ? `custom:${field.crmFieldName ?? ""}` : target;
  const fallbackName = answerFieldName({ ...field, crmFieldName: undefined });
  const customName = field.crmFieldName || fallbackName;
  const exists = crm.customFields.includes(customName);
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-sm">
      <span className="font-medium text-foreground">No CRM, salvar resposta em</span>
      <AppSelect
        value={value}
        onChange={(next) => {
          if (next.startsWith("custom:")) onChange({ crmTarget: "custom", crmFieldName: next.slice(7) || undefined });
          else onChange({ crmTarget: next as FormCrmTarget, crmFieldName: undefined });
        }}
        className="min-w-56"
      >
        {(Object.keys(CRM_TARGET_LABEL) as (keyof typeof CRM_TARGET_LABEL)[]).map((key) => (
          <option key={key} value={key}>
            {CRM_TARGET_LABEL[key]}
          </option>
        ))}
        <optgroup label="Campos do lead">
          <option value="custom:">{exists ? `Campo “${fallbackName}”` : `Novo campo “${fallbackName || "pergunta"}”`}</option>
          {crm.customFields
            .filter((name) => name !== fallbackName)
            .map((name) => (
              <option key={name} value={`custom:${name}`}>
                {name}
              </option>
            ))}
        </optgroup>
      </AppSelect>
      {target === "custom" && !exists && customName && (
        <span className="text-xs text-muted-foreground">o campo é criado no primeiro envio</span>
      )}
    </div>
  );
}
