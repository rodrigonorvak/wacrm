import type { SupabaseClient } from "@supabase/supabase-js";
import { after } from "next/server";
import { resolveAuditUserId } from "@/lib/api/v1/contacts";
import { runAutomationsForTrigger } from "@/lib/automations/engine";
import { META_SIGNAL_FIELDS, sendMetaEventForStage } from "@/lib/integrations/meta-events";
import { recordLeadOrigin } from "@/lib/integrations/lead-origins";
import { skipQualifiedLead } from "@/lib/integrations/qualified-lead";
import { isValidE164, sanitizePhoneForMeta } from "@/lib/whatsapp/phone-utils";
import { answerToText, onlyDigits, validateAnswer, type FormAnswers } from "./answers";
import { reachedEnding } from "./flow";
import { FORM_STAGE_MOVE_DELAY_MS } from "./stage-moves";
import { FIELD_META, answerFieldName, type FormField, type FormRow } from "./types";

export type FormTracking = {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_term?: string;
  utm_content?: string;
  fbclid?: string;
  gclid?: string;
  referrer?: string;
  landing?: string;
  fbc?: string;
  fbp?: string;
  ip?: string;
  userAgent?: string;
};

export type FormSubmitResult =
  | { ok: true; responseId: string; dealId: string | null; metaEventId: string | null }
  | { ok: false; status: number; error: string; fieldId?: string };

const TRACKING_KEYS: (keyof FormTracking)[] = [
  "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
  "fbclid", "gclid", "referrer", "landing", "fbc", "fbp",
];

export function cleanTracking(raw: unknown): FormTracking {
  const out: FormTracking = {};
  if (!raw || typeof raw !== "object") return out;
  for (const key of TRACKING_KEYS) {
    const value = (raw as Record<string, unknown>)[key];
    if (typeof value === "string" && value.trim()) out[key] = value.trim().slice(0, 500);
  }
  return out;
}

/** Phone typed in Brazil without the country code gets +55. */
function normalizePhone(raw: string): string | null {
  let digits = onlyDigits(raw);
  if (digits.length === 10 || digits.length === 11) digits = `55${digits}`;
  const sanitized = sanitizePhoneForMeta(digits);
  return sanitized && isValidE164(sanitized) ? sanitized : null;
}

type ContactRow = { id: string; phone: string | null; name: string | null; email: string | null; company: string | null };

async function findContact(db: SupabaseClient, accountId: string, phone: string | null, email: string | null): Promise<ContactRow | null> {
  if (phone) {
    const { data } = await db
      .from("contacts")
      .select("id, phone, name, email, company")
      .eq("account_id", accountId)
      .eq("phone_normalized", phone)
      .limit(1)
      .maybeSingle();
    if (data) return data as ContactRow;
  }
  if (email) {
    const { data } = await db
      .from("contacts")
      .select("id, phone, name, email, company")
      .eq("account_id", accountId)
      .ilike("email", email.replace(/[\\%_]/g, "\\$&"))
      .limit(1)
      .maybeSingle();
    if (data) return data as ContactRow;
  }
  return null;
}

async function upsertContactCustomValue(
  db: SupabaseClient,
  accountId: string,
  auditUserId: string,
  contactId: string,
  fieldName: string,
  value: string,
) {
  const { data: existing } = await db
    .from("custom_fields")
    .select("id")
    .eq("account_id", accountId)
    .eq("field_name", fieldName)
    .maybeSingle();
  let fieldId = existing?.id as string | undefined;
  if (!fieldId) {
    const { data: created } = await db
      .from("custom_fields")
      .insert({ account_id: accountId, user_id: auditUserId, field_name: fieldName, field_type: "text" })
      .select("id")
      .single();
    fieldId = created?.id as string | undefined;
  }
  if (!fieldId) return;
  await db
    .from("contact_custom_values")
    .upsert({ contact_id: contactId, custom_field_id: fieldId, value }, { onConflict: "contact_id,custom_field_id" });
}

