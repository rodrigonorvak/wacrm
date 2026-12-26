import Link from "next/link";

export const LEGAL_EMAIL = "rodrigodelima.gestor@gmail.com";
const linkClass = "font-medium text-primary underline underline-offset-4";

const PAGES = [
  { href: "/politica-de-privacidade", label: "Política de Privacidade" },
  { href: "/politica-de-servico", label: "Termos de Serviço" },
  { href: "/exclusao-de-dados", label: "Exclusão de dados" },
];

export function LegalEmail() {
  return (
    <a className={linkClass} href={`mailto:${LEGAL_EMAIL}`}>
      {LEGAL_EMAIL}
    </a>
  );
}

export function LegalLink({ href, children }: Readonly<{ href: string; children: React.ReactNode }>) {
  return (
    <Link href={href} className={linkClass}>
      {children}
    </Link>
  );
}

export function LegalSection({ title, children }: Readonly<{ title: string; children: React.ReactNode }>) {
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">{title}</h2>
      <div className="space-y-3 text-sm leading-7 text-muted-foreground sm:text-base">{children}</div>
    </section>
  );
}

/** Frame of the public pages about privacy, terms and data deletion. */
export function LegalPage({
  title,
  path,
  updated,
  children,
}: Readonly<{ title: string; path: string; updated?: string; children: React.ReactNode }>) {
  return (
    <main className="min-h-screen bg-background px-4 py-10 sm:px-6 sm:py-16">
      <article className="mx-auto max-w-3xl rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-10">
        <header className="border-b border-border pb-8">
          <p className="text-sm font-semibold text-primary">CRM Malybo</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-foreground sm:text-4xl">{title}</h1>
          {updated && (
            <p className="mt-4 text-sm leading-6 text-muted-foreground">Última atualização: {updated}</p>
          )}
        </header>
        <div className="mt-8 space-y-10">{children}</div>
        <footer className="mt-10 flex flex-wrap gap-x-6 gap-y-2 border-t border-border pt-6 text-sm">
          {PAGES.filter((page) => page.href !== path).map((page) => (
            <LegalLink key={page.href} href={page.href}>
              {page.label}
            </LegalLink>
          ))}
        </footer>
      </article>
    </main>
  );
}
