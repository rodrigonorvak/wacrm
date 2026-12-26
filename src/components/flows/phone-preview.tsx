'use client';

/** The automation as the person sees it on the phone: the post, the comments and the Direct. */

import { useEffect, useRef, useState } from 'react';
import {
  Bookmark, Camera, ChevronLeft, CirclePlus, Ellipsis, FileText, Heart, ImageIcon, MessageCircle, MessageSquareMore, Phone, Send, Video, X,
} from 'lucide-react';

import { cn } from '@/lib/utils';
import type { ChatLine } from '@/lib/flows/conversation';
import { isContactTrigger } from '@/lib/flows/contact-trigger';
import { commentConfig, triggerWords, type TriggerState } from '@/lib/flows/triggers';
import type { KeywordTriggerConfig, StoryReplyTriggerConfig } from '@/lib/flows/types';
import type { InstagramPosts } from './instagram-posts';

export type PhoneTab = 'post' | 'comments' | 'story' | 'live' | 'dm';
const LABEL: Record<PhoneTab, string> = { post: 'Publicação', comments: 'Comentários', story: 'Story', live: 'Ao vivo', dm: 'Direct' };

const phoneTabs = (type: TriggerState['trigger_type']): PhoneTab[] =>
  type === 'instagram_comment' ? ['post', 'comments', 'dm'] : type === 'instagram_story_reply' ? ['story', 'dm'] : type === 'instagram_live_comment' ? ['live', 'dm'] : ['dm'];