export async function submitFormResponse(
  db: SupabaseClient,
  form: FormRow,
  answers: FormAnswers,
  tracking: FormTracking,
): Promise<FormSubmitResult> {
  if (form.status !== "published" || !form.published_fields) {
    return { ok: false, status: 404, error: "Formulário não encontrado." };
  }
  if (form.settings?.closed) {
    return { ok: false, status: 403, error: form.settings.closedMessage || "Este formulário não está recebendo respostas." };
  }
  const fields = form.published_fields;

  // Only keep answers for real questions of this form.
  const clean: FormAnswers = {};
  for (const field of fields) {
    if (!FIELD_META[field.type]?.answers) continue;
    const value = answers[field.id];
    if (value === undefined) continue;
    clean[field.id] = value;
  }
  // Required checks only for questions the person actually reached: logic
  // jumps can skip questions, so a skipped required one isn't an error.
  for (const field of fields) {
    if (!FIELD_META[field.type]?.answers || clean[field.id] === undefined) continue;
    const problem = validateAnswer(field, clean[field.id]);
    if (problem) return { ok: false, status: 422, error: problem, fieldId: field.id };
  }

  const textOf = (field: FormField) => answerToText(field, clean[field.id]).trim();
  const byTarget = (target: string) => {
    const field = fields.find((f) => f.crmTarget === target && clean[f.id] !== undefined);
    return field ? textOf(field) || null : null;
  };

  // "Limitar envio duplicado": same value in the chosen field only once.
  const uniqueField = form.settings?.uniqueFieldId ? fields.find((f) => f.id === form.settings.uniqueFieldId) : null;
  if (uniqueField && clean[uniqueField.id] !== undefined) {
    const { data: dup } = await db
      .from("form_responses")
      .select("id")
      .eq("form_id", form.id)
      .eq(`answers->>${uniqueField.id}`, String(clean[uniqueField.id]))
      .limit(1)
      .maybeSingle();
    if (dup) return { ok: false, status: 409, error: "Já recebemos uma resposta com esses dados.", fieldId: uniqueField.id };
  }

  const { data: response, error: responseError } = await db
    .from("form_responses")
    .insert({ form_id: form.id, account_id: form.account_id, answers: clean, tracking })
    .select("id")
    .single();
  if (responseError || !response) return { ok: false, status: 500, error: "Não foi possível salvar sua resposta." };
  const responseId = response.id as string;
  await db.rpc("increment_form_response_count", { p_form_id: form.id });

  // ---- Lead in the CRM ----
  if (!form.pipeline_id) return { ok: true, responseId, dealId: null, metaEventId: null };

  const name = byTarget("name");
  const rawEmail = byTarget("email")?.toLowerCase() ?? null;
  const email = rawEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) ? rawEmail : null;
  const rawPhone = byTarget("phone");
  const phone = rawPhone ? normalizePhone(rawPhone) : null;
  const company = byTarget("company");
  if (!phone && !email && !name) return { ok: true, responseId, dealId: null, metaEventId: null };

  const auditUserId = await resolveAuditUserId(db, form.account_id);
  let contact = await findContact(db, form.account_id, phone, email);
  if (!contact) {
    const { data: created, error } = await db
      .from("contacts")
      .insert({
        account_id: form.account_id,
        user_id: auditUserId,
        phone,
        name: name ?? email ?? phone,
        email,
        company,
        lead_source: "site_form",
      })
      .select("id, phone, name, email, company")
      .single();
    if (error?.code === "23505") contact = await findContact(db, form.account_id, phone, email);
    else if (created) contact = created as ContactRow;
  } else {
    const updates: Record<string, string> = {};
    if (!contact.phone && phone) updates.phone = phone;
    if (!contact.name && name) updates.name = name;
    if (!contact.email && email) updates.email = email;
    if (!contact.company && company) updates.company = company;
    if (Object.keys(updates).length) await db.from("contacts").update(updates).eq("id", contact.id);
  }
  if (!contact) return { ok: true, responseId, dealId: null, metaEventId: null };
  const contactId = contact.id;

  // Ad click and cookie this answer arrived with; the MQL event uses them.
  const recordOrigin = (dealId: string | null) =>
    recordLeadOrigin(db, {
      accountId: form.account_id,
      contactId,
      dealId,
      source: "site_form",
      fbclid: tracking.fbclid,
      fbc: tracking.fbc,
      fbp: tracking.fbp,
      clientIp: tracking.ip,
      userAgent: tracking.userAgent,
      pageUrl: tracking.landing,
    });

  const leadFieldsTask = async () => {
    // Answers mapped to lead fields ("colunas" of the lead).
    for (const field of fields) {
      if (field.crmTarget !== "custom" || clean[field.id] === undefined) continue;
      const value = textOf(field);
      const fieldName = answerFieldName(field);
      if (value && fieldName) await upsertContactCustomValue(db, form.account_id, auditUserId, contactId, fieldName, value);
    }
    // Origin and browser signals: the lead page shows them, Meta uses them.
    const origin: [string, string | undefined][] = [
      ["Origem", `Formulário: ${form.title}`],
      ["utm_source", tracking.utm_source],
      ["utm_medium", tracking.utm_medium],
      ["utm_campaign", tracking.utm_campaign],
      ["utm_content", tracking.utm_content],
      ["utm_term", tracking.utm_term],
      [META_SIGNAL_FIELDS.fbc, tracking.fbc],
      [META_SIGNAL_FIELDS.fbp, tracking.fbp],
      [META_SIGNAL_FIELDS.clientIp, tracking.ip],
      [META_SIGNAL_FIELDS.userAgent, tracking.userAgent],
    ];
    for (const [fieldName, value] of origin) {
      if (value) await upsertContactCustomValue(db, form.account_id, auditUserId, contactId, fieldName, value);
    }
  };

  let stageId = form.stage_id;
  // Every lead enters at the form's stage first ("Lead" goes out); an
  // ending with its own stage (MQL, Sem interesse…) moves it there later.
  let laterStageId: string | null = null;
  const endingStageId = reachedEnding(fields, answers)?.crmStageId;
  if (endingStageId) {
    const { data: endingStage } = await db
      .from("pipeline_stages")
      .select("id")
      .eq("id", endingStageId)
      .eq("pipeline_id", form.pipeline_id)
      .maybeSingle();
    if (endingStage) laterStageId = endingStage.id as string;
  }
  if (!stageId) {
    const { data: firstStage } = await db
      .from("pipeline_stages")
      .select("id")
      .eq("pipeline_id", form.pipeline_id)
      .order("position")
      .limit(1)
      .maybeSingle();
    stageId = (firstStage?.id as string | undefined) ?? null;
  }
  if (!stageId) {
    await recordOrigin(null);
    after(() => leadFieldsTask().catch((error) => console.error("[forms] lead fields failed:", error)));
    return { ok: true, responseId, dealId: null, metaEventId: null };
  }

  const { data: deal } = await db
    .from("deals")
    .insert({
      user_id: auditUserId,
      account_id: form.account_id,
      pipeline_id: form.pipeline_id,
      stage_id: stageId,
      contact_id: contactId,
      title: name ?? email ?? phone ?? "Novo lead",
      source: `Formulário: ${form.title}`,
      value: 0,
      status: "open",
    })
    .select("id")
    .single();
  const dealId = (deal?.id as string | undefined) ?? null;
  await recordOrigin(dealId);
  await db.from("form_responses").update({ contact_id: contactId, deal_id: dealId }).eq("id", responseId);

  const metaMode = form.settings?.metaMode ?? "stage_events";
  const sendsStageEvent = metaMode === "stage_events" || metaMode === "both";
  if (dealId && laterStageId && laterStageId !== stageId) {
    const { error: moveError } = await db.from("form_stage_moves").insert({
      account_id: form.account_id,
      form_id: form.id,
      deal_id: dealId,
      contact_id: contactId,
      pipeline_id: form.pipeline_id,
      from_stage_id: stageId,
      to_stage_id: laterStageId,
      send_meta: sendsStageEvent,
      run_at: new Date(Date.now() + FORM_STAGE_MOVE_DELAY_MS).toISOString(),
    });
    if (moveError) console.error("[forms] stage move not scheduled:", moveError.message);
  }
  const pipelineId = form.pipeline_id;
  const enteredStageId = stageId;

  // One background run, in order: lead fields, automations, then Meta
  // (which reads the browser signals saved with the lead fields).
  after(async () => {
    await leadFieldsTask().catch((error) => console.error("[forms] lead fields failed:", error));
    if (!dealId) return;
    await runAutomationsForTrigger({
      accountId: form.account_id,
      triggerType: "deal_stage_entered",
      contactId,
      context: { deal_id: dealId, pipeline_id: pipelineId, stage_id: enteredStageId },
    }).catch((error) => console.error("[forms] automations failed:", error));
    if (!sendsStageEvent) await skipQualifiedLead(db, dealId);
    if (sendsStageEvent) {
      await sendMetaEventForStage({
        accountId: form.account_id,
        pipelineId,
        dealId,
        contactId,
        stageId: enteredStageId,
        value: 0,
        currency: "BRL",
      }).catch((error) => console.error("[forms] Meta stage event failed:", error));
    }
  });

  // Same id as the server event (CAPI), so Meta counts the Pixel + server
  // pair once.
  const metaEventId = dealId ? `deal_${dealId}_lead` : null;
  return { ok: true, responseId, dealId, metaEventId };
}
