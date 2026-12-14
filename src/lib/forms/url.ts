/** Public address of a form: the CRM's own domain plus the form's name. */
export function publicFormUrl(slug: string): string {
  const base =
    typeof window !== "undefined"
      ? window.location.origin
      : process.env.NEXT_PUBLIC_APP_URL || "https://crm.malybo.com.br";
  return `${base.replace(/\/$/, "")}/${slug}`;
}
