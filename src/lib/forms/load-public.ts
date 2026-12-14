import "server-only";
import { cache } from "react";
import { supabaseAdmin } from "@/lib/flows/admin-client";
import { RESERVED_FORM_SLUGS } from "./slug";
import type { FormField, FormSettings, FormTheme } from "./types";

export type PublicForm = {
  slug: string;
  title: string;
  fields: FormField[];
  theme: Partial<FormTheme>;
  settings: FormSettings;
};

/** Published version of a form, as anyone on the internet may see it. */
export const loadPublicForm = cache(async (slug: string): Promise<PublicForm | null> => {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || RESERVED_FORM_SLUGS.has(slug)) return null;
  const { data } = await supabaseAdmin()
    .from("forms")
    .select("slug, title, status, published_fields, theme, settings")
    .eq("slug", slug)
    .maybeSingle();
  if (!data || data.status !== "published" || !data.published_fields) return null;
  const settings = (data.settings ?? {}) as FormSettings;
  return {
    slug: data.slug as string,
    title: data.title as string,
    fields: data.published_fields as FormField[],
    theme: (data.theme ?? {}) as Partial<FormTheme>,
    // Only what the page needs; nothing internal leaves the server.
    settings: {
      closed: settings.closed,
      closedMessage: settings.closedMessage,
      showProgress: settings.showProgress,
      hideBranding: settings.hideBranding,
      metaMode: settings.metaMode,
      pixelId: settings.pixelId,
      shareTitle: settings.shareTitle,
      shareDescription: settings.shareDescription,
      shareImage: settings.shareImage,
    },
  };
});
