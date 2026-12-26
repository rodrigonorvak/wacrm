/**
 * Shared editor primitives used by both the linear-list and canvas
 * views of a flow.
 *
 * What lives here vs in flow-builder.tsx / flow-canvas.tsx:
 *   - Types and metadata that BOTH views need to render a node
 *     consistently (icon, label, color, 1-line summary).
 *   - Editing-only helpers (defaultConfigFor, slugify, uniqueNodeKey,
 *     BuilderState) stay in flow-builder.tsx until the canvas grows
 *     editing affordances — pulled across in the PR that adds them.
 *
 * Why .tsx and not .ts: NODE_META holds lucide icon components, which
 * are typed as React components; importing them from a .ts module
 * works at runtime but trips TypeScript's
 * `verbatimModuleSyntax`-related linting in some setups. Keeping the
 * file .tsx future-proofs it for inline JSX in node-card renderers.
 */

import {
  Bot,
  Clock,
  Flag,
  GitFork,
  Inbox,
  ListChecks,
  ListPlus,
  MessageCircle,
  Paperclip,
  PlayCircle,
  Shuffle,
  StickyNote,
  Tag,
  UserPlus,
  Workflow,
} from 'lucide-react';

import { showFields } from '@/lib/flows/answers';
import { ACTIONS, actionsOf } from '@/lib/flows/actions';
import { aiStepOf, noteOf, randomizerOf, stepConditions, pathName } from '@/lib/flows/logic';
import { messageSummary } from '@/lib/flows/message';
import { waitText } from './logic-text';


// ============================================================
// Node-type union — single source of truth for every place the UI
// enumerates types (add menu, type pickers, switch statements). Kept
// in lockstep with `FlowNodeType` in src/lib/flows/types.ts (which
// drives the engine's exhaustiveness check); a divergence between the
// two is always a bug.
// ============================================================

export type NodeType =
  | 'start'
  | 'message'
  | 'send_message'
  | 'send_buttons'
  | 'send_list'
  | 'send_media'
  | 'collect_input'
  | 'condition'
  | 'set_tag'
  | 'wait'
  | 'actions'
  | 'randomizer'
  | 'start_flow'
  | 'ai'
  | 'note'
  | 'handoff'
  | 'end';

export interface BuilderNode {
  node_key: string;
  node_type: NodeType;
  config: Record<string, unknown>;
  /** Optional in v1 — defaults to 0 in the DB. Canvas view reads it
   *  to position nodes; list view ignores it. */
  position_x?: number;
  position_y?: number;
}

// ============================================================
// Per-node-type metadata used to render icons + labels everywhere
// the user sees a node summary.
// ============================================================

// ------------------------------------------------------------
// Node categories — buckets the add-step menu groups types under so
// the picker stays scannable as the type list grows, and so a fork
// adding its own node types has an obvious place to slot them.
//
// Note there's no "Events / Triggers" category: in wacrm a flow is
// triggered by flow-level config (`trigger_type`), not by a node on
// the canvas, so `start` is just the entry point under Flow control.
// ------------------------------------------------------------

export type NodeCategory = 'messaging' | 'ai' | 'logic' | 'flow' | 'extra';

/** Category labels + the order they render in the add-step menu. */
export const NODE_CATEGORIES: { id: NodeCategory; label: string }[] = [
  { id: 'messaging', label: 'Mensagens' },
  { id: 'ai', label: 'IA' },
  { id: 'logic', label: 'Lógica' },
  { id: 'flow', label: 'Atendimento' },
  { id: 'extra', label: 'Extras' },
];

export const NODE_META: Record<
  NodeType,
  {
    label: string;
    icon: typeof Workflow;
    color: string;
    blurb: string;
    category: NodeCategory;
  }
