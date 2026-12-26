/** Triggers that react to something that happened to the contact, not to a message. */
import type { supabaseAdmin } from "./admin-client";
import type {
  ContactCondition, ContactDateTriggerConfig, ContactTriggerId, FlowTrigger, SystemField, TagTriggerConfig, TriggerId,
} from "./types";

export const CONTACT_TRIGGERS: ContactTriggerId[] = [
  "contact_created", "custom_field_changed", "system_field_changed", "tag_added", "tag_removed", "contact_date",
];

export const isContactTrigger = (type: string): type is ContactTriggerId =>
  (CONTACT_TRIGGERS as string[]).includes(type as TriggerId);

export const SYSTEM_FIELDS: Record<SystemField, string> = { name: "Nome", phone: "Telefone", email: "E-mail", company: "Empresa" };

export const MAX_CONDITIONS = 10;
export const MAX_DATE_DAYS = 365;

export const conditionsOf = (config: Record<string, unknown>): ContactCondition[] =>
  Array.isArray(config.conditions) ? (config.conditions as ContactCondition[]) : [];

const needsValue = ({ subject, operator }: ContactCondition) =>
  subject !== "tag" && operator !== "present" && operator !== "absent";

/** Whether nothing is left to choose in it. */
export const conditionReady = (condition: ContactCondition) =>
  Boolean(condition.key) && (!needsValue(condition) || Boolean(condition.value?.trim()));

export const dateReady = ({ source, field_id, when, days, time }: Partial<ContactDateTriggerConfig>) =>
  (source === "created_at" || Boolean(field_id)) &&
  (when === "before" || when === "after") &&
  Number.isInteger(days) && days! >= 0 && days! <= MAX_DATE_DAYS &&
  /^([01]\d|2[0-3]):[0-5]\d$/.test(time ?? "");

/** What the conditions look at. */
export interface ContactSnapshot {
  fields: Partial<Record<SystemField, string | null>>;
  tags: Set<string>;
  values: Map<string, string>;
}

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();

export function meetsCondition(condition: ContactCondition, contact: ContactSnapshot): boolean {
  if (!conditionReady(condition)) return false;
  const { subject, key, operator } = condition;
  if (subject === "tag") return contact.tags.has(key) === (operator !== "absent");
  const actual = plain((subject === "custom_field" ? contact.values.get(key) : contact.fields[key as SystemField]) ?? "");
  const wanted = plain(condition.value ?? "");
  switch (operator) {
    case "present": return actual !== "";
    case "absent": return actual === "";
    case "equals": return actual === wanted;
    case "not_equals": return actual !== wanted;
    case "contains": return actual.includes(wanted);
    default: return false;
  }
}

export interface ContactEvent {
  id: string;
  account_id: string;
  contact_id: string;
  flow_id: string;
  kind: ContactTriggerId;
  ref: string;
  trigger_id: string;
  created_at: string;
}

/** Whether the event is the one this trigger waits for, before its conditions. */
export function matchesEvent({ id, type, config }: FlowTrigger, event: Pick<ContactEvent, "kind" | "ref" | "trigger_id">): boolean {
  if (type !== event.kind) return false;
  switch (type) {
    case "contact_created": return true;
    case "custom_field_changed": return config.field_id === event.ref;
    case "system_field_changed": return config.field === event.ref;
    case "tag_added":
    case "tag_removed": {
      const { tags, tag_ids } = config as Partial<TagTriggerConfig>;
      return tags !== "chosen" || Boolean(tag_ids?.includes(event.ref));
    }
    case "contact_date": return id === event.trigger_id;
    default: return false;
  }
}

type AdminClient = ReturnType<typeof supabaseAdmin>;

/** Null when the contact no longer exists in the company. */
export async function loadContactSnapshot(db: AdminClient, accountId: string, contactId: string): Promise<ContactSnapshot | null> {
  const [contact, tags, values] = await Promise.all([
    db.from("contacts").select("name, phone, email, company").eq("id", contactId).eq("account_id", accountId).maybeSingle(),
    db.from("contact_tags").select("tag_id").eq("contact_id", contactId),
    db.from("contact_custom_values").select("custom_field_id, value").eq("contact_id", contactId),
  ]);
  const error = contact.error ?? tags.error ?? values.error;
  if (error) throw new Error(error.message);
  if (!contact.data) return null;
  return {
    fields: contact.data as ContactSnapshot["fields"],
    tags: new Set(((tags.data ?? []) as { tag_id: string }[]).map((row) => row.tag_id)),
    values: new Map(((values.data ?? []) as { custom_field_id: string; value: string | null }[])
      .map((row) => [row.custom_field_id, row.value ?? ""])),
  };
}
