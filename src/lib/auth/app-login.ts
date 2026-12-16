/**
 * The Android app runs on Chrome and shares its session, so it would open
 * already signed in with whoever uses the CRM in the browser. This cookie
 * says who signed in through the app's own login screen; until it matches
 * the current user, the app shows the login.
 */
export const APP_LOGIN_COOKIE = "crm_app_login";
export const APP_LOGIN_MAX_AGE = 60 * 60 * 24 * 365;
const APP_REFERRER = "android-app://br.com.malybo.crm";

/** True when the page was opened by the app's icon. */
export function isAppLaunch(referrer: string | null | undefined, params: URLSearchParams): boolean {
  return !!referrer?.startsWith(APP_REFERRER) || params.get("app") === "1";
}

export function rememberAppLogin(userId: string) {
  document.cookie = `${APP_LOGIN_COOKIE}=${userId}; path=/; max-age=${APP_LOGIN_MAX_AGE}; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
}

export function forgetAppLogin() {
  document.cookie = `${APP_LOGIN_COOKIE}=; path=/; max-age=0; samesite=lax`;
}

export function appLoginIs(userId: string): boolean {
  return document.cookie.split("; ").includes(`${APP_LOGIN_COOKIE}=${userId}`);
}
