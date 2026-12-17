"use client";

import { useEffect, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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

const inputClass =
  "h-10 w-full rounded-xl border border-border bg-card px-3 text-sm text-foreground outline-none transition-shadow focus-visible:border-primary focus-visible:ring-4 focus-visible:ring-primary/15";

/** Pick a lead for the time that was clicked on the calendar. */
export function ScheduleLeadDialog({ accountId, slot, onClose, onSaved }: {
  accountId: string;
  slot: Date | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Dialog open={!!slot} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="rounded-2xl sm:max-w-md">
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
        <DialogDescription>O horário também aparece no card do funil.</DialogDescription>
      </DialogHeader>
      <div className="grid grid-cols-[1fr_7.5rem] gap-2">
        <input id="schedule-date" aria-label="Data" type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
        <input id="schedule-time" aria-label="Horário" type="time" value={time} onChange={(e) => setTime(e.target.value)} className={inputClass} />
      </div>
      <label className="relative block">
        <span className="sr-only">Buscar lead</span>
        <Search className="absolute left-3 top-3 size-4 text-muted-foreground" />
        <input id="schedule-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar lead pelo nome" className={cn(inputClass, "pl-9")} />
      </label>
      <div className="-mx-1 h-60 overflow-y-auto px-1" role="radiogroup" aria-label="Leads">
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
                className={cn("block w-full rounded-xl px-3 py-2.5 text-left transition-colors", active ? "bg-primary text-white" : "hover:bg-muted")}
              >
                <span className="block truncate text-sm font-medium">{one(lead.contact)?.name || lead.title}</span>
                <span className={cn("block truncate text-xs", active ? "text-white/80" : "text-muted-foreground")}>
                  {one(lead.stage)?.name}
                  {lead.scheduled_date ? ` · já marcado para ${lead.scheduled_date.split("-").reverse().slice(0, 2).join("/")}` : ""}
                </span>
              </button>
            );
          })
        )}
      </div>
      <Button className="h-10 w-full" disabled={!selected || !date || !time || saving} onClick={() => void save()}>
        {saving && <Loader2 className="size-4 animate-spin" />}
        Agendar
      </Button>
    </>
  );
}
