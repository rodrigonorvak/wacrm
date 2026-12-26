/** How the steps of logic and the actions read in one line, on the board and in the lists. */
import { ACTIONS, META_EVENTS, PAUSES, type FlowAction } from '@/lib/flows/actions';
import { SYSTEM_FIELDS } from '@/lib/flows/contact-trigger';
import { showFields } from '@/lib/flows/answers';
import { WEEKDAYS, type ConditionSubjectId, type StepCondition } from '@/lib/flows/logic';
import type { SystemField, WaitNodeConfig } from '@/lib/flows/types';

type NameOf = (id: unknown) => string | undefined;
export const GONE = 'Item apagado';

const UNITS = { seconds: ['segundo', 'segundos'], minutes: ['minuto', 'minutos'], hours: ['hora', 'horas'], days: ['dia', 'dias'] };

export function hoursText(hours: WaitNodeConfig['hours']): string {
  if (!hours) return '';
  const days = [...hours.days].sort((a, b) => a - b);
  const which = days.length === 7 ? 'todos os dias' : days.join() === '1,2,3,4,5' ? 'seg a sex' : days.map((day) => WEEKDAYS[day]).join(', ');
  return `das ${hours.from} às ${hours.to}, ${which || 'nenhum dia'}`;
}

export function waitText(raw: Record<string, unknown>): string | null {
  const { amount = 0, unit = 'minutes', mode, date, hours } = raw as Partial<WaitNodeConfig>;
  const only = hours ? ` · ${hoursText(hours)}` : '';
  if (mode === 'date') {
    if (date?.source === 'custom_field') return date.field_id ? `até a data do contato${only}` : null;
    return date?.day ? `até ${date.day.split('-').reverse().join('/')} às ${date.time}${only}` : null;
  }
  return amount >= 1 ? `${amount} ${UNITS[unit][amount === 1 ? 0 : 1]}${only}` : null;
}

export const SUBJECTS: Record<ConditionSubjectId, string> = {
  tag: 'Etiqueta',
  custom_field: 'Campo do usuário',
  system_field: 'Campo do sistema',
  var: 'Resposta deste fluxo',
  deal_stage: 'Etapa do funil',
  last_message: 'Última mensagem da pessoa',
  window_open: 'Janela de 24 horas',
  ig_follows: 'Segue o seu perfil',
  ig_followed: 'Você segue a pessoa',
  ig_verified: 'Conta verificada',
  ig_followers: 'Número de seguidores',
};

const PAST = { minutes: 'minutos', hours: 'horas', days: 'dias' };
const YES: Partial<Record<ConditionSubjectId, [string, string]>> = {
  tag: ['Tem a etiqueta', 'Não tem a etiqueta'],
  deal_stage: ['Está na etapa', 'Não está na etapa'],
  window_open: ['Escreveu nas últimas 24 horas', 'Não escreveu nas últimas 24 horas'],
  ig_follows: ['Segue o seu perfil', 'Não segue o seu perfil'],
  ig_followed: ['Você segue a pessoa', 'Você não segue a pessoa'],
  ig_verified: ['Tem conta verificada', 'Não tem conta verificada'],
};
const COMPARE = {
  equals: 'é', not_equals: 'não é', contains: 'contém', greater: 'é maior que', less: 'é menor que', present: 'está preenchido', absent: 'está vazio',
};

export function conditionText({ subject, key, operator, value = '' }: StepCondition, nameOf: NameOf): string {
  const yes = YES[subject];
  if (yes) {
    const text = yes[operator === 'absent' ? 1 : 0];
    return subject === 'tag' || subject === 'deal_stage' ? `${text} ${key ? nameOf(key) ?? GONE : '…'}` : text;
  }
  if (subject === 'last_message') return `Escreveu há ${operator === 'less' ? 'menos' : 'mais'} de ${value || '…'} ${PAST[key as keyof typeof PAST] ?? ''}`;
  if (subject === 'ig_followers') return `Tem ${operator === 'less' ? 'menos' : 'mais'} de ${value || '…'} seguidores`;
  const name = subject === 'system_field' ? SYSTEM_FIELDS[key as SystemField] : subject === 'var' ? key || '…' : nameOf(key) ?? GONE;
  return `${name} ${COMPARE[operator]}${operator === 'present' || operator === 'absent' ? '' : ` ${value || '…'}`}`;
}

export function actionText(action: FlowAction, nameOf: NameOf): string {
  const { label } = ACTIONS[action.kind] ?? { label: GONE };
  const about = (id: string) => (id ? nameOf(id) ?? GONE : '');
  const field = (ref: { type: string; key: string } | null) =>
    !ref ? '' : ref.type === 'system' ? SYSTEM_FIELDS[ref.key as SystemField] : about(ref.key);
  const detail = (() => {
    switch (action.kind) {
      case 'add_tag': case 'remove_tag': return about(action.tag_id);
      case 'set_field': return [field(action.field), showFields(action.value)].filter(Boolean).join(' = ');
      case 'clear_field': return field(action.field);
      case 'webhook': return action.url.replace(/^https?:\/\//, '');
      case 'pause_bot': return PAUSES.find(([minutes]) => minutes === action.minutes)?.[1].toLowerCase() ?? '';
      case 'assign_conversation': return about(action.user_id);
      case 'notify': return action.user_ids.map(about).join(', ');
      case 'create_deal': case 'move_deal': return about(action.stage_id);
      case 'assign_seller': return about(action.profile_id);
      case 'meta_event': return META_EVENTS[action.event];
      default: return '';
    }
  })();
  return detail ? `${label}: ${detail}` : label;
}
