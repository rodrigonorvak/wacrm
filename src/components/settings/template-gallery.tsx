'use client';

import { useState } from 'react';
import { AlertCircle, Copy, ExternalLink, FileText, ImageIcon, Loader2, Pencil, Phone, Play, Reply, RotateCcw, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { MessageTemplate, MessageTemplateStatus, TemplateButton } from '@/types';
import { cn } from '@/lib/utils';

const STATUS_COLORS: Record<MessageTemplateStatus, string> = {
  APPROVED: '#0b9b76',
  PENDING: '#d97706',
  IN_APPEAL: '#2f6bff',
  REJECTED: '#dc2626',
  PAUSED: '#ea580c',
  DISABLED: '#dc2626',
  DRAFT: '#64748b',
  PENDING_DELETION: '#64748b',
};

const GROUPS = [
  { id: 'all', label: 'Todos', statuses: null },
  { id: 'approved', label: 'Aprovados', statuses: ['APPROVED'] },
  { id: 'review', label: 'Em análise', statuses: ['PENDING', 'IN_APPEAL'] },
  { id: 'problem', label: 'Com problema', statuses: ['REJECTED', 'PAUSED', 'DISABLED'] },
  { id: 'draft', label: 'Rascunhos', statuses: ['DRAFT', 'PENDING_DELETION'] },
] as const;
type Group = (typeof GROUPS)[number];

const statusOf = (template: MessageTemplate): MessageTemplateStatus => template.status || 'DRAFT';
const inGroup = (template: MessageTemplate, group: Group) =>
  !group.statuses || (group.statuses as readonly string[]).includes(statusOf(template));

const ACCENTS: Record<string, string> = {
  aniversario: 'aniversário', pascoa: 'páscoa', saudacao: 'saudação', formulario: 'formulário', confirmacao: 'confirmação',
  promocao: 'promoção', avaliacao: 'avaliação', reuniao: 'reunião', orcamento: 'orçamento', cobranca: 'cobrança',
};

/** "malybo_boas_vindas_v2" → "Boas-vindas" (Meta only accepts names like the first). */
export function readableName(name: string, prefix = ''): string {
  const clean = (prefix && name.startsWith(prefix) ? name.slice(prefix.length) : name).replace(/_v\d+$/, '');
  const text = clean.split('_').filter(Boolean).map((word) => ACCENTS[word] ?? word).join(' ').replace('boas vindas', 'boas-vindas') || name;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** First word shared by every template, such as the company name. */
export function sharedPrefix(names: string[]): string {
  const first = names[0]?.split('_')[0];
  return first && names.length > 1 && names.every((name) => name.startsWith(`${first}_`)) ? `${first}_` : '';
}

const BUTTON_ICONS: Record<TemplateButton['type'], typeof Reply> = {
  QUICK_REPLY: Reply, URL: ExternalLink, PHONE_NUMBER: Phone, COPY_CODE: Copy,
};

function Body({ text, samples }: { text: string; samples?: string[] }) {
  return (
    <p className="whitespace-pre-line break-words">
      {text.split(/(\{\{\d+\}\})/).map((part, index) => {
        const variable = part.match(/^\{\{(\d+)\}\}$/);
        if (!variable) return part;
        return (
          <span key={index} title={`Campo que muda: ${part}`} className="wa-field rounded px-1 font-medium">
            {samples?.[Number(variable[1]) - 1] || part}
          </span>
        );
      })}
    </p>
  );
}

/** The message as the customer sees it on WhatsApp. */
function Bubble({ template }: { template: MessageTemplate }) {
  const { header_type: header, header_media_url: media } = template;
  return (
    <div className="w-full max-w-[300px] text-sm leading-5">
      <div className="wa-in overflow-hidden rounded-xl rounded-tl-sm">
        {header === 'image' && media ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={media} alt="" loading="lazy" className="aspect-[1.91] w-full object-cover" />
        ) : header && header !== 'text' ? (
          <div className="flex aspect-[1.91] items-center justify-center bg-[#8696a0]/25 text-[#8696a0]">
            {header === 'video' ? <Play className="size-8" /> : header === 'image' ? <ImageIcon className="size-8" /> : <FileText className="size-8" />}
          </div>
        ) : null}
        <div className="px-3 py-2">
          {header === 'text' && template.header_content && <p className="mb-1 font-semibold">{template.header_content}</p>}
          <Body text={template.body_text} samples={template.sample_values?.body} />
          {template.footer_text && <p className="mt-1 text-xs opacity-65">{template.footer_text}</p>}
        </div>
        {template.buttons?.map((button, index) => {
          const Icon = BUTTON_ICONS[button.type] ?? Reply;
          return (
            <div key={index} className="flex items-center justify-center gap-2 wa-link border-t border-[#8696a0]/20 px-3 py-2.5 font-medium">
              <Icon className="size-4 shrink-0" aria-hidden />
              <span className="truncate">{button.text}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function TemplateGallery({ templates, deletingId, formatError, onEdit, onDelete }: {
  templates: MessageTemplate[];
  deletingId: string | null;
  formatError: (error: string) => string;
  onEdit: (template: MessageTemplate) => void;
  onDelete: (template: MessageTemplate) => void;
}) {
  const t = useTranslations('Settings.templates');
  const [selected, setSelected] = useState<Group['id']>('all');
  const prefix = sharedPrefix(templates.map((template) => template.name));
  const groups = GROUPS.map((group) => ({ ...group, count: templates.filter((template) => inGroup(template, group)).length }))
    .filter((group) => group.count > 0);
  // The chosen group can disappear after a sync: fall back to all of them.
  const current = groups.find((group) => group.id === selected) ?? groups[0];
  const actionClass = 'flex size-9 items-center justify-center rounded-full text-muted-foreground transition-colors';

  return (
    <div>
      {groups.length > 2 && (
        <div role="radiogroup" aria-label="Filtrar por situação" className="-mx-1 mb-5 flex gap-1 overflow-x-auto px-1 [scrollbar-width:none]">
          {groups.map((group) => (
            <button
              key={group.id}
              type="button"
              role="radio"
              aria-checked={group.id === current?.id}
              onClick={() => setSelected(group.id)}
              className={cn(
                'shrink-0 rounded-full px-4 py-1.5 text-sm font-medium transition-colors max-lg:min-h-11',
                group.id === current?.id ? 'chip-on' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              {group.label} <span className="ml-0.5 tabular-nums opacity-70">{group.count}</span>
            </button>
          ))}
        </div>
      )}
      <ul key={current?.id} className="crm-stagger grid gap-5 md:grid-cols-2 2xl:grid-cols-3">
        {templates.filter((template) => !current || inGroup(template, current)).map((template) => {
          const status = statusOf(template);
          const problem = template.rejection_reason || (template.submission_error && formatError(template.submission_error));
          const canEdit = status === 'APPROVED';
          const canResubmit = status === 'REJECTED' || status === 'PAUSED';
          return (
            <li key={template.id} className="flex flex-col overflow-hidden rounded-3xl border border-border bg-card">
              <div className="inbox-chat-surface flex flex-1 items-center justify-center px-5 py-6">
                <Bubble template={template} />
              </div>
              {problem && (
                <p className="flex items-start gap-2 bg-destructive/10 px-5 py-2.5 text-[13px] leading-5 text-destructive">
                  <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden /> {problem}
                </p>
              )}
              <div className="flex items-center gap-1 py-3 pr-3 pl-5">
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-[15px] font-semibold text-foreground" title={template.name}>{readableName(template.name, prefix)}</h3>
                  <p className="mt-0.5 flex items-center gap-1.5 text-[13px] text-muted-foreground">
                    <i className="size-2 shrink-0 rounded-full" style={{ backgroundColor: STATUS_COLORS[status] }} aria-hidden />
                    <span className="truncate">
                      {t(`statuses.${status}`)} · {t(`categories.${template.category}`)}
                      {template.quality_score && template.quality_score !== 'GREEN' && ` · qualidade ${template.quality_score === 'YELLOW' ? 'média' : 'baixa'}`}
                    </span>
                  </p>
                </div>
                {(canEdit || canResubmit) && (
                  <button type="button" onClick={() => onEdit(template)} title={t(canEdit ? 'editTitle' : 'resubmitTitle')} aria-label={t(canEdit ? 'editLabel' : 'resubmitLabel')} className={cn(actionClass, 'hover:bg-muted hover:text-foreground')}>
                    {canEdit ? <Pencil className="size-4" /> : <RotateCcw className="size-4" />}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onDelete(template)}
                  disabled={deletingId === template.id}
                  title={t(template.meta_template_id ? 'deleteMetaLocallyTitle' : 'deleteLocallyTitle')}
                  aria-label={t(template.meta_template_id ? 'deleteMetaLocallyAria' : 'deleteLocallyAria')}
                  className={cn(actionClass, 'hover:bg-destructive/10 hover:text-destructive')}
                >
                  {deletingId === template.id ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
