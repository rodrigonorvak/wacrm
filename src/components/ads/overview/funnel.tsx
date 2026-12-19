'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';

import type { Step } from '@/lib/ads-overview';
import { cash, count, percent } from './format';
import { tween } from './motion';
import styles from './overview.module.css';

/** Light, body and shade of each piece, from magenta to purple. */
export const PIECES = [
  ['#ff4fa5', '#e10073', '#8e0049'],
  ['#f43a9f', '#cb0877', '#7c064f'],
  ['#dc3cae', '#b01281', '#690b59'],
  ['#c240ba', '#931e95', '#570f61'],
  ['#a747cb', '#742aa1', '#431468'],
  ['#8d4fd6', '#5d2bb0', '#34156f'],
];

interface Piece {
  y: number;
  h: number;
  top: number;
  bottom: number;
  alpha: number;
  n: number;
}
interface Layout {
  pieces: Piece[];
  height: number;
}

/** Where each piece goes. One that is off shrinks where it was. */
function layoutOf(width: number, values: number[], shown: number[]): Layout {
  const small = width < 430;
  const size = shown.length;
  const gap = small ? 13 : 22;
  const h = small
    ? Math.min(88, Math.max(54, (342 - (size - 1) * gap) / size))
    : Math.min(128, ((width > 500 ? 508 : 448) - (size - 1) * gap) / size);
  const start = small ? 24 : 38;
  const widths = [1];
  for (let k = 1; k < size; k++) {
    const before = values[shown[k - 1]];
    const pass = before > 0 ? Math.min(1, values[shown[k]] / before) : 0;
    // Not to scale: the impressions would crush the rest.
    widths[k] = Math.max(0.27 + (size - 1 - k) * 0.035, widths[k - 1] * (0.66 + 0.24 * pass ** 0.6));
  }
  const pieces = values.map((n, index): Piece => {
    const k = shown.indexOf(index);
    if (k >= 0) {
      const bottom = k < size - 1 ? widths[k] * 0.42 + widths[k + 1] * 0.58 : widths[k] * 0.8;
      return { y: start + k * (h + gap), h, top: widths[k], bottom, alpha: 1, n };
    }
    const next = shown.filter((item) => item < index).length;
    const near = widths[Math.min(next, size - 1)];
    return { y: start + next * (h + gap) - gap / 2, h: 2, top: near * 0.8, bottom: near * 0.7, alpha: 0, n };
  });
  return { pieces, height: start + size * h + (size - 1) * gap + (small ? 16 : 20) };
}

/** The step that loses the most after the impressions. */
function worstOf(values: number[], shown: number[]): number | null {
  let worst: number | null = null;
  let rate = Infinity;
  for (let k = 1; k < shown.length; k++) {
    const before = values[shown[k - 1]];
    if (shown[k - 1] === 0 || before <= 0) continue;
    const pass = values[shown[k]] / before;
    if (pass < rate) [worst, rate] = [shown[k], pass];
  }
  return shown.length > 2 && rate < 1 ? worst : null;
}

