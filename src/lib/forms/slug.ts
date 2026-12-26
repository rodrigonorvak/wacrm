/**
 * Public form address: crm.malybo.com.br/<slug>. Names used by CRM pages
 * are reserved so a form can never hide one of them.
 */
export const RESERVED_FORM_SLUGS = new Set([
  "account-denied", "account-pending", "account-status", "admin", "central", "agents", "api", "apple-icon",
  "auth", "automations", "broadcasts", "calendar", "change-password", "contacts", "dashboard",
  "email", "f", "favicon", "flows", "forgot-password", "forms", "icon", "inbox", "join", "login",
  "logout", "monitor", "more", "celular", "contrato", "convite", "notifications", "pipelines", "politica-de-privacidade", "politica-de-servico", "exclusao-de-dados",
  "reset-password", "robots", "settings", "signup", "sitemap", "static", "www", "crm", "malybo", "suporte", "help",
]);

export function slugify(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
}

export function slugProblem(slug: string): string | null {
  if (slug.length < 3) return "Use pelo menos 3 letras ou números.";
  if (slug.length > 60) return "Use no máximo 60 caracteres.";
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return "Use só letras minúsculas, números e hífen.";
  if (RESERVED_FORM_SLUGS.has(slug)) return "Esse endereço é usado pelo CRM. Escolha outro.";
  return null;
}
