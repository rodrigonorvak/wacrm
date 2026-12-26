'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronRight, FileText, Loader2, Paperclip, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';

import { useCan } from '@/hooks/use-can';
import { conversationOf } from '@/lib/flows/conversation';
import {
  MAX_OPTIONS, MAX_QUESTIONS, buildQuickFlow, newQuestion, newQuickForm, quickProblems, type QuickForm, type QuickPreset,
} from '@/lib/flows/quick';
import { commentConfig, type TriggerId } from '@/lib/flows/triggers';
import { validateFlowForActivation } from '@/lib/flows/validate';
import { INSTAGRAM_FILES } from '@/lib/instagram/constants';
import { MEDIA_MAX_BYTES, uploadAccountMedia } from '@/lib/storage/upload-media';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Block, FIELD, SetupStep, Toggle, postsReady } from './comment-setup';
import { useInstagramPosts } from './instagram-posts';
import { PhonePreview, type PhoneTab } from './phone-preview';
import { TriggerSetup } from './triggers';

const MAX_TEXT = 900;
const MAX_BUTTON = 20;
const FILE_KINDS = ['document', 'image', 'video'] as const;

const NAMES: Partial<Record<TriggerId, string>> = {
  instagram_comment: 'Comentário na publicação',
  instagram_story_reply: 'Resposta ao story',
  keyword: 'Palavra no Direct',
};

/** A message of the form, or the number of a question. */
type Spot = 'welcome' | 'follow' | 'retry' | 'text' | number;