export function Funnel({
  steps,
  values,
  shown,
  spend,
  currency,
}: {
  steps: Step[];
  values: number[];
  shown: number[];
  spend: number;
  currency: string;
}) {
  const key = useId().replace(/[^a-zA-Z0-9]/g, '');
  const svg = useRef<SVGSVGElement>(null);
  const layout = useRef<Layout | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  const chosen = hover ?? pinned;
  const at = chosen !== null && shown.includes(chosen) ? chosen : null;
  const worst = worstOf(values, shown);
  // Same numbers, same drawing: a new array alone does not restart it.
  const signature = JSON.stringify([values, shown, spend, currency, steps.map((step) => step.label)]);
  const data = useMemo(
    () => JSON.parse(signature) as [number[], number[], number, string, string[]],
    [signature],
  );

  useEffect(() => {
    const root = svg.current!;
    const [numbers, visible, money, coin, labels] = data;
    const groups = [...root.querySelectorAll<SVGGElement>('.sl')].sort(
      (a, b) => Number(a.dataset.i) - Number(b.dataset.i),
    );
    const lost = worstOf(numbers, visible);
    const set = (node: Element, attributes: Record<string, number | string>) => {
      for (const name in attributes) node.setAttribute(name, String(attributes[name]));
    };
    let width = root.clientWidth;

    const draw = () => {
      const now = layout.current;
      if (!width || !now) return;
      const small = width < 430;
      const left = small ? 92 : 128;
      const max = width - left - (small ? 56 : 104);
      const cx = left + max / 2;
      set(root, { viewBox: `0 0 ${width} ${now.height}` });
      root.style.height = `${now.height}px`;
      groups.forEach((group, index) => {
        const piece = now.pieces[index];
        const [hair, name, cost, rate, rateNote, body] = group.children;
        const [side, rim, hole, number] = body.children;
        const k = visible.indexOf(index);
        const a = (piece.top * max) / 2;
        const b = (piece.bottom * max) / 2;
        const depth = Math.min(1, piece.h / 30) * 0.13;
        const middle = piece.y + piece.h / 2;
        const end = piece.y + piece.h;
        const line = end + (small ? 10.5 : 15);
        group.style.opacity = String(piece.alpha);
        group.style.display = piece.alpha < 0.01 ? 'none' : '';
        group.style.pointerEvents = k < 0 ? 'none' : '';
        rate.parentElement!.dataset.worst = String(index === lost);
        set(hair, { x2: width, y1: line, y2: line, opacity: index === visible.at(-1) ? 0 : 1 });
        name.textContent = labels[index];
        set(name, { y: middle + 2 });
        const n = numbers[index];
        cost.textContent = n > 0 ? (index ? cash(money / n, coin) : `${cash((money / n) * 1000, coin)} /mil`) : '—';
        set(cost, { y: middle + 20 });
        if (k >= 0) {
          const before = k > 0 ? numbers[visible[k - 1]] : 0;
          rate.textContent = k > 0 ? (before > 0 ? percent((n / before) * 100) : '—') : '';
          rateNote.textContent = k > 0 && !small ? 'da anterior' : '';
        }
        set(rate, { x: width, y: middle + (small ? 8 : 2) });
        set(rateNote, { x: width, y: middle + 20 });
        const waist = ((a + b) / 2) * 0.97;
        set(side, {
          d: `M${cx - a} ${piece.y}L${cx + a} ${piece.y}Q${cx + waist} ${middle} ${cx + b} ${end}A${b} ${b * depth} 0 0 1 ${cx - b} ${end}Q${cx - waist} ${middle} ${cx - a} ${piece.y}Z`,
        });
        set(rim, { cx, cy: piece.y, rx: a, ry: a * depth * 0.96 });
        set(hole, { cx, cy: piece.y + 1.5, rx: a * 0.86, ry: a * depth * 0.83 });
        number.textContent = count(piece.n);
        set(number, { x: cx, y: middle + (a + b) * depth * 0.5 + 6 });
        (number as SVGTextElement).style.fontSize = `${small ? 17 : piece.h > 95 ? 29 : piece.h < 70 ? 20 : 24}px`;
      });
    };

    const first = layout.current === null;
    const target = layoutOf(width, numbers, visible);
    const from = layout.current ?? { height: target.height, pieces: target.pieces.map((p) => ({ ...p, n: 0 })) };
    let stop = tween(first ? 1100 : 650, (t) => {
      const mix = (a: number, b: number) => a + (b - a) * t;
      layout.current = {
        height: mix(from.height, target.height),
        pieces: target.pieces.map((piece, index) => {
          const old = from.pieces[index];
          return {
            y: mix(old.y, piece.y),
            h: mix(old.h, piece.h),
            top: mix(old.top, piece.top),
            bottom: mix(old.bottom, piece.bottom),
            alpha: mix(old.alpha, piece.alpha),
            n: mix(old.n, piece.n),
          };
        }),
      };
      draw();
    });
    const observer = new ResizeObserver(() => {
      if (!root.clientWidth || root.clientWidth === width) return;
      width = root.clientWidth;
      stop();
      stop = () => {};
      layout.current = layoutOf(width, numbers, visible);
      draw();
    });
    observer.observe(root);
    return () => {
      stop();
      observer.disconnect();
    };
  }, [data]);

  const before = at === null ? undefined : shown[shown.indexOf(at) - 1];
  const beforeWorst = worst === null ? 0 : shown[shown.indexOf(worst) - 1];
  const summary = shown.map((index) => `${steps[index].label}: ${count(values[index])}`).join(', ');

  return (
    <>
      <svg ref={svg} className={styles.funnel} data-hover={at !== null} role="img" aria-label={`Funil. ${summary}`}>
        <defs>
          {PIECES.map(([light, body, shade], index) => (
            <g key={index}>
              <linearGradient id={`${key}g${index}`}>
                <stop offset="0" stopColor={shade} />
                <stop offset=".26" stopColor={light} />
                <stop offset=".5" stopColor={body} />
                <stop offset="1" stopColor={shade} />
              </linearGradient>
              <linearGradient id={`${key}t${index}`} x2="1" y2=".4">
                <stop offset="0" stopColor={light} />
                <stop offset=".55" stopColor="#ffb9dc" />
                <stop offset="1" stopColor={light} />
              </linearGradient>
            </g>
          ))}
        </defs>
        {/* From the last to the first, so each piece fits inside the one above. */}
        {[5, 4, 3, 2, 1, 0].map((index) => (
          <g
            key={index}
            className={at === index ? 'sl at' : 'sl'}
            data-i={index}
            style={{ animationDelay: `${index * 0.1}s` }}
            onPointerEnter={(event) => event.pointerType === 'mouse' && setHover(index)}
            onPointerLeave={(event) => event.pointerType === 'mouse' && setHover(null)}
            onClick={() => setPinned(pinned === index ? null : index)}
          >
            <line className="hair" />
            <text className="nm" x="0" />
            <text className="ct" x="0" />
            <text className="rt" />
            <text className="rt2" />
            <g>
              <path fill={`url(#${key}g${index})`} />
              <ellipse fill={`url(#${key}t${index})`} />
              <ellipse fill={PIECES[index][2]} />
              <text className="in" />
            </g>
          </g>
        ))}
      </svg>
      <p className={styles.say} aria-live="polite">
        {at !== null ? (
          <>
            <b>{steps[at].label}:</b> {count(values[at])}
            {values[at] > 0 &&
              `, a ${cash((spend / values[at]) * (at === 0 ? 1000 : 1), currency)} por ${steps[at].unit}`}
            .
            {before !== undefined &&
              values[before] > 0 &&
              ` ${percent((values[at] / values[before]) * 100)} de ${steps[before].label}.`}
          </>
        ) : worst !== null ? (
          <>
            A maior perda é entre <b>{steps[beforeWorst].label}</b> e <b>{steps[worst].label}</b>: só{' '}
            {percent((values[worst] / values[beforeWorst]) * 100)} avançam.
          </>
        ) : (
          'Toque em uma etapa para ver o custo dela.'
        )}
      </p>
    </>
  );
}