> = {
  start: {
    label: 'Início',
    icon: PlayCircle,
    color: 'text-foreground',
    blurb: 'Ponto inicial do fluxo',
    category: 'flow',
  },
  message: {
    label: 'Mensagem',
    icon: MessageCircle,
    color: 'text-foreground',
    blurb: 'Texto, botões, imagem, áudio, cartões e perguntas',
    category: 'messaging',
  },
  send_message: {
    label: 'Enviar mensagem',
    icon: MessageCircle,
    color: 'text-foreground',
    blurb: 'Envia uma mensagem de texto',
    category: 'messaging',
  },
  send_buttons: {
    label: 'Enviar botões',
    icon: ListChecks,
    color: 'text-foreground',
    blurb: 'Envia botões de resposta rápida',
    category: 'messaging',
  },
  send_list: {
    label: 'Enviar lista',
    icon: ListPlus,
    color: 'text-foreground',
    blurb: 'Envia uma lista de opções selecionáveis',
    category: 'messaging',
  },
  send_media: {
    label: 'Enviar mídia',
    icon: Paperclip,
    color: 'text-foreground',
    blurb: 'Envia uma imagem, vídeo ou documento',
    category: 'messaging',
  },
  collect_input: {
    label: 'Coletar resposta',
    icon: Inbox,
    color: 'text-foreground',
    blurb: 'Faz uma pergunta e salva a resposta',
    category: 'logic',
  },
  condition: {
    label: 'Condição',
    icon: GitFork,
    color: 'text-foreground',
    blurb: 'Cria caminhos com base em uma regra',
    category: 'logic',
  },
  set_tag: {
    label: 'Etiquetar contato',
    icon: Tag,
    color: 'text-foreground',
    blurb: 'Adiciona ou remove uma etiqueta do contato',
    category: 'logic',
  },
  wait: {
    label: 'Atraso inteligente',
    icon: Clock,
    color: 'text-foreground',
    blurb: 'Aguarda um tempo e continua sozinho',
    category: 'logic',
  },
  actions: {
    label: 'Ações',
    icon: ListChecks,
    color: 'text-foreground',
    blurb: 'Muda o contato, o funil e a conversa',
    category: 'logic',
  },
  randomizer: {
    label: 'Randomizador',
    icon: Shuffle,
    color: 'text-foreground',
    blurb: 'Divide as pessoas entre caminhos',
    category: 'logic',
  },
  start_flow: {
    label: 'Iniciar automação',
    icon: Workflow,
    color: 'text-foreground',
    blurb: 'Encerra este fluxo e começa outro',
    category: 'messaging',
  },
  ai: {
    label: 'Etapa de IA',
    icon: Bot,
    color: 'text-foreground',
    blurb: 'A IA da empresa conversa até cumprir um objetivo',
    category: 'ai',
  },
  note: {
    label: 'Comentário',
    icon: StickyNote,
    color: 'text-foreground',
    blurb: 'Anotação no quadro, que o cliente não vê',
    category: 'extra',
  },
  handoff: {
    label: 'Encaminhar para atendente',
    icon: UserPlus,
    color: 'text-foreground',
    blurb: 'Encaminha a conversa para uma pessoa',
    category: 'flow',
  },
  end: {
    label: 'Fim',
    icon: Flag,
    color: 'text-muted-foreground',
    blurb: 'Encerra o fluxo',
    category: 'flow',
  },
};

/**
 * Bucket an ordered list of node types by category, preserving both
 * the category order (NODE_CATEGORIES) and the within-category order
 * of the input list. Empty categories are dropped. Used by both the
 * canvas and list add-step menus so they stay in lockstep.
 */
export function groupNodeTypesByCategory(
  types: NodeType[]
): { id: NodeCategory; label: string; types: NodeType[] }[] {
  return NODE_CATEGORIES.map(({ id, label }) => ({
    id,
    label,
    types: types.filter((t) => NODE_META[t].category === id),
  })).filter((group) => group.types.length > 0);
}

// ============================================================
// Per-node-type color system.
//
// Each node type gets its own hue so the canvas reads at a glance —
// what KIND of step is this. Kept as raw oklch (not Tailwind classes)
// so a node card can tint its icon chip, type label, selection ring,
// and edge ports from one source, the way the Flow Builder design
// handoff does. Hues sit in the same oklch family as the app tokens
// in globals.css; they don't replace --primary (the accent), they
// complement it. `nodeColors()` derives the soft/ring/text variants.
// ============================================================

/** The list, on the channel of the flow. */
export const flowsHref = (channel?: string) =>
  channel === 'instagram' ? '/flows?canal=instagram' : '/flows';

/** Steps the channel can execute. */
export const channelNodeTypes = (types: NodeType[], channel?: string) =>
  channel === 'instagram' ? types.filter((type) => type !== 'send_list') : types;

const MAGENTA = { l: 0.6, c: 0.24, h: 3 };
const MESSAGE = { l: 0.64, c: 0.15, h: 155 };

