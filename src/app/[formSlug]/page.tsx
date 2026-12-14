import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PublicForm } from "@/components/forms/public-form";
import { loadPublicForm } from "@/lib/forms/load-public";

type Props = { params: Promise<{ formSlug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { formSlug } = await params;
  const form = await loadPublicForm(formSlug);
  if (!form) return { title: "Formulário não encontrado" };
  const title = form.settings.shareTitle || form.title;
  const description = form.settings.shareDescription || undefined;
  return {
    title: { absolute: title },
    description,
    openGraph: {
      title,
      description,
      images: form.settings.shareImage ? [form.settings.shareImage] : undefined,
    },
  };
}

export default async function PublicFormPage({ params }: Props) {
  const { formSlug } = await params;
  const form = await loadPublicForm(formSlug);
  if (!form) notFound();
  return <PublicForm form={form} />;
}