export function QuickBuilder({ start, preset }: { start: TriggerId; preset: QuickPreset }) {
  const router = useRouter();
  const canCreate = useCan('send-messages');
  const [form, setForm] = useState(() => newQuickForm(start, preset));
  const [name, setName] = useState(NAMES[start] ?? 'Sem título');
  const [tab, setTab] = useState<PhoneTab | null>(null);
  // The message being edited: the phone scrolls to it.
  const [at, setAt] = useState<Spot | null>(null);
  const [shown, setShown] = useState(1);
  const [showProblems, setShowProblems] = useState(false);
  const [busy, setBusy] = useState<'activate' | 'edit' | null>(null);
  // Kept when activation is refused, so trying again does not create another flow.
  const flowId = useRef<string | null>(null);
  const done = useRef(false);
  const touched = useRef(false);
  const column = useRef<HTMLDivElement>(null);
  const account = useInstagramPosts();

  const flow = useMemo(() => buildQuickFlow(form), [form]);
  const lines = useMemo(() => conversationOf(flow.nodes, flow.entry_node_id), [flow]);
  const problems = quickProblems(form);
  const triggerProblem = validateFlowForActivation(
    { name, channel: 'instagram', trigger_type: form.trigger_type, trigger_config: form.trigger_config, entry_node_id: flow.entry_node_id },
    flow.nodes,
  ).find((issue) => issue.scope === 'trigger' && issue.severity === 'error')?.message;

  const set = (patch: Partial<QuickForm>, show: PhoneTab) => {
    touched.current = true;
    setForm((current) => ({ ...current, ...patch }));
    setTab(show);
  };
  const look = (spot: Spot) => () => {
    setTab('dm');
    setAt(spot);
  };
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (touched.current && !done.current) event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  async function call(url: string, method: string, body: unknown) {
    const response = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(json.error ?? 'Não foi possível salvar. Tente de novo.');
    return json;
  }

  async function save(activate: boolean) {
    if (activate && (triggerProblem || Object.keys(problems).length > 0)) {
      setShowProblems(true);
      setShown(sections);
      requestAnimationFrame(() => document.querySelector('[data-problem]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
      return;
    }
    setBusy(activate ? 'activate' : 'edit');
    try {
      const trigger = { trigger_type: form.trigger_type, trigger_config: form.trigger_config };
      const title = name.trim() || 'Sem título';
      flowId.current ??= (await call('/api/flows', 'POST', { name: title, channel: 'instagram', ...trigger })).flow.id as string;
      await call(`/api/flows/${flowId.current}`, 'PUT', { name: title, ...trigger, ...flow });
      if (activate) await call(`/api/flows/${flowId.current}/activate`, 'POST', { status: 'active' });
      done.current = true;
      if (activate) toast.success('Automação ativada.');
      router.push(`/flows/${flowId.current}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível salvar. Tente de novo.');
      setBusy(null);
    }
  }

  const problem = (text?: string) => showProblems && text
    ? <p data-problem role="alert" className="mt-1 text-[13px] text-[var(--flow-no)]">{text}</p>
    : null;
  const { welcome, follow, questions } = form;
  const triggerSections = start === 'instagram_comment' ? 2 : 1;
  const sections = triggerSections + 2;
  const ready = shown < triggerSections
    ? postsReady(commentConfig(form.trigger_config))
    : shown === triggerSections ? !triggerProblem : !problems.receive;
  const next = () => {
    setShown(shown + 1);
    if (shown < triggerSections) setTab('comments');
    else look(shown === triggerSections ? 'welcome' : 'text')();
    requestAnimationFrame(() => {
      const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      column.current?.querySelector(':scope > section:last-of-type')?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
    });
  };
  const said = at === 'welcome' ? welcome.text : at === 'follow' ? follow.text : at === 'retry' ? follow.retry
    : at === 'text' ? form.text || form.file?.url : at === null ? undefined : questions[at]?.text;
  const setQuestion = (index: number, patch: Partial<QuickForm['questions'][number]>) =>
    set({ questions: questions.map((question, i) => (i === index ? { ...question, ...patch } : question)) }, 'dm');

  return (
    <div className="flex h-full flex-col max-lg:min-h-[calc(100dvh-6.5rem)]">
      <header className="border-border bg-card z-20 flex h-14 shrink-0 items-center gap-1 border-b px-3 max-lg:sticky max-lg:top-0 lg:px-5">
        <Link href="/flows?canal=instagram" className="text-muted-foreground hover:text-foreground shrink-0 text-sm max-lg:hidden">Fluxos</Link>
        <ChevronRight className="text-primary size-4 shrink-0 max-lg:hidden" aria-hidden />
        <input
          value={name} onChange={(e) => setName(e.target.value)} aria-label="Nome da automação" placeholder="Nome da automação" spellCheck={false}
          className="hover:bg-muted focus:bg-muted field-sizing-content max-w-80 min-w-16 shrink truncate rounded-lg bg-transparent px-1.5 py-1 text-sm font-semibold outline-none max-sm:max-w-32"
        />
        <div className="ml-auto flex shrink-0 gap-2">
          <Button variant="outline" size="sm" disabled={!canCreate || busy !== null} onClick={() => void save(false)}>
            {busy === 'edit' && <Loader2 className="size-4 animate-spin" />}
            Abrir no quadro
          </Button>
          <Button size="sm" disabled={!canCreate || busy !== null} onClick={() => void save(true)} className="min-w-20">
            {busy === 'activate' && <Loader2 className="size-4 animate-spin" />}
            Ativar
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 max-lg:flex-col">
        <div ref={column} className="relative w-[400px] shrink-0 bg-[var(--flow-card)] px-6 pt-6 pb-16 max-lg:w-full max-lg:px-4 lg:overflow-y-auto">
          <TriggerSetup
            id={start} value={form} account={account} look={setTab} sections={shown}
            onChange={(patch) => set(
              { trigger_config: { ...form.trigger_config, ...patch } },
              start === 'instagram_comment'
                ? 'posts' in patch || 'media' in patch ? 'post' : 'also_dm' in patch ? 'dm' : 'comments'
                : start === 'instagram_story_reply' ? 'story' : 'dm',
            )}
          />
          <div className="-mt-7 mb-9 empty:hidden">{problem(triggerProblem)}</div>

          {shown > triggerSections && <SetupStep title="A pessoa vai receber">
            <Toggle onLook={look('welcome')} label="uma mensagem de boas-vindas com botão" on={welcome.on} onChange={(on) => set({ welcome: { ...welcome, on } }, 'dm')}>
              <LongText label="Mensagem de boas-vindas" value={welcome.text} onChange={(text) => set({ welcome: { ...welcome, text } }, 'dm')} />
              <ButtonText value={welcome.button} onChange={(button) => set({ welcome: { ...welcome, button } }, 'dm')} />
            </Toggle>
            <Toggle onLook={look('follow')} label="um pedido para seguir a página antes de receber" on={follow.on} onChange={(on) => set({ follow: { ...follow, on } }, 'dm')}>
              <LongText label="Pedido para seguir" value={follow.text} onChange={(text) => set({ follow: { ...follow, text } }, 'dm')} />
              <ButtonText value={follow.button} onChange={(button) => set({ follow: { ...follow, button } }, 'dm')} />
              <p className="text-muted-foreground mt-2 text-[13px]">Se o Instagram informar que ainda não segue:</p>
              <div className="flex flex-col gap-2" onClick={look('retry')} onFocus={look('retry')}>
                <LongText label="Mensagem para quem ainda não segue" value={follow.retry} onChange={(retry) => set({ follow: { ...follow, retry } }, 'dm')} />
                <ButtonText value={follow.retryButton} onChange={(retryButton) => set({ follow: { ...follow, retryButton } }, 'dm')} />
              </div>
              <p className="text-muted-foreground text-xs">Só continua quem segue de verdade. A conferência é feita no Instagram a cada toque.</p>
            </Toggle>
            {questions.map((question, i) => (
              <Block key={i} onLook={look(i)}>
                <div className="mb-2 flex items-center justify-between text-sm">
                  uma pergunta
                  <button
                    type="button" aria-label={`Remover pergunta ${i + 1}`} onClick={() => set({ questions: questions.filter((_, j) => j !== i) }, 'dm')}
                    className="text-muted-foreground hover:text-foreground flex size-8 items-center justify-center"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
                <LongText label={`Pergunta ${i + 1}`} rows={2} placeholder="Escreva a pergunta" value={question.text} onChange={(text) => setQuestion(i, { text })} />
                <div className="mt-2 flex flex-col gap-2">
                  {question.options.map((option, j) => (
                    <div key={j} className="relative">
                      <input
                        value={option} maxLength={MAX_BUTTON} aria-label={`Resposta ${j + 1}`} placeholder="Resposta" className={cn(FIELD, 'h-10 pr-10 text-center')}
                        onChange={(e) => setQuestion(i, { options: question.options.map((item, k) => (k === j ? e.target.value : item)) })}
                      />
                      {question.options.length > 1 && (
                        <button
                          type="button" aria-label={`Remover resposta ${j + 1}`} onClick={() => setQuestion(i, { options: question.options.filter((_, k) => k !== j) })}
                          className="text-muted-foreground hover:text-foreground absolute top-1 right-1 flex size-8 items-center justify-center"
                        >
                          <X className="size-4" />
                        </button>
                      )}
                    </div>
                  ))}
                  {question.options.length < MAX_OPTIONS && <Add onClick={() => setQuestion(i, { options: [...question.options, ''] })}>Outra resposta</Add>}
                </div>
              </Block>
            ))}
            {questions.length < MAX_QUESTIONS && <Add onClick={() => set({ questions: [...questions, newQuestion()] }, 'dm')}>Fazer uma pergunta</Add>}
            {problem(problems.receive)}
          </SetupStep>}

          {shown > triggerSections + 1 && <SetupStep title="E então, vai receber">
            <Block onLook={look('text')}>
              <p className="mb-2.5 text-sm">uma mensagem com o que você prometeu</p>
              <LongText label="Mensagem final" placeholder="Escreva a mensagem. Pode ter link." value={form.text} onChange={(text) => set({ text }, 'dm')} />
              <div className="mt-2"><FileField file={form.file} onChange={(file) => set({ file }, 'dm')} /></div>
            </Block>
            {problem(problems.deliver)}
          </SetupStep>}
          {shown < sections && <Button onClick={next} disabled={!ready} className="w-full">Próximo</Button>}
        </div>

        <div className="relative min-w-0 flex-1 bg-[var(--flow-board)] lg:overflow-y-auto">
          <p className="text-muted-foreground px-6 pt-5 text-sm">Visualização</p>
          <div className="px-4 pt-2 pb-8">
            <PhonePreview at={said} trigger={form} lines={lines} account={account} tab={tab} onTab={setTab} />
          </div>
        </div>
      </div>
    </div>
  );
}

function LongText({ label, value, onChange, rows = 4, placeholder = 'Escreva a mensagem' }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  placeholder?: string;
}) {
  return (
    <div>
      <textarea
        value={value} rows={rows} maxLength={MAX_TEXT} aria-label={label} placeholder={placeholder} onChange={(e) => onChange(e.target.value)}
        className={cn(FIELD, 'field-sizing-content block max-h-72 resize-none py-2.5 leading-snug')}
        style={{ minHeight: `${rows * 1.4 + 1.3}em` }}
      />
      <p className="text-muted-foreground mt-1 text-right text-xs tabular-nums">{MAX_TEXT - value.length}</p>
    </div>
  );
}

const ButtonText = ({ value, onChange }: { value: string; onChange: (value: string) => void }) => (
  <input
    value={value} maxLength={MAX_BUTTON} aria-label="Texto do botão" placeholder="Texto do botão"
    onChange={(e) => onChange(e.target.value)} className={cn(FIELD, 'h-10 text-center font-medium')}
  />
);

const Add = ({ onClick, children }: { onClick: () => void; children: React.ReactNode }) => (
  <button type="button" onClick={onClick} className="text-primary flex min-h-9 items-center gap-1.5 self-start px-1 text-sm hover:underline">
    <Plus className="size-4" /> {children}
  </button>
);

function FileField({ file, onChange }: { file: QuickForm['file']; onChange: (file: QuickForm['file']) => void }) {
  const [uploading, setUploading] = useState(false);
  if (file) {
    return (
      <div className="border-input flex h-11 items-center gap-2.5 rounded-md border bg-[var(--flow-card)] pr-1 pl-3 text-sm">
        <FileText className="size-4 shrink-0" aria-hidden />
        <a href={file.url} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate hover:underline">{file.name}</a>
        <button type="button" aria-label="Remover arquivo" onClick={() => onChange(null)} className="text-muted-foreground hover:text-foreground flex size-9 items-center justify-center"><X className="size-4" /></button>
      </div>
    );
  }
  return (
    <label className={cn('border-input hover:border-primary flex h-11 cursor-pointer items-center justify-center gap-2 rounded-md border bg-[var(--flow-card)] text-sm transition-colors focus-within:border-primary', uploading && 'pointer-events-none opacity-60')}>
      {uploading ? <Loader2 className="size-4 animate-spin" /> : <Paperclip className="size-4" aria-hidden />}
      {uploading ? 'Enviando o arquivo…' : 'Adicionar um arquivo'}
      <input
        type="file" className="sr-only" disabled={uploading}
        accept={FILE_KINDS.flatMap((kind) => INSTAGRAM_FILES[kind].allowed.map((ext) => `.${ext}`)).join(',')}
        onChange={async (event) => {
          const picked = event.target.files?.[0];
          event.target.value = '';
          if (!picked) return;
          const extension = picked.name.split('.').pop()?.toLowerCase() ?? '';
          const kind = FILE_KINDS.find((id) => (INSTAGRAM_FILES[id].allowed as readonly string[]).includes(extension));
          if (!kind) return void toast.error('O Instagram não aceita esse tipo de arquivo.');
          if (picked.size > MEDIA_MAX_BYTES) return void toast.error('O arquivo passa do limite de 16 MB.');
          setUploading(true);
          try {
            const { publicUrl } = await uploadAccountMedia('flow-media', picked);
            onChange({ url: publicUrl, name: picked.name, kind });
          } catch (error) {
            toast.error(error instanceof Error ? error.message : 'Não foi possível enviar o arquivo.');
          } finally {
            setUploading(false);
          }
        }}
      />
    </label>
  );
}
