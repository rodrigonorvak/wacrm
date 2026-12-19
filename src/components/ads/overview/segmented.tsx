'use client';

import { useLayoutEffect, useRef } from 'react';

import styles from './overview.module.css';

/** Pill whose mark slides to the chosen option. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { key: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLElement>(null);
  const keys = options.map((option) => option.key).join();
  useLayoutEffect(() => {
    const place = () => {
      const on = root.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (!on || !mark.current) return;
      mark.current.style.width = `${on.offsetWidth}px`;
      mark.current.style.transform = `translateX(${on.offsetLeft}px)`;
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(root.current!);
    return () => observer.disconnect();
  }, [value, keys]);
  return (
    <div ref={root} className={styles.seg} role="group" aria-label={label}>
      <i ref={mark} aria-hidden />
      {options.map((option) => (
        <button key={option.key} type="button" aria-pressed={option.key === value} onClick={() => onChange(option.key)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}
