import { createClient } from "@/lib/supabase/client";
import type { FormRow } from "./types";

/** Forms list kept between visits, so the page opens with its content. */
export type FormListItem = Pick<
  FormRow,
  "id" | "title" | "slug" | "status" | "response_count" | "updated_at" | "published_at" | "pipeline_id" | "theme"
>;

const cache = new Map<string, FormListItem[]>();

export const FORM_LIST_COLUMNS = "id, title, slug, status, response_count, updated_at, published_at, pipeline_id, theme";

export function getCachedForms(accountId: string): FormListItem[] | null {
  return cache.get(accountId) ?? null;
}

export function setCachedForms(accountId: string, forms: FormListItem[]) {
  cache.set(accountId, forms);
}

export async function fetchForms(accountId: string): Promise<FormListItem[]> {
  const { data, error } = await createClient()
    .from("forms")
    .select(FORM_LIST_COLUMNS)
    .eq("account_id", accountId)
    .order("updated_at", { ascending: false });
  if (error) throw error;
  const forms = (data ?? []) as FormListItem[];
  setCachedForms(accountId, forms);
  return forms;
}

export async function prefetchForms(accountId: string) {
  if (cache.has(accountId)) return;
  await fetchForms(accountId);
}
