"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Download, ExternalLink, Inbox, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { answerToText, type FormAnswers } from "@/lib/forms/answers";
import { FIELD_META, type FormField, type FormRow } from "@/lib/forms/types";
import { cn } from "@/lib/utils";

type ResponseRow = {
  id: string;
  answers: FormAnswers;
  tracking: Record<string, string>;
  created_at: string;
  deal_id: string | null;
};

function cleanTitle(field: FormField) {
  return field.title.replace(/@\[[a-z0-9]+\]/g, "@").trim() || FIELD_META[field.type].label;
}

function csvCell(value: string) {
  return /[",\n;]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function ResponsesTab({ form }: { form: FormRow }) {
  const [rows, setRows] = useState<ResponseRow[] | null>(null);
  const [weekCount, setWeekCount] = useState(0);
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    createClient()
      .from("form_responses")
      .select("id, answers, tracking, created_at, deal_id")
      .eq("form_id", form.id)
      .order("created_at", { ascending: false })
      .limit(1000)
      .then(({ data }) => {
        if (!alive) return;
        const list = (data ?? []) as ResponseRow[];
        const weekAgo = Date.now() - 7 * 86400000;
        setRows(list);
        setWeekCount(list.filter((row) => new Date(row.created_at).getTime() > weekAgo).length);
      });
    return () => {
      alive = false;
    };
  }, [form.id]);

  // Questions from the published version first, then any only in the draft.
  const columns = useMemo(() => {
    const seen = new Set<string>();
    const list: FormField[] = [];
    for (const field of [...(form.published_fields ?? []), ...form.fields]) {
      if (!FIELD_META[field.type].answers || seen.has(field.id)) continue;
      seen.add(field.id);
      list.push(field);
    }
    return list;
  }, [form.fields, form.published_fields]);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!rows) return [];
    if (!term) return rows;
    return rows.filter((row) =>
      columns.some((field) => answerToText(field, row.answers[field.id]).toLowerCase().includes(term)),
    );
  }, [rows, search, columns]);


  const exportCsv = () => {
    const header = ["Data", ...columns.map(cleanTitle), "utm_source", "utm_medium", "utm_campaign"];
    const lines = (rows ?? []).map((row) =>
      [
        new Date(row.created_at).toLocaleString("pt-BR"),
        ...columns.map((field) => answerToText(field, row.answers[field.id])),
        row.tracking?.utm_source ?? "",
        row.tracking?.utm_medium ?? "",
        row.tracking?.utm_campaign ?? "",
      ]
        .map(csvCell)
        .join(";"),
    );
    const blob = new Blob([`﻿${[header.map(csvCell).join(";"), ...lines].join("\n")}`], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${form.slug}-respostas.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const open = rows?.find((row) => row.id === openId) ?? null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3 sm:px-6">
        <div className="flex gap-6">
          <div>
            <p className="text-2xl font-bold text-foreground">{rows?.length ?? "–"}</p>
            <p className="text-xs text-muted-foreground">respostas</p>
          </div>
          <div>
            <p className="text-2xl font-bold text-foreground">{rows ? weekCount : "–"}</p>
            <p className="text-xs text-muted-foreground">nos últimos 7 dias</p>
          </div>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <label className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar nas respostas"
              className="h-9 w-56 rounded-full border border-border bg-card pr-3 pl-9 text-sm outline-none focus:border-primary/50"
            />
          </label>
          <Button variant="outline" size="lg" onClick={exportCsv} disabled={!rows?.length}>
            <Download />
            Exportar CSV
          </Button>
        </div>
      </div>

      <div className="relative min-h-0 flex-1 overflow-auto">
        {rows === null ? (
          <div className="space-y-2 p-6">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-10 animate-pulse rounded-lg bg-card" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-10 text-center">
            <span className="flex size-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
              <Inbox className="size-6" />
            </span>
            <p className="font-semibold text-foreground">Nenhuma resposta ainda</p>
            <p className="max-w-sm text-sm text-muted-foreground">Quando alguém responder, aparece aqui e vira um card no funil.</p>
          </div>
        ) : (
          <table className="w-full min-w-max border-collapse text-sm">
            <thead className="sticky top-0 z-10 bg-card shadow-[0_1px_0_var(--border)]">
              <tr>
                <th className="px-4 py-2.5 text-left text-xs font-semibold text-muted-foreground">Data</th>
                {columns.map((field) => (
                  <th key={field.id} className="max-w-56 truncate px-4 py-2.5 text-left text-xs font-semibold text-muted-foreground">
                    {cleanTitle(field)}
                  </th>
                ))}
                <th className="px-4 py-2.5 text-left text-xs font-semibold text-muted-foreground">Origem</th>
                <th className="px-4 py-2.5 text-left text-xs font-semibold text-muted-foreground">Lead</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr
                  key={row.id}
                  onClick={() => setOpenId(row.id)}
                  className={cn("cursor-pointer border-b border-border transition-colors hover:bg-muted/60", openId === row.id && "bg-primary/5")}
                >
                  <td className="px-4 py-2.5 whitespace-nowrap text-muted-foreground">
                    {new Date(row.created_at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
                  </td>
                  {columns.map((field) => (
                    <td key={field.id} className="max-w-56 truncate px-4 py-2.5 text-foreground">
                      {answerToText(field, row.answers[field.id]) || <span className="text-muted-foreground">—</span>}
                    </td>
                  ))}
                  <td className="px-4 py-2.5 whitespace-nowrap text-muted-foreground">{row.tracking?.utm_source ?? "direto"}</td>
                  <td className="px-4 py-2.5">
                    {row.deal_id ? (
                      <Link
                        href={`/pipelines/${row.deal_id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 text-primary hover:underline"
                      >
                        Abrir <ExternalLink className="size-3" />
                      </Link>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {open && (
          <aside className="form-step-in fixed top-0 right-0 z-30 flex h-dvh w-full max-w-md flex-col border-l border-border bg-card shadow-2xl">
            <div className="flex items-center justify-between border-b border-border px-5 py-3">
              <div>
                <p className="font-semibold text-foreground">Resposta</p>
                <p className="text-xs text-muted-foreground">{new Date(open.created_at).toLocaleString("pt-BR")}</p>
              </div>
              <button type="button" aria-label="Fechar" onClick={() => setOpenId(null)} className="rounded-full p-1.5 text-muted-foreground hover:bg-muted">
                <X className="size-4" />
              </button>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {columns.map((field, index) => (
                <div key={field.id}>
                  <p className="text-xs font-medium text-muted-foreground">
                    {index + 1}. {cleanTitle(field)}
                  </p>
                  <p className="mt-0.5 text-sm whitespace-pre-line text-foreground">{answerToText(field, open.answers[field.id]) || "—"}</p>
                </div>
              ))}
              {Object.keys(open.tracking ?? {}).filter((k) => k.startsWith("utm_")).length > 0 && (
                <div className="rounded-xl bg-muted/60 p-3 text-xs text-muted-foreground">
                  {Object.entries(open.tracking)
                    .filter(([key]) => key.startsWith("utm_"))
                    .map(([key, value]) => (
                      <p key={key}>
                        <strong>{key}:</strong> {value}
                      </p>
                    ))}
                </div>
              )}
            </div>
            {open.deal_id && (
              <div className="border-t border-border p-4">
                <Link href={`/pipelines/${open.deal_id}`} className="flex h-10 items-center justify-center gap-2 rounded-full bg-primary text-sm font-medium text-primary-foreground">
                  Abrir o lead no funil
                  <ExternalLink className="size-4" />
                </Link>
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
