"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { FormEditor } from "@/components/forms/editor/form-editor";
import { createClient } from "@/lib/supabase/client";
import type { FormRow } from "@/lib/forms/types";

export default function FormEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [form, setForm] = useState<FormRow | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let alive = true;
    createClient()
      .from("forms")
      .select("*")
      .eq("id", id)
      .maybeSingle()
      .then(({ data }) => {
        if (!alive) return;
        if (data) setForm(data as FormRow);
        else setMissing(true);
      });
    return () => {
      alive = false;
    };
  }, [id]);

  if (missing) {
    return (
      <div className="flex flex-col items-center gap-3 py-24 text-center">
        <p className="text-lg font-semibold">Formulário não encontrado</p>
        <Link href="/forms" className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline">
          <ArrowLeft className="size-4" /> Voltar para os formulários
        </Link>
      </div>
    );
  }

  if (!form) {
    return (
      <div className="-m-4 flex h-[calc(100dvh-4rem)] flex-col sm:-m-6 lg:!m-0 lg:!h-full">
        <div className="h-14 animate-pulse border-b border-border bg-card" />
        <div className="flex flex-1 gap-4 p-4">
          <div className="w-72 animate-pulse rounded-2xl bg-card" />
          <div className="flex-1 animate-pulse rounded-2xl bg-card" />
        </div>
      </div>
    );
  }

  return <FormEditor initial={form} />;
}
