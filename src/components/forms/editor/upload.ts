"use client";

import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";

const MAX_BYTES = 5 * 1024 * 1024;

/** Uploads an image for a form (logo, background, question media). */
export async function uploadFormImage(accountId: string, formId: string, file: File): Promise<string | null> {
  if (!file.type.startsWith("image/")) {
    toast.error("Envie um arquivo de imagem");
    return null;
  }
  if (file.size > MAX_BYTES) {
    toast.error("A imagem deve ter até 5 MB");
    return null;
  }
  const ext = (file.name.split(".").pop() || "png").toLowerCase().replace(/[^a-z0-9]/g, "");
  const path = `${accountId}/${formId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const supabase = createClient();
  const { error } = await supabase.storage.from("form-media").upload(path, file, {
    cacheControl: "31536000",
    upsert: false,
    contentType: file.type,
  });
  if (error) {
    toast.error("Não foi possível enviar a imagem");
    return null;
  }
  return supabase.storage.from("form-media").getPublicUrl(path).data.publicUrl;
}