export function PhonePreview({ trigger, lines, account, tab: wanted, onTab, at }: {
  trigger: TriggerState;
  lines: ChatLine[];
  account: InstagramPosts;
  tab: PhoneTab | null;
  onTab: (tab: PhoneTab) => void;
  /** The message being edited, by its text or file address: the Direct scrolls to it. */
  at?: string;
}) {
  const tabs = phoneTabs(trigger.trigger_type);
  const tab = wanted && tabs.includes(wanted) ? wanted : tabs[0];
  const [time] = useState(() => new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));
  const chat = useRef<HTMLDivElement>(null);
  const atLine = at?.trim() ? lines.findIndex((line) => (line.from === 'file' ? line.url : line.from === 'us' ? line.text.trim() : '') === at.trim()) : -1;
  useEffect(() => {
    const box = chat.current;
    const line = box?.querySelector<HTMLElement>(`[data-line="${atLine}"]`);
    if (!box || !line) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    box.scrollTo({ top: line.offsetTop - box.offsetTop - 40, behavior: calm ? 'auto' : 'smooth' });
  }, [atLine, tab]);
  const name = account.profile.username ?? 'seu_perfil';
  const comment = commentConfig(trigger.trigger_config);
  const words = triggerWords(trigger.trigger_config);
  const chosenId = comment.media.at(-1)?.id;
  const post = comment.posts === 'any' ? account.posts[0] : account.posts.find(({ id }) => id === chosenId);

  const avatar = (size: string) => account.profile.picture
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={account.profile.picture} alt="" className={cn('shrink-0 rounded-full object-cover', size)} />
    : <span className={cn('bg-primary flex shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-white', size)}>{name[0].toUpperCase()}</span>;
  const person = <span className="size-6 shrink-0 rounded-full bg-[#6b6b72]" aria-hidden />;

  const { stories: which, media: chosenStories, mode, match_type: match } = trigger.trigger_config as StoryReplyTriggerConfig & Partial<KeywordTriggerConfig>;
  const pickedStory = which === 'chosen' ? account.stories.items.find(({ id }) => id === chosenStories?.at(-1)?.id) : undefined;
  const type = trigger.trigger_type;
  const said = mode === 'intent' || match === 'excludes' ? undefined : words[0];
  // Who comments or opens a link does not write first.
  const firstWords = isContactTrigger(type) || type === 'instagram_comment' || type === 'instagram_live_comment' || type === 'instagram_ref_link'
    ? null : said || 'Mensagem da pessoa';
  const cameFrom = type === 'instagram_story_reply' ? 'Respondeu ao seu story'
    : type === 'instagram_ref_link' ? 'Abriu a conversa pelo seu link' : type === 'instagram_ad' ? 'Chegou por um anúncio' : null;
  const postImage = post?.thumbnail
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={post.thumbnail} alt="" className="w-full" />
    : (
      <div className="flex aspect-[4/5] items-center justify-center bg-[#1f1f23] px-8 text-center text-[13px] font-semibold text-white/85">
        {comment.posts === 'next' && !chosenId ? 'Vale para a próxima publicação ou Reel' : comment.posts === 'any' ? 'Vale para qualquer publicação ou Reel' : chosenId ? <ImageIcon className="size-7 text-white/50" /> : 'Você ainda não escolheu a publicação'}
      </div>
    );

  return (
    <div className="flex flex-col items-center gap-3.5">
      <div className="flex h-[632px] w-[304px] shrink-0 flex-col overflow-hidden rounded-[44px] border-[12px] border-[#18202c] bg-[#141416] text-white shadow-[0_18px_40px_rgb(15_23_42_/_16%)]">
        <div className="grid h-10 shrink-0 grid-cols-[1fr_auto_1fr] items-center px-7 pt-2 text-xs font-semibold tabular-nums" aria-hidden>
          <span>{time}</span>
          <span className="h-2 w-12 rounded-full bg-white/15" />
          <span className="flex items-center justify-end gap-1.5">
            <svg viewBox="0 0 16 11" className="h-2.5" fill="currentColor"><rect y="7" width="3" height="4" rx=".8" /><rect x="4.3" y="5" width="3" height="6" rx=".8" /><rect x="8.6" y="2.5" width="3" height="8.5" rx=".8" /><rect x="12.9" width="3" height="11" rx=".8" /></svg>
            <span className="h-2.5 w-[19px] rounded-[3.5px] bg-current" />
          </span>
        </div>

        {(tab === 'post' || tab === 'comments') && (
          <div className="relative flex min-h-0 flex-1 flex-col text-[11px] leading-snug">
            <header className="relative shrink-0 py-2 text-center leading-tight">
              <ChevronLeft className="absolute top-3 left-2 size-5" aria-hidden />
              <span className="block text-[11px] font-semibold text-white/55 uppercase">{name}</span>
              <span className="block text-sm font-semibold">Publicação</span>
            </header>
            <div className={cn('min-h-0 flex-1', tab === 'post' ? 'overflow-y-auto [scrollbar-width:none]' : 'overflow-hidden')}>
              <div className="flex items-center gap-2 px-2 py-2 font-semibold">{avatar('size-7')}<span className="flex-1">{name}</span><Ellipsis className="mr-1 size-4" aria-hidden /></div>
              {postImage}
              <div className="flex items-center gap-3 px-3 pt-2.5 pb-1.5" aria-hidden><Heart className="size-[19px]" /><MessageCircle className="size-[19px]" /><Send className="size-[19px]" /><Bookmark className="ml-auto size-[19px]" /></div>
              {post?.caption && <p className="line-clamp-6 px-3 pb-5 whitespace-pre-line text-white/90"><b className="font-semibold">{name}</b> {post.caption}</p>}
            </div>
            {tab === 'comments' && (
              <div className="flow-dim absolute inset-0 flex flex-col justify-end bg-black/55">
                <div className="flow-sheet flex h-[74%] flex-col rounded-t-2xl bg-[#262629]">
                  <span className="mx-auto mt-3 h-[3px] w-6 rounded-full bg-white/45" aria-hidden />
                  <p className="border-b border-white/15 py-3 text-center text-[13px] font-semibold">Comentários</p>
                  <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto [scrollbar-width:none] px-3.5 py-3.5">
                    <Comment avatar={person} name="Pessoa" text={comment.words === 'any' ? 'Qualquer comentário' : words[0] || 'Escolha a palavra'} />
                    {comment.public_replies.filter((reply) => reply.trim()).map((reply, i) => (
                      <div key={i} className="ml-8">
                        {i > 0 && <p className="mb-2 text-[10px] text-white/55">ou</p>}
                        <Comment avatar={avatar('size-6')} name={name} text={reply} />
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center gap-2 px-3 pt-2 pb-5">
                    {avatar('size-7')}
                    <span className="flex h-9 flex-1 items-center rounded-full border border-white/20 px-3 text-white/45">Adicione um comentário…</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'story' && (
          <div className="flow-fade relative isolate flex min-h-0 flex-1 flex-col text-[11px]">
            {pickedStory?.thumbnail && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={pickedStory.thumbnail} alt="" className="absolute inset-0 -z-10 size-full object-cover opacity-80" />
            )}
            <div className="flex gap-1 px-1.5" aria-hidden><span className="h-0.5 flex-[2] rounded bg-current" /><span className="h-0.5 flex-1 rounded bg-white/40" /></div>
            <div className="flex items-center gap-2 px-2 py-2.5 font-semibold">{avatar('size-6')}<span className="flex-1">{name}</span><X className="size-4" aria-hidden /></div>
            <p className="m-auto max-w-[70%] text-center text-sm font-semibold text-balance">{which !== 'chosen' ? 'A automação vale para qualquer story' : pickedStory ? '' : chosenStories?.length ? 'O story escolhido já saiu do ar' : 'Você ainda não escolheu o story'}</p>
            <div className="flex items-center gap-2.5 px-3 pb-5">
              <span className="flex h-10 min-w-0 flex-1 items-center rounded-full border border-white/45 px-3.5 text-[13px]">
                <span className={cn('truncate', !words[0] && 'text-white/50')}>{words[0] || 'Enviar mensagem…'}</span>
              </span>
              <Heart className="size-5" aria-hidden /><Send className="size-5" aria-hidden />
            </div>
          </div>
        )}

        {tab === 'live' && (
          <div className="flow-fade flex min-h-0 flex-1 flex-col text-[11px]">
            <div className="flex items-center gap-2 px-3 py-2.5 font-semibold">
              {avatar('size-7')}<span className="flex-1 truncate">{name}</span>
              <span className="bg-primary rounded px-1.5 py-0.5 text-[10px]">AO VIVO</span><X className="size-4" aria-hidden />
            </div>
            <div className="mt-auto flex flex-col gap-3 px-3.5 pb-4">
              <div className="flex items-start gap-2.5">
                {person}
                <p className="min-w-0 break-words"><b className="block font-semibold">Pessoa</b>{comment.words === 'any' ? 'Qualquer comentário' : words[0] || 'Escolha a palavra'}</p>
              </div>
            </div>
            <div className="flex items-center gap-2.5 px-3 pb-5">
              <span className="flex h-10 flex-1 items-center rounded-full border border-white/45 px-3.5 text-[13px] text-white/50">Comentar…</span>
              <Heart className="size-5" aria-hidden /><Send className="size-5" aria-hidden />
            </div>
          </div>
        )}

        {tab === 'dm' && (
          <div className="flow-fade flex min-h-0 flex-1 flex-col">
            <header className="flex shrink-0 items-center gap-2 border-b border-white/10 px-2.5 pt-1.5 pb-3">
              <ChevronLeft className="size-5" aria-hidden />{avatar('size-7')}
              <span className="flex-1 truncate text-xs font-semibold">{name}</span>
              <Phone className="size-[17px]" aria-hidden /><Video className="ml-1.5 size-[19px]" aria-hidden />
            </header>
            <div ref={chat} className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto [scrollbar-width:none] px-3 py-3 text-xs leading-[1.35]">
              {cameFrom && <p className={cn('text-[10px] text-white/50', firstWords ? 'self-end' : 'self-center py-1')}>{cameFrom}</p>}
              {firstWords && <Said text={firstWords} />}
              {lines.map((line, i) => line.from === 'them' ? <Said key={i} text={line.text} /> : line.from === 'note' ? (
                <p key={i} className="mx-auto py-1 text-[10px] text-white/55">{line.text}</p>
              ) : (
                <div key={i} data-line={i} className="flex max-w-[88%] items-end gap-1.5">
                  {avatar('size-5')}
                  {line.from === 'cards' ? (
                    <div className="flex min-w-0 snap-x gap-2 overflow-x-auto [scrollbar-width:none]">
                      {line.cards.map((card, j) => (
                        <div key={j} className={cn('shrink-0 snap-start overflow-hidden rounded-2xl bg-[#2a2a2e]', line.cards.length > 1 ? 'w-[168px]' : 'w-[200px]')}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          {card.image && <img src={card.image} alt="" className="aspect-video w-full object-cover" />}
                          <div className="p-2.5">
                            <p className={cn('font-semibold break-words', !card.title.trim() && 'text-white/50')}>{card.title.trim() || 'Título do cartão'}</p>
                            {card.subtitle.trim() && <p className="mt-0.5 break-words text-white/70">{card.subtitle}</p>}
                            {card.buttons.map((button, k) => (
                              <span key={k} className="mt-1.5 block rounded-lg bg-white/10 px-3 py-1.5 text-center font-semibold break-words">{button || 'Botão'}</span>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : line.from === 'file' ? (
                    line.kind === 'image'
                      // eslint-disable-next-line @next/next/no-img-element
                      ? <img src={line.url} alt="" className="max-w-[180px] rounded-2xl" />
                      : line.kind === 'video' ? <video src={line.url} controls preload="metadata" className="max-h-56 max-w-[180px] rounded-2xl" />
                      : line.kind === 'audio' ? <audio src={line.url} controls preload="metadata" className="h-9 w-[200px]" />
                      : <span className="flex min-w-0 items-center gap-2 rounded-2xl bg-[#2a2a2e] px-3 py-2.5"><FileText className="size-4 shrink-0" aria-hidden /><span className="truncate">{line.name}</span></span>
                  ) : (
                    <div className="min-w-0">
                    <div className="rounded-2xl rounded-bl-md bg-[#2a2a2e] p-2.5">
                      <p className={cn('break-words whitespace-pre-line', !line.text.trim() && 'text-white/50')}>{line.text.trim() || 'Escreva a mensagem'}</p>
                      {line.buttons?.map((button, j) => (
                        <span key={j} className="mt-1.5 block rounded-lg bg-white/10 px-3 py-1.5 text-center font-semibold break-words">{button || 'Botão'}</span>
                      ))}
                    </div>
                    {!!line.replies?.length && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {line.replies.map((reply, j) => <span key={j} className="rounded-full border border-white/30 px-2.5 py-1 font-semibold">{reply || 'Resposta'}</span>)}
                      </div>
                    )}
                    </div>
                  )}
                </div>
              ))}
              {lines.length === 0 && <p className="m-auto max-w-[80%] text-center text-white/50">A primeira mensagem aparece aqui</p>}
            </div>
            <div className="flex shrink-0 items-center gap-2.5 px-3.5 pt-1 pb-5 text-[13px] text-white/50" aria-hidden>
              <span className="bg-primary flex size-7 items-center justify-center rounded-full text-white"><Camera className="size-4" /></span>
              <span className="flex-1">Mensagem…</span>
              <ImageIcon className="size-[18px] text-white" /><MessageSquareMore className="size-[18px] text-white" /><CirclePlus className="size-[18px] text-white" />
            </div>
          </div>
        )}
      </div>
      <div role="tablist" aria-label="Visualização" className="flex shrink-0 rounded-full bg-[var(--flow-tabs)] p-1">
        {tabs.map((id) => (
          <button
            key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => onTab(id)}
            className={cn('h-7 rounded-full px-3 text-[13px] transition-colors', tab === id ? 'text-foreground bg-[var(--flow-card)]' : 'text-muted-foreground hover:text-foreground')}
          >
            {LABEL[id]}
          </button>
        ))}
      </div>
    </div>
  );
}

function Comment({ avatar, name, text }: { avatar: React.ReactNode; name: string; text: string }) {
  return (
    <div className="flex gap-2.5">
      {avatar}
      <div className="min-w-0 flex-1">
        <p><b className="font-semibold">{name}</b> <span className="text-white/50">agora</span></p>
        <p className="break-words">{text}</p>
        <p className="mt-1 text-[10px] text-white/50">Responder</p>
      </div>
      <Heart className="mt-2 size-3 shrink-0 text-white/60" aria-hidden />
    </div>
  );
}

const Said = ({ text }: { text: string }) => (
  <p className="bg-primary max-w-[78%] self-end rounded-2xl rounded-br-md px-3 py-2 break-words text-white">{text}</p>
);