// One colour per KIND of step, not per step: messages, actions, choices,
// time and endings.
const NODE_HUE: Record<NodeType, { l: number; c: number; h: number }> = {
  start: MAGENTA,
  message: MESSAGE,
  send_message: MESSAGE,
  send_buttons: MESSAGE,
  send_list: MESSAGE,
  send_media: MESSAGE,
  collect_input: MESSAGE,
  condition: { l: 0.62, c: 0.14, h: 254 },
  set_tag: MAGENTA,
  handoff: MAGENTA,
  wait: { l: 0.74, c: 0.15, h: 70 },
  end: { l: 0.55, c: 0.01, h: 260 },
  actions: MAGENTA,
  start_flow: MAGENTA,
  ai: MESSAGE,
  randomizer: { l: 0.62, c: 0.11, h: 205 },
  note: { l: 0.74, c: 0.15, h: 70 },
};

export interface NodeColors {
  /** Full-strength hue — icon glyph, selection ring, port fill. */
  solid: string;
  /** ~14% tint — icon chip background, soft fills. */
  soft: string;
  /** ~45% tint — hover border / focus ring. */
  ring: string;
  /** Hue for the uppercase type label, kept readable in BOTH modes. */
  text: string;
}

export function nodeColors(type: NodeType): NodeColors {
  const t = NODE_HUE[type];
  const solid = `oklch(${t.l} ${t.c} ${t.h})`;
  return {
    solid,
    soft: `oklch(${t.l} ${t.c} ${t.h} / 0.14)`,
    ring: `oklch(${t.l} ${t.c} ${t.h} / 0.45)`,
    // Blend the hue toward the live --foreground token so the label
    // holds contrast in BOTH modes: in dark mode --foreground is
    // near-white (the label lightens to read on the dark card), in
    // light mode it's near-black (the label darkens to read on the
    // white card). The old fixed-light value only worked on dark.
    text: `color-mix(in oklch, ${solid}, var(--foreground) 38%)`,
  };
}

// ============================================================
// Pure editing helpers — used by forms in both views.
// ============================================================

/**
 * Coerce an arbitrary string into a stable identifier (node_key,
 * reply_id, etc.). Lowercases, collapses non-alphanumerics into
 * single underscores, and trims leading/trailing underscores. Falls
 * back to `fallback` for inputs that reduce to an empty string.
 */
export function slugify(s: string, fallback: string): string {
  const cleaned = s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || fallback;
}

// ============================================================
// Summary helpers — short, single-line content previews used in
// collapsed node cards (list view) and node tiles (canvas view).
// Returns null when there's nothing meaningful to show (start/end,
// or a freshly-added node with no fields filled in).
// ============================================================

export function truncate(s: string, max = 80): string {
  const clean = s.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return clean.slice(0, max - 1) + '…';
}

