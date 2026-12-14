"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, ChevronUp, CornerDownLeft, Loader2, Search, Send } from "lucide-react";
import {
  answerToText,
  formatCep,
  formatCnpj,
  formatCpf,
  formatMoney,
  formatPhoneBr,
  onlyDigits,
  validateAnswer,
  type AddressAnswer,
  type FormAnswer,
  type FormAnswers,
} from "@/lib/forms/answers";
import { firstThankYou, nextFieldIndex, pipeMentions } from "@/lib/forms/flow";
import { formTranslator } from "@/lib/forms/i18n";
import {
  FIELD_META,
  resolveTheme,
  type FormField,
  type FormSettings,
  type FormTheme,
} from "@/lib/forms/types";

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const TranslateContext = createContext<(text: string) => string>((text) => text);
const useT = () => useContext(TranslateContext);
const OTHER_ID = "__other__";

function readableText(hex: string): string {
  const value = hex.replace("#", "");
  if (value.length < 6) return "#ffffff";
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16) / 255);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.6 ? "#111827" : "#ffffff";
}

function withAlpha(hex: string, alpha: number): string {
  const value = hex.replace("#", "");
  if (value.length < 6) return hex;
  const a = Math.round(alpha * 255)
    .toString(16)
    .padStart(2, "0");
  return `#${value.slice(0, 6)}${a}`;
}

export function fontHref(font: string): string | null {
  if (!font || font === "Inter") return null;
  return `https://fonts.googleapis.com/css2?family=${encodeURIComponent(font).replace(/%20/g, "+")}:wght@400;500;600;700&display=swap`;
}

function mediaEmbed(url: string): { kind: "image" | "video"; src: string } | null {
  if (!url) return null;
  const yt = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/)([\w-]{6,})/);
  if (yt) return { kind: "video", src: `https://www.youtube.com/embed/${yt[1]}` };
  const vimeo = url.match(/vimeo\.com\/(\d+)/);
  if (vimeo) return { kind: "video", src: `https://player.vimeo.com/video/${vimeo[1]}` };
  return { kind: "image", src: url };
}

export type FormRunnerProps = {
  fields: FormField[];
  theme: Partial<FormTheme>;
  settings: FormSettings;
  /** Editor preview: starts at this field and never sends anything. */
  preview?: boolean;
  startAt?: number;
  /** Fills the parent instead of the whole screen. */
  embedded?: boolean;
  onSubmit?: (answers: FormAnswers) => Promise<{ ok: boolean; error?: string; fieldId?: string }>;
};

