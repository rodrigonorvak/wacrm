import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PublicForm } from "@/components/forms/public-form";
import { loadPublicForm } from "@/lib/forms/load-public";

/** Same form for embedding in another site (iframe). */
type Props = { params: Promise<{ formSlug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { formSlug } = await params;
  const form = await loadPublicForm(formSlug);
  return { title: { absolute: form?.title ?? "Formulário" } };
}

export default async function EmbeddedFormPage({ params }: Props) {
  const { formSlug } = await params;
  const form = await loadPublicForm(formSlug);
  if (!form) notFound();
  return <PublicForm form={form} />;
}
