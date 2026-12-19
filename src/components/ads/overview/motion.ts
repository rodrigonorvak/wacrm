'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';

export const isStill = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

const ease = (t: number) => 1 - (1 - t) ** 4;

/** Runs `draw` from 0 to 1 along the CRM curve. Returns how to stop it. */
export function tween(ms: number, draw: (progress: number) => void): () => void {
  if (isStill()) {
    draw(1);
    return () => {};
  }
  let id = 0;
  const start = performance.now();
  const frame = (now: number) => {
    const t = Math.min(1, Math.max(0, (now - start) / ms));
    draw(ease(t));
    if (t < 1) id = requestAnimationFrame(frame);
  };
  draw(0);
  id = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(id);
}

/** A number that runs from the old value to the new one. */
export function useCount(value: number, format: (value: number) => string): RefObject<HTMLElement | null> {
  const element = useRef<HTMLElement>(null);
  const shown = useRef(0);
  const formatRef = useRef(format);
  useEffect(() => {
    formatRef.current = format;
  });
  useEffect(() => {
    const from = shown.current;
    return tween(from === 0 ? 1100 : 600, (t) => {
      shown.current = from + (value - from) * t;
      if (element.current) element.current.textContent = formatRef.current(shown.current);
    });
  }, [value]);
  return element;
}

/** True once the element enters the screen. */
export function useSeen<T extends Element>(): [RefObject<T | null>, boolean] {
  const element = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!element.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        setSeen(true);
      },
      { threshold: 0.15 },
    );
    observer.observe(element.current);
    return () => observer.disconnect();
  }, []);
  return [element, seen];
}
