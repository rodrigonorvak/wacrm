"use client";

import { useEffect, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DateField, TimeField } from "@/components/ui/date-field";
import { Input } from "@/components/ui/input";
import { createClient } from "@/lib/supabase/client";
import { toDateKey } from "@/lib/schedule-date";
import { cn } from "@/lib/utils";

interface LeadOption {
  id: string;
  title: string;
  scheduled_date: string | null;
  contact: { name: string | null } | { name: string | null }[] | null;
  stage: { name: string } | { name: string }[] | null;
}

function one<T>(value: T | T[] | null): T | null {
  return Array.isArray(value) ? value[0] ?? null : value;
}

/** Pick a lead for the time that was clicked on the calendar. */
export function ScheduleLeadDialog({ accountId, slot, onClose, onSaved }: {
  accountId: string;
  slot: Date | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Dialog open={!!slot} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        {slot && <LeadPicker key={slot.getTime()} accountId={accountId} slot={slot} onSaved={onSaved} />}
      </DialogContent>
    </Dialog>
  );
}

function LeadPicker({ accountId, slot, onSaved }: { accountId: string; slot: Date; onSaved: () => void }) {
  const [date, setDate] = useState(toDateKey(slot));
  const [time, setTime] = useState(`${String(slot.getHours()).padStart(2, "0")}:${String(slot.getMinutes()).padStart(2, "0")}`);
  const [search, setSearch] = useState("");
  const [leads, setLeads] = useState<LeadOption[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    const timer = setTimeout(async () => {
      let query = createClient()
        .from("deals")
        .select("id, title, scheduled_date, contact:contacts(name), stage:pipeline_stages(name)")
        .eq("account_id", accountId);
      const term = search.trim().replace(/[%_\\]/g, "\\$&");
      if (term) query = query.ilike("title", `%${term}%`);
      const { data, error } = await query.order("updated_at", { ascending: false }).limit(30);
      if (!alive) return;
      if (error) toast.error("Não foi possível carregar os leads.");
      setLeads((data ?? []) as LeadOption[]);
      // A lead that left the list must not be scheduled by accident.
      setSelected((current) => (data?.some((lead) => lead.id === current) ? current : null));
    }, search ? 250 : 0);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [accountId, search]);

  async function save() {
    if (!selected || !date || !time) return;
    setSaving(true);
    const { data, error } = await createClient()
      .from("deals")
      .update({ scheduled_date: date, scheduled_time: time })
      .eq("id", selected)
      .eq("account_id", accountId)
      .select("id");
    setSaving(false);
    if (error || !data?.length) {
      toast.error("Não foi possível agendar este lead.");
      return;
    }
    toast.success("Lead agendado.");
    onSaved();
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Agendar lead</DialogTitle>
      </DialogHeader>
      <div className="grid grid-cols-[1fr_8.5rem] gap-3">
        <DateField aria-label="Data" value={date} onChange={setDate} />
        <TimeField aria-label="Horário" value={time} onChange={setTime} />
      </div>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar lead pelo nome"
          aria-label="Buscar lead"
          className="pl-11"
        />
      </div>
      <div className="-mx-3 h-60 overflow-y-auto" role="radiogroup" aria-label="Leads">
        {leads === null ? (
          <div className="space-y-2">{[0, 1, 2, 3].map((i) => <div key={i} className="crm-skeleton h-12" />)}</div>
        ) : leads.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">Nenhum lead encontrado.</p>
        ) : (
          leads.map((lead) => {
            const active = selected === lead.id;
            return (
              <button
                key={lead.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setSelected(lead.id)}
                className={cn("block w-full rounded-2xl px-3 py-2.5 text-left transition-colors", active ? "bg-primary text-white" : "hover:bg-field")}
              >
                <span className="block truncate text-sm font-medium">{one(lead.contact)?.name || lead.title}</span>
                <span className={cn("block truncate text-sm", active ? "text-white/80" : "text-muted-foreground")}>
                  {one(lead.stage)?.name}
                  {lead.scheduled_date ? ` · já marcado para ${lead.scheduled_date.split("-").reverse().slice(0, 2).join("/")}` : ""}
                </span>
              </button>
            );
          })
        )}
      </div>
      <Button size="lg" className="w-full" disabled={!selected || !date || !time || saving} onClick={() => void save()}>
        {saving && <Loader2 className="size-4 animate-spin" />}
        Agendar
      </Button>
    </>
  );
}
