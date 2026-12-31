/**
 * Central Malybo (crm.malybo.com.br/central): the management system, apart
 * from the CRM. It has its own login: being signed in to the CRM is not
 * enough. Signing in through /central/login stamps these cookies with the
 * user id; the Central only opens while they match the current user.
 *
 * The master admin (platform_admins.role = 'super_admin') and the active
 * collaborators get in; clients and every other login are refused. What a
 * collaborator sees inside is limited by the areas granted to them.
 */
export const CENTRAL_LOGIN_COOKIE = "malybo_central";
/** Same, for the "Malybo Gestão" Android app, which shares Chrome's session. */
export const CENTRAL_APP_LOGIN_COOKIE = "malybo_central_app";
export const CENTRAL_LOGIN_MAX_AGE = 60 * 60 * 24 * 365;
export const CENTRAL_APP_PACKAGE = "br.com.malybo.gestao";
const CENTRAL_APP_REFERRER = `android-app://${CENTRAL_APP_PACKAGE}`;

export const CENTRAL_DENIED_MESSAGE =
  "Acesso restrito. A Central Malybo é exclusiva da equipe da Malybo.";

/** The master admin and active collaborators. */
export function canEnterCentral(admin: { role?: string | null; active?: boolean | null } | null | undefined): boolean {
  return !!admin && admin.active === true && (admin.role === "super_admin" || admin.role === "collaborator");
}

/** True when the page was opened by the Malybo Gestão app's icon. */
export function isCentralAppLaunch(referrer: string | null | undefined, params: URLSearchParams): boolean {
  return !!referrer?.startsWith(CENTRAL_APP_REFERRER) || params.get("app") === "1";
}

/** /central and its pages, but not its login. */
export function isCentralPanelPath(pathname: string): boolean {
  return (pathname === "/central" || pathname.startsWith("/central/")) && !isCentralLoginPath(pathname);
}

export function isCentralLoginPath(pathname: string): boolean {
  return pathname === "/central/login" || pathname === "/central/login/";
}