export function summarizeNode(
  node: BuilderNode,
  t?: (key: string, values?: Record<string, string | number>) => string
): string | null {
  const cfg = node.config;
  switch (node.node_type) {
    case 'start':
    case 'end':
      return null;
    case 'message':
      return truncate(showFields(messageSummary(cfg))) || null;
    case 'send_message': {
      const text = typeof cfg.text === 'string' ? cfg.text : '';
      return text.length > 0 ? truncate(text) : null;
    }
    case 'send_buttons': {
      const text = typeof cfg.text === 'string' ? cfg.text : '';
      const buttons = Array.isArray(cfg.buttons)
        ? (cfg.buttons as Array<Record<string, unknown>>)
        : [];
      const titles = buttons
        .map((b) => (typeof b.title === 'string' ? b.title : ''))
        .filter(Boolean)
        .join(' / ');
      if (text.length > 0) {
        return titles
          ? `${truncate(text, 40)} · ${truncate(titles, 35)}`
          : truncate(text);
      }
      return titles || null;
    }
    case 'send_list': {
      const text = typeof cfg.text === 'string' ? cfg.text : '';
      const sections = Array.isArray(cfg.sections)
        ? (cfg.sections as Array<Record<string, unknown>>)
        : [];
      const rowCount = sections.reduce<number>((sum, s) => {
        const rows = Array.isArray(s.rows) ? s.rows : [];
        return sum + rows.length;
      }, 0);
      if (text.length > 0) {
        return rowCount > 0
          ? `${truncate(text, 50)} · ${t ? t('options', { count: rowCount }) : `${rowCount} option${rowCount === 1 ? '' : 's'}`}`
          : truncate(text);
      }
      return rowCount > 0
        ? t
          ? t('optionsAcrossSections', { rowCount, sectionCount: sections.length })
          : `${rowCount} option${rowCount === 1 ? '' : 's'} across ${sections.length} section${sections.length === 1 ? '' : 's'}`
        : null;
    }
    case 'send_media': {
      const mediaType =
        typeof cfg.media_type === 'string' ? cfg.media_type : '';
      const filename = typeof cfg.filename === 'string' ? cfg.filename : '';
      const url = typeof cfg.media_url === 'string' ? cfg.media_url : '';
      const caption = typeof cfg.caption === 'string' ? cfg.caption : '';
      const label = mediaType
        ? t ? t(mediaType) || (mediaType.charAt(0).toUpperCase() + mediaType.slice(1)) : mediaType.charAt(0).toUpperCase() + mediaType.slice(1)
        : t ? t('media') : 'Media';
      if (!url) return t ? t('noFile', { label }) : `${label} (no file uploaded)`;
      const name = filename || url.split('/').pop() || 'file';
      return caption
        ? `${label}: ${truncate(name, 30)} · ${truncate(caption, 40)}`
        : `${label}: ${truncate(name, 60)}`;
    }
    case 'collect_input': {
      const prompt = typeof cfg.prompt_text === 'string' ? cfg.prompt_text : '';
      return prompt.length > 0 ? truncate(prompt) : null;
    }
    case 'condition': {
      if (Array.isArray(cfg.conditions)) {
        const { conditions, match } = stepConditions(cfg);
        return conditions.length === 0 ? null
          : conditions.length === 1 ? '1 condição' : `${match === 'any' ? 'Qualquer uma' : 'Todas'} de ${conditions.length} condições`;
      }
      if (cfg.subject === 'instagram_follows') return 'Segue o perfil no Instagram';
      const subjectKey =
        typeof cfg.subject_key === 'string' ? cfg.subject_key : '';
      if (!subjectKey) return null;
      const subject =
        cfg.subject === 'tag'
          ? 'tag'
          : cfg.subject === 'contact_field'
            ? 'field'
            : 'var';
      const subjectStr =
        subject === 'tag'
          ? t ? t('hasTag', { tag: truncate(subjectKey, 24) }) : `has tag ${truncate(subjectKey, 24)}`
          : t
            ? t(subject === 'field' ? 'subjectField' : 'subjectVar', { key: subjectKey })
            : `${subject}.${subjectKey}`;
      const op =
        cfg.operator === 'equals'
          ? t ? t('opEquals') : '=='
          : cfg.operator === 'contains'
            ? t ? t('opContains') : 'contains'
            : cfg.operator === 'present'
              ? t ? t('opExists') : 'exists'
              : cfg.operator === 'absent'
                ? t ? t('opMissing') : 'missing'
                : '';
      const value = typeof cfg.value === 'string' ? cfg.value : '';
      const valStr =
        (cfg.operator === 'equals' || cfg.operator === 'contains') && value
          ? ` "${truncate(value, 20)}"`
          : '';
      return subject === 'tag' ? subjectStr : `${subjectStr} ${op}${valStr}`;
    }
    case 'set_tag': {
      const mode = cfg.mode === 'remove' ? (t ? t('modeRemove') : 'Remove') : (t ? t('modeAdd') : 'Add');
      const tagId = typeof cfg.tag_id === 'string' ? cfg.tag_id : '';
      // No tag name available without an async lookup here; show a
      // short prefix of the UUID so users can disambiguate between
      // multiple set_tag nodes at a glance.
      return tagId
        ? t ? t('tagPicked', { mode, tag: tagId.slice(0, 8) }) : `${mode} tag ${tagId.slice(0, 8)}…`
        : t ? t('tagNone', { mode }) : `${mode} tag (none picked)`;
    }
    case 'wait':
      return waitText(cfg);
    case 'actions':
      return truncate(actionsOf(cfg).actions.map(({ kind }) => ACTIONS[kind]?.label).join(', ')) || null;
    case 'randomizer':
      return randomizerOf(cfg).paths.map(({ percent }, i) => `${pathName(i)} ${percent}%`).join(' · ');
    case 'start_flow':
      return null;
    case 'ai':
      return truncate(aiStepOf(cfg).goal) || null;
    case 'note':
      return truncate(noteOf(cfg).text) || null;
    case 'handoff': {
      const note = typeof cfg.note === 'string' ? cfg.note : '';
      return note.length > 0 ? truncate(note) : null;
    }
  }
}