export function FormRunner({ fields, theme: rawTheme, settings, preview, startAt = 0, embedded, onSubmit }: FormRunnerProps) {
  const theme = resolveTheme(rawTheme);
  const t = useMemo(() => formTranslator(theme.language), [theme.language]);
  const [index, setIndex] = useState(() => Math.min(Math.max(startAt, 0), Math.max(fields.length - 1, 0)));
  const [history, setHistory] = useState<number[]>([]);
  const [direction, setDirection] = useState<"up" | "down">("up");
  const [answers, setAnswers] = useState<FormAnswers>({});
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [finished, setFinished] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // Editor preview follows the selected question.
  useEffect(() => {
    if (!preview) return;
    setIndex(Math.min(Math.max(startAt, 0), Math.max(fields.length - 1, 0)));
    setHistory([]);
    setError(null);
    setFinished(false);
  }, [preview, startAt, fields.length]);

  const field = fields[index];
  const questionNumbers = useMemo(() => {
    const map = new Map<string, number>();
    let n = 0;
    for (const f of fields) if (FIELD_META[f.type]?.answers) map.set(f.id, ++n);
    return map;
  }, [fields]);
  const totalSteps = Math.max(fields.filter((f) => f.type !== "thankyou").length, 1);
  const isEnd = finished || field?.type === "thankyou";
  const progress = isEnd ? 1 : Math.min((history.length + (field ? 0 : 1)) / totalSteps, 1);

  const setAnswer = useCallback((id: string, value: FormAnswer | undefined) => {
    setError(null);
    setAnswers((current) => {
      const next = { ...current };
      if (value === undefined) delete next[id];
      else next[id] = value;
      return next;
    });
  }, []);

  const textOf = useCallback((f: FormField, a: FormAnswer) => answerToText(f, a), []);
  const pipe = (text: string) => pipeMentions(text, fields, answers, textOf);

  const nextIndexFor = (current: number, currentAnswers: FormAnswers) => nextFieldIndex(fields, current, currentAnswers);

  const submit = async (path: number[]) => {
    // Only answers on the path the person actually took.
    const visited = new Set(path.map((i) => fields[i]?.id));
    const payload: FormAnswers = {};
    for (const [id, value] of Object.entries(answers)) if (visited.has(id)) payload[id] = value;
    if (preview || !onSubmit) return true;
    setSending(true);
    try {
      const result = await onSubmit(payload);
      if (!result.ok) {
        setError(result.error ?? "Não foi possível enviar agora.");
        if (result.fieldId) {
          const target = fields.findIndex((f) => f.id === result.fieldId);
          if (target >= 0) {
            setDirection("down");
            setIndex(target);
          }
        }
        return false;
      }
      return true;
    } catch {
      setError(t("Sem conexão. Tente de novo."));
      return false;
    } finally {
      setSending(false);
    }
  };

  const advance = async (override?: FormAnswers) => {
    if (!field || sending) return;
    const currentAnswers = override ?? answers;
    const problem = FIELD_META[field.type].answers ? validateAnswer(field, currentAnswers[field.id]) : null;
    if (problem) {
      setError(t(problem));
      return;
    }
    const target = nextIndexFor(index, currentAnswers);
    const path = [...history, index];
    const goingToEnd = target >= fields.length || fields[target]?.type === "thankyou";
    if (goingToEnd) {
      const ok = await submit(path);
      if (!ok) return;
    }
    setError(null);
    setDirection("up");
    setHistory(path);
    const destination = target >= fields.length ? firstThankYou(fields) : target;
    if (destination >= fields.length) setFinished(true);
    else setIndex(destination);
  };

  const commitValue = (value: string) => {
    if (!field) return;
    const next = { ...answers, [field.id]: value };
    setAnswers(next);
    setError(null);
    window.setTimeout(() => void advance(next), 260);
  };

  const goBack = () => {
    if (!history.length || isEnd) return;
    setError(null);
    setDirection("down");
    setIndex(history[history.length - 1]);
    setHistory(history.slice(0, -1));
  };

  // Single choice advances on its own, like Respondi.
  const pickOption = (optionId: string) => {
    if (!field) return;
    if (field.allowMultiple) {
      const current = Array.isArray(answers[field.id]) ? (answers[field.id] as string[]) : [];
      const next = current.includes(optionId) ? current.filter((v) => v !== optionId) : [...current, optionId];
      setAnswer(field.id, next.length ? next : undefined);
      return;
    }
    if (optionId === OTHER_ID) {
      setAnswer(field.id, "");
      return;
    }
    const next = { ...answers, [field.id]: optionId };
    setAnswers(next);
    setError(null);
    window.setTimeout(() => void advance(next), 260);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!field || isEnd) return;
      const target = event.target as HTMLElement | null;
      const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
      if (event.key === "Enter" && !event.shiftKey) {
        if (target?.tagName === "TEXTAREA" && !event.ctrlKey && !event.metaKey) return;
        if (target?.tagName === "BUTTON") return;
        event.preventDefault();
        void advance();
        return;
      }
      if (typing) return;
      if ((field.type === "choice" || field.type === "dropdown") && field.options && event.key.length === 1) {
        const letter = event.key.toUpperCase();
        const position = LETTERS.indexOf(letter);
        if (position >= 0 && position < field.options.length && field.type === "choice") {
          event.preventDefault();
          pickOption(field.options[position].id);
        }
      }
      if (field.type === "scale" && /^\d$/.test(event.key)) {
        const min = field.scaleMin ?? 0;
        const max = field.scaleMax ?? 10;
        const value = Number(event.key);
        if (value >= min && value <= max) commitValue(String(value));
      }
    };
    const node = embedded ? rootRef.current : window;
    node?.addEventListener("keydown", onKey as EventListener);
    return () => node?.removeEventListener("keydown", onKey as EventListener);
  });

  // Thank-you redirect.
  useEffect(() => {
    if (!isEnd || finished || preview || !field?.autoRedirect || !field.redirectUrl) return;
    const timer = window.setTimeout(() => {
      window.location.href = field.redirectUrl!;
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [isEnd, finished, preview, field]);

  const style = {
    "--fq": theme.questionColor,
    "--fa": theme.answerColor,
    "--fa-soft": withAlpha(theme.answerColor, 0.08),
    "--fa-line": withAlpha(theme.answerColor, 0.45),
    "--fb": theme.buttonColor,
    "--fb-text": readableText(theme.buttonColor),
    "--fbg": theme.backgroundColor,
    "--fr": `${theme.radius}px`,
    fontFamily: `"${theme.font}", ui-sans-serif, system-ui, sans-serif`,
    backgroundColor: theme.backgroundColor,
    backgroundImage: theme.backgroundImage ? `url("${theme.backgroundImage}")` : undefined,
    backgroundSize: "cover",
    backgroundPosition: "center",
  } as React.CSSProperties;

  if (!field) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-sm opacity-60" style={style}>
        Adicione uma pergunta para começar.
      </div>
    );
  }

  const number = questionNumbers.get(field.id);
  const media = field.mediaUrl ? mediaEmbed(field.mediaUrl) : null;
  const isLastQuestion = (() => {
    const target = nextIndexFor(index, answers);
    return target >= fields.length || fields[target]?.type === "thankyou";
  })();
  const buttonLabel =
    field.type === "welcome"
      ? field.buttonLabel || t("Começar")
      : field.type === "statement"
        ? field.buttonLabel || t("Continuar")
        : isLastQuestion
          ? t("Enviar respostas")
          : field.buttonLabel || t("Avançar");

  return (
    <TranslateContext.Provider value={t}>
    <div
      ref={rootRef}
      tabIndex={embedded ? -1 : undefined}
      className={`form-runner relative flex flex-col overflow-hidden outline-none ${embedded ? "h-full" : "min-h-dvh"}`}
      style={style}
    >
      {settings.showProgress !== false && (
        <div className="absolute inset-x-0 top-0 z-10 h-1" style={{ backgroundColor: withAlpha(theme.buttonColor, 0.15) }}>
          <div
            className="h-full transition-[width] duration-500 ease-out"
            style={{ width: `${progress * 100}%`, backgroundColor: theme.buttonColor }}
          />
        </div>
      )}
      {theme.logoUrl && (
        <div className="px-6 pt-6 sm:px-10">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={theme.logoUrl} alt="" className="h-10 w-auto max-w-[160px] object-contain" />
        </div>
      )}

      <div className="flex flex-1 items-center justify-center px-6 py-12 sm:px-10">
        <div
          key={`${field.id}-${index}`}
          className={`w-full max-w-2xl ${direction === "up" ? "form-q-in-up" : "form-q-in-down"}`}
        >
          {isEnd ? (
            <ThankYou field={finished ? { id: "end", type: "thankyou", title: t("Obrigado!"), description: t("Sua resposta foi enviada.") } : field} pipe={pipe} />
          ) : (
            <>
              <div className="flex items-start gap-3">
                {number !== undefined && (
                  <span className="mt-2 flex shrink-0 items-center gap-1 text-sm leading-none font-semibold sm:mt-2.5" style={{ color: "var(--fa)" }}>
                    {number}
                    <span aria-hidden>→</span>
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  {media &&
                    (media.kind === "image" ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={media.src} alt="" className="mb-5 max-h-64 rounded-[var(--fr)] object-cover" />
                    ) : (
                      <div className="mb-5 aspect-video w-full overflow-hidden rounded-[var(--fr)]">
                        <iframe src={media.src} className="size-full" allow="autoplay; encrypted-media" allowFullScreen title="Vídeo" />
                      </div>
                    ))}
                  <h1
                    className={`font-semibold leading-snug whitespace-pre-line ${field.type === "welcome" ? "text-3xl sm:text-4xl" : "text-2xl sm:text-[28px]"}`}
                    style={{ color: "var(--fq)" }}
                  >
                    {pipe(field.title) || <span className="opacity-40">Sua pergunta aqui</span>}
                    {field.required && FIELD_META[field.type].answers && field.type !== "terms" && (
                      <span style={{ color: "var(--fa)" }}> *</span>
                    )}
                  </h1>
                  {field.description && (
                    <p className="mt-2 text-lg whitespace-pre-line opacity-70" style={{ color: "var(--fq)" }}>
                      {pipe(field.description)}
                    </p>
                  )}

                  <div className="mt-7">
                    <FieldInput
                      field={field}
                      value={answers[field.id]}
                      onChange={(value) => setAnswer(field.id, value)}
                      onPick={pickOption}
                      onCommit={commitValue}
                    />
                  </div>

                  {error && (
                    <p className="form-error-in mt-4 inline-flex items-center gap-2 rounded-md bg-red-50 px-3 py-1.5 text-sm font-medium text-red-700">
                      {error}
                    </p>
                  )}

                  <div className="mt-7 flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => void advance()}
                      disabled={sending}
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-base font-semibold shadow-sm transition-[transform,filter] hover:brightness-110 active:scale-[0.98] disabled:opacity-70"
                      style={{ backgroundColor: "var(--fb)", color: "var(--fb-text)", borderRadius: "var(--fr)" }}
                    >
                      {sending ? <Loader2 className="size-4 animate-spin" /> : isLastQuestion && field.type !== "welcome" && field.type !== "statement" ? <Check className="size-4" /> : null}
                      {buttonLabel}
                    </button>
                    {field.type !== "long_text" && (
                      <span className="hidden items-center gap-1 text-xs opacity-60 sm:inline-flex" style={{ color: "var(--fq)" }}>
                        {t("pressione")} <strong>Enter</strong> <CornerDownLeft className="size-3" />
                      </span>
                    )}
                    {field.type === "long_text" && (
                      <span className="hidden text-xs opacity-60 sm:inline" style={{ color: "var(--fq)" }}>
                        <strong>Shift + Enter</strong> {t("para quebrar linha")}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {!isEnd && (
        <div className="absolute right-4 bottom-4 flex overflow-hidden shadow-sm" style={{ borderRadius: "var(--fr)" }}>
          <button
            type="button"
            aria-label={t("Pergunta anterior")}
            onClick={goBack}
            disabled={!history.length}
            className="flex size-9 items-center justify-center transition-opacity disabled:opacity-40"
            style={{ backgroundColor: "var(--fb)", color: "var(--fb-text)" }}
          >
            <ChevronUp className="size-5" />
          </button>
          <span className="w-px" style={{ backgroundColor: "var(--fb-text)", opacity: 0.25 }} />
          <button
            type="button"
            aria-label={t("Próxima pergunta")}
            onClick={() => void advance()}
            className="flex size-9 items-center justify-center"
            style={{ backgroundColor: "var(--fb)", color: "var(--fb-text)" }}
          >
            <ChevronDown className="size-5" />
          </button>
        </div>
      )}
      {!settings.hideBranding && (
        <a
          href="https://crm.malybo.com.br"
          target="_blank"
          rel="noreferrer"
          className="absolute bottom-5 left-5 rounded-md bg-black/5 px-2.5 py-1 text-[11px] font-medium opacity-70 transition-opacity hover:opacity-100"
          style={{ color: "var(--fq)" }}
        >
          {t("Feito com Malybo CRM")}
        </a>
      )}
    </div>
    </TranslateContext.Provider>
  );
}

function ThankYou({ field, pipe }: { field: FormField; pipe: (text: string) => string }) {
  return (
    <div className="flex flex-col items-center text-center">
      <span className="form-plane flex size-16 items-center justify-center rounded-full" style={{ backgroundColor: "var(--fa-soft)", color: "var(--fa)" }}>
        <Send className="size-7" />
      </span>
      <h1 className="mt-6 text-3xl font-semibold" style={{ color: "var(--fq)" }}>
        {pipe(field.title) || "Pronto!"}
      </h1>
      {field.description && (
        <p className="mt-2 max-w-md text-lg whitespace-pre-line opacity-70" style={{ color: "var(--fq)" }}>
          {pipe(field.description)}
        </p>
      )}
      {field.redirectUrl && (
        <a
          href={field.redirectUrl}
          className="mt-7 inline-flex items-center gap-2 px-5 py-2.5 text-base font-semibold"
          style={{ backgroundColor: "var(--fb)", color: "var(--fb-text)", borderRadius: "var(--fr)" }}
        >
          {field.buttonLabel || "Continuar"}
        </a>
      )}
    </div>
  );
}

const lineInput =
  "w-full border-0 border-b-2 bg-transparent pb-2 text-2xl outline-none transition-colors placeholder:opacity-40 focus:border-b-[color:var(--fa)]";

function FieldInput({
  field,
  value,
  onChange,
  onPick,
  onCommit,
}: {
  field: FormField;
  value: FormAnswer | undefined;
  onChange: (value: FormAnswer | undefined) => void;
  onPick: (optionId: string) => void;
  onCommit: (value: string) => void;
}) {
  const t = useT();
  const text = typeof value === "string" ? value : "";
  const inputStyle = { color: "var(--fa)", borderColor: "var(--fa-line)" } as React.CSSProperties;
  const setText = (next: string) => onChange(next === "" ? undefined : next);

  switch (field.type) {
    case "welcome":
    case "statement":
      return null;
    case "long_text":
      return (
        <textarea
          autoFocus
          value={text}
          rows={3}
          maxLength={field.maxLength || undefined}
          onChange={(event) => setText(event.target.value)}
          placeholder={field.placeholder || t("Sua resposta...")}
          className={`${lineInput} resize-none`}
          style={inputStyle}
        />
      );
    case "choice":
      return <ChoiceInput field={field} value={value} onChange={onChange} onPick={onPick} />;
    case "dropdown":
      return <DropdownInput field={field} value={text} onChange={setText} />;
    case "scale": {
      const min = field.scaleMin ?? 0;
      const max = field.scaleMax ?? 10;
      const steps = Array.from({ length: max - min + 1 }, (_, i) => min + i);
      return (
        <div>
          <div
            className="grid grid-cols-6 gap-1.5 sm:[grid-template-columns:var(--scale-cols)]"
            style={{ "--scale-cols": `repeat(${steps.length}, minmax(0, 1fr))` } as React.CSSProperties}
          >
            {steps.map((step) => {
              const active = text === String(step);
              return (
                <button
                  key={step}
                  type="button"
                  onClick={() => onCommit(String(step))}
                  className="flex h-12 min-w-0 items-center justify-center border text-lg font-semibold transition-colors"
                  style={{
                    borderRadius: "var(--fr)",
                    borderColor: "var(--fa-line)",
                    color: active ? "var(--fb-text)" : "var(--fa)",
                    backgroundColor: active ? "var(--fa)" : "var(--fa-soft)",
                  }}
                >
                  {step}
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex justify-between text-sm opacity-70" style={{ color: "var(--fq)" }}>
            <span>{field.scaleMinLabel}</span>
            <span>{field.scaleMaxLabel}</span>
          </div>
        </div>
      );
    }
    case "terms": {
      const accepted = value === true;
      return (
        <div>
          {field.termsText && (
            <div
              className="mb-4 max-h-48 overflow-y-auto border p-4 text-sm whitespace-pre-line"
              style={{ borderRadius: "var(--fr)", borderColor: "var(--fa-line)", color: "var(--fq)" }}
            >
              {field.termsText}
            </div>
          )}
          <button
            type="button"
            onClick={() => onChange(accepted ? undefined : true)}
            className="inline-flex items-center gap-3 border px-4 py-2.5 text-base font-medium transition-colors"
            style={{
              borderRadius: "var(--fr)",
              borderColor: "var(--fa-line)",
              color: "var(--fa)",
              backgroundColor: accepted ? withAlphaVar() : "var(--fa-soft)",
            }}
          >
            <span
              className="flex size-5 items-center justify-center rounded border"
              style={{ borderColor: "var(--fa)", backgroundColor: accepted ? "var(--fa)" : "transparent" }}
            >
              {accepted && <Check className="size-3.5" style={{ color: "var(--fb-text)" }} />}
            </span>
            {t("Li e aceito")}
          </button>
        </div>
      );
    }
    case "address":
      return <AddressInput value={(value as AddressAnswer) ?? {}} onChange={onChange} />;
    default: {
      const config: Record<string, { type: string; mode?: React.HTMLAttributes<HTMLInputElement>["inputMode"]; format?: (v: string) => string; placeholder: string; auto?: string }> = {
        name: { type: "text", placeholder: "Seu nome", auto: "name" },
        email: { type: "email", mode: "email", placeholder: "nome@exemplo.com", auto: "email" },
        phone: { type: "tel", mode: "tel", format: formatPhoneBr, placeholder: "(11) 99999-9999", auto: "tel" },
        date: { type: "date", placeholder: "" },
        url: { type: "url", mode: "url", placeholder: "https://", auto: "url" },
        cpf: { type: "text", mode: "numeric", format: formatCpf, placeholder: "000.000.000-00" },
        cnpj: { type: "text", mode: "numeric", format: formatCnpj, placeholder: "00.000.000/0000-00" },
        number: { type: "text", mode: "decimal", format: (v) => v.replace(/[^\d.,-]/g, ""), placeholder: "0" },
        money: { type: "text", mode: "numeric", format: formatMoney, placeholder: "R$ 0,00" },
        document: { type: "text", placeholder: "Número do documento" },
      };
      const c = config[field.type] ?? { type: "text", placeholder: t("Sua resposta...") };
      return (
        <input
          autoFocus
          type={c.type}
          inputMode={c.mode}
          autoComplete={c.auto}
          value={text}
          maxLength={field.maxLength || undefined}
          onChange={(event) => setText(c.format ? c.format(event.target.value) : event.target.value)}
          placeholder={field.placeholder || c.placeholder}
          className={lineInput}
          style={inputStyle}
        />
      );
    }
  }
}

function withAlphaVar() {
  return "color-mix(in srgb, var(--fa) 16%, transparent)";
}

function ChoiceInput({
  field,
  value,
  onChange,
  onPick,
}: {
  field: FormField;
  value: FormAnswer | undefined;
  onChange: (value: FormAnswer | undefined) => void;
  onPick: (optionId: string) => void;
}) {
  const t = useT();
  const options = useMemo(() => {
    const list = [...(field.options ?? [])];
    if (field.randomize) list.sort(() => Math.random() - 0.5);
    return list;
    // Shuffle once per question view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [field.id, field.options?.length, field.randomize]);
  const selected = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
  const knownIds = new Set(options.map((o) => o.id));
  const otherText = !field.allowMultiple && typeof value === "string" && !knownIds.has(value) ? value : null;
  const [otherOpen, setOtherOpen] = useState(otherText !== null);
  const short = options.every((o) => o.label.length <= 22) && options.length <= 6;

  return (
    <div>
      {field.allowMultiple && (
        <p className="mb-3 text-sm opacity-70" style={{ color: "var(--fq)" }}>
          {t("Selecione quantos itens desejar")}
        </p>
      )}
      <div className={short ? "flex flex-wrap gap-2" : "flex max-w-md flex-col gap-2"}>
        {options.map((option, position) => {
          const active = selected.includes(option.id);
          return (
            <button
              key={option.id}
              type="button"
              onClick={() => onPick(option.id)}
              className={`form-option group flex items-center gap-3 border px-3 py-2 text-left text-lg transition-[background-color,transform] active:scale-[0.99] ${active ? "form-option-active" : ""}`}
              style={{
                borderRadius: "var(--fr)",
                borderColor: active ? "var(--fa)" : "var(--fa-line)",
                color: "var(--fa)",
                backgroundColor: active ? withAlphaVar() : "var(--fa-soft)",
              }}
            >
              <span
                className="flex size-6 shrink-0 items-center justify-center rounded border text-xs font-bold"
                style={{
                  borderColor: "var(--fa)",
                  backgroundColor: active ? "var(--fa)" : "transparent",
                  color: active ? "var(--fb-text)" : "var(--fa)",
                }}
              >
                {active ? <Check className="size-3.5" /> : LETTERS[position]}
              </span>
              <span className="min-w-0 flex-1">{option.label}</span>
            </button>
          );
        })}
        {field.allowOther && !field.allowMultiple && (
          <button
            type="button"
            onClick={() => {
              setOtherOpen(true);
              onPick(OTHER_ID);
            }}
            className="flex items-center gap-3 border px-3 py-2 text-left text-lg"
            style={{
              borderRadius: "var(--fr)",
              borderColor: otherOpen ? "var(--fa)" : "var(--fa-line)",
              color: "var(--fa)",
              backgroundColor: "var(--fa-soft)",
            }}
          >
            <span className="flex size-6 items-center justify-center rounded border text-xs font-bold" style={{ borderColor: "var(--fa)" }}>
              {LETTERS[options.length]}
            </span>
            {t("Outro…")}
          </button>
        )}
      </div>
      {otherOpen && !field.allowMultiple && (
        <input
          autoFocus
          value={otherText ?? ""}
          onChange={(event) => onChange(event.target.value)}
          placeholder={t("Escreva sua resposta")}
          className={`${lineInput} mt-4 max-w-md text-xl`}
          style={{ color: "var(--fa)", borderColor: "var(--fa-line)" }}
        />
      )}
    </div>
  );
}

function DropdownInput({ field, value, onChange }: { field: FormField; value: string; onChange: (value: string) => void }) {
  const t = useT();
  const [query, setQuery] = useState(() => field.options?.find((o) => o.id === value)?.label ?? "");
  const [open, setOpen] = useState(false);
  const options = (field.options ?? []).filter((o) => o.label.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div className="relative max-w-md">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1 left-0 size-5 opacity-50" style={{ color: "var(--fa)" }} />
        <input
          autoFocus
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
            onChange("");
          }}
          placeholder={t("Pesquisar…")}
          className={`${lineInput} pl-8 text-xl`}
          style={{ color: "var(--fa)", borderColor: "var(--fa-line)" }}
        />
      </div>
      {open && (
        <div
          className="mt-2 max-h-64 overflow-y-auto border p-1 shadow-lg"
          style={{ borderRadius: "var(--fr)", borderColor: "var(--fa-line)", backgroundColor: "var(--fbg)" }}
        >
          {options.length === 0 && <p className="px-3 py-2 text-sm opacity-60">{t("Nada encontrado")}</p>}
          {options.map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => {
                onChange(option.id);
                setQuery(option.label);
                setOpen(false);
              }}
              className="block w-full px-3 py-2 text-left text-base transition-colors hover:bg-[color:var(--fa-soft)]"
              style={{ color: "var(--fa)", borderRadius: "calc(var(--fr) - 2px)", fontWeight: value === option.id ? 600 : 400 }}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function AddressInput({ value, onChange }: { value: AddressAnswer; onChange: (value: FormAnswer | undefined) => void }) {
  const t = useT();
  const [loading, setLoading] = useState(false);
  const set = (patch: Partial<AddressAnswer>) => onChange({ ...value, ...patch });
  const lookup = async (cep: string) => {
    const digits = onlyDigits(cep);
    if (digits.length !== 8) return;
    setLoading(true);
    try {
      const response = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
      const data = (await response.json()) as { logradouro?: string; bairro?: string; localidade?: string; uf?: string; erro?: boolean };
      if (!data.erro) {
        onChange({
          ...value,
          cep: formatCep(digits),
          street: data.logradouro || value.street,
          district: data.bairro || value.district,
          city: data.localidade || value.city,
          state: data.uf || value.state,
        });
      }
    } catch {
      // The person can still type the address by hand.
    } finally {
      setLoading(false);
    }
  };
  const small = `${lineInput} text-lg`;
  const style = { color: "var(--fa)", borderColor: "var(--fa-line)" };
  return (
    <div className="grid max-w-xl grid-cols-6 gap-x-4 gap-y-5">
      <label className="relative col-span-6 sm:col-span-2">
        <input
          autoFocus
          inputMode="numeric"
          value={value.cep ?? ""}
          onChange={(event) => {
            const cep = formatCep(event.target.value);
            set({ cep });
            void lookup(cep);
          }}
          placeholder={t("CEP")}
          className={small}
          style={style}
        />
        {loading && <Loader2 className="absolute top-1 right-0 size-4 animate-spin opacity-60" />}
      </label>
      <input value={value.street ?? ""} onChange={(e) => set({ street: e.target.value })} placeholder={t("Rua")} className={`${small} col-span-6 sm:col-span-4`} style={style} />
      <input value={value.number ?? ""} onChange={(e) => set({ number: e.target.value })} placeholder={t("Número")} className={`${small} col-span-2`} style={style} />
      <input value={value.complement ?? ""} onChange={(e) => set({ complement: e.target.value })} placeholder={t("Complemento")} className={`${small} col-span-4`} style={style} />
      <input value={value.district ?? ""} onChange={(e) => set({ district: e.target.value })} placeholder={t("Bairro")} className={`${small} col-span-6 sm:col-span-2`} style={style} />
      <input value={value.city ?? ""} onChange={(e) => set({ city: e.target.value })} placeholder={t("Cidade")} className={`${small} col-span-4 sm:col-span-3`} style={style} />
      <input value={value.state ?? ""} maxLength={2} onChange={(e) => set({ state: e.target.value.toUpperCase() })} placeholder={t("UF")} className={`${small} col-span-2 sm:col-span-1`} style={style} />
    </div>
  );
}
