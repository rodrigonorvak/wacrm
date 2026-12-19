'use client';

import { useEffect, useRef, useState } from 'react';
import { ImageOff, Images, Play, Volume2, VolumeX } from 'lucide-react';

import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import type { AdCreative } from '@/lib/ads-overview';
import { cn } from '@/lib/utils';
import styles from './overview.module.css';

/** Must keep the same identity between renders. */
export type LoadCreatives = (accountId: string, adIds: string[], video: boolean) => Promise<AdCreative[]>;
/** Undefined while it loads, null when Meta did not release it. */
export type Creatives = Record<string, AdCreative | null | undefined>;

const PER_REQUEST = 40;

/** Pictures of the wanted ads, each one asked once. */
export function useCreatives(load: LoadCreatives, wanted: { accountId: string; adId: string }[], video = false): Creatives {
  const [found, setFound] = useState<Creatives>({});
  const asked = useRef(new Set<string>());
  const key = wanted.map((item) => `${item.accountId}:${item.adId}`).join();
  useEffect(() => {
    const byAccount = new Map<string, string[]>();
    for (const pair of key.split(',').filter(Boolean)) {
      if (asked.current.has(pair)) continue;
      asked.current.add(pair);
      const [accountId, adId] = pair.split(':');
      byAccount.set(accountId, [...(byAccount.get(accountId) ?? []), adId]);
    }
    for (const [accountId, ids] of byAccount) {
      for (let at = 0; at < ids.length; at += PER_REQUEST) {
        const part = ids.slice(at, at + PER_REQUEST);
        void load(accountId, part, video)
          .catch(() => [])
          .then((creatives) => {
            const answer: Creatives = Object.fromEntries(part.map((id) => [id, null]));
            for (const creative of creatives) answer[creative.adId] = creative;
            setFound((current) => ({ ...current, ...answer }));
          });
      }
    }
  }, [key, load, video]);
  return found;
}

export function Thumb({ creative, className }: { creative: AdCreative | null | undefined; className?: string }) {
  const [broken, setBroken] = useState<string | null>(null);
  const image = creative?.image;
  return (
    <span className={cn(styles.thumb, className)} aria-hidden>
      {creative === undefined ? (
        <span className="crm-skeleton absolute inset-0" />
      ) : image && broken !== image ? (
        // eslint-disable-next-line @next/next/no-img-element -- short-lived Meta address
        <img src={image} alt="" loading="lazy" className="size-full object-cover" onError={() => setBroken(image)} />
      ) : (
        <ImageOff className="absolute inset-0 m-auto size-4 text-muted-foreground" />
      )}
      {creative?.kind === 'video' && (
        <Play className="absolute inset-0 m-auto size-5 fill-white stroke-none drop-shadow-[0_1px_3px_rgb(0_0_0/60%)]" />
      )}
    </span>
  );
}

/** Only one video talks at a time. */
let playing: HTMLVideoElement | null = null;

const clock = (seconds: number) => {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};

/** The real creative: a picture opens larger, a video plays right where it is. */
export function Creative({
  creative,
  name,
  onRenew,
}: {
  creative: AdCreative | null | undefined;
  name: string;
  /** Meta's addresses expire: asks for a new one. */
  onRenew: () => Promise<AdCreative | null>;
}) {
  const [renewed, setRenewed] = useState<AdCreative | null>(null);
  const [broken, setBroken] = useState(false);
  const [started, setStarted] = useState(false);
  const [on, setOn] = useState(false);
  const [muted, setMuted] = useState(false);
  const [open, setOpen] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const bar = useRef<HTMLElement>(null);
  const tried = useRef(false);
  const shown = renewed ?? creative;

  /** One new address per creative; after that it stays without the file. */
  const renew = async (failed: () => void) => {
    if (tried.current) return failed();
    tried.current = true;
    const fresh = await onRenew().catch(() => null);
    if (fresh) setRenewed(fresh);
    else failed();
  };

  const play = () => {
    const element = video.current;
    if (!element) return;
    if (!element.paused) return element.pause();
    if (playing !== element) playing?.pause();
    playing = element;
    setStarted(true);
    // A refused file ends in onError, which asks for another address.
    void element.play().catch(() => {});
  };

  if (creative === undefined) return <div className={cn(styles.art, 'crm-skeleton')} />;

  const image = !broken && shown?.image ? shown.image : null;
  const inPlace = shown?.kind === 'video' && !!shown.video;
  const larger = !inPlace && (!!image || !!shown?.preview);
  return (
    <div className={cn('absolute inset-0 rounded-[inherit]', on && styles.playing)}>
      <div className={styles.art}>
        {image ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- short-lived Meta address */}
            <img src={image} alt="" className={styles.blur} />
            {/* eslint-disable-next-line @next/next/no-img-element -- short-lived Meta address */}
            <img src={image} alt={inPlace ? '' : name} onError={() => void renew(() => setBroken(true))} />
          </>
        ) : (
          <div className={styles.blank}>
            <ImageOff className="size-5" />
            Sem imagem
          </div>
        )}
        {inPlace && (
          <video
            ref={video}
            src={shown.video!}
            playsInline
            preload="none"
            muted={muted}
            style={{ opacity: started ? 1 : 0 }}
            onPlay={() => setOn(true)}
            onPause={() => setOn(false)}
            onEnded={() => setStarted(false)}
            onError={() => {
              setStarted(false);
              setOn(false);
              void renew(() => setRenewed(shown && { ...shown, video: null }));
            }}
            onTimeUpdate={(event) => {
              const { currentTime, duration } = event.currentTarget;
              if (bar.current && duration) bar.current.style.transform = `scaleX(${currentTime / duration})`;
            }}
          />
        )}
      </div>
      {(inPlace || larger) && (
        <button
          type="button"
          className={styles.hit}
          aria-label={`${inPlace ? (on ? 'Pausar' : 'Tocar') : shown?.preview ? 'Ver vídeo' : 'Ampliar'}: ${name}`}
          onClick={inPlace ? play : () => setOpen(true)}
        >
          {(inPlace || shown?.preview) && (
            <i>
              <Play className="ml-[8%] fill-current stroke-none" />
            </i>
          )}
        </button>
      )}
      {inPlace && started && (
        <>
          <span className={styles.bar}>
            <b ref={bar} />
          </span>
          <button
            type="button"
            className={styles.sound}
            aria-label={muted ? 'Ligar o som' : 'Desligar o som'}
            onClick={() => setMuted(!muted)}
          >
            {muted ? <VolumeX className="size-5" /> : <Volume2 className="size-5" />}
          </button>
        </>
      )}
      {inPlace && !started && shown.seconds !== null && <span className={styles.tag}>{clock(shown.seconds)}</span>}
      {shown?.kind === 'carousel' && (
        <span className={cn(styles.tag, 'flex items-center gap-1')}>
          <Images className="size-3" /> {shown.cards}
        </span>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="gap-4">
          <DialogTitle className="pr-10 break-words">{name}</DialogTitle>
          {shown?.preview ? (
            <iframe
              src={shown.preview}
              title={name}
              allow="autoplay; encrypted-media"
              className="mx-auto h-[62dvh] w-full max-w-[340px] rounded-2xl border-0 bg-white"
            />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- short-lived Meta address
            image && <img src={image} alt={name} className="mx-auto max-h-[68dvh] max-w-full rounded-2xl" />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
