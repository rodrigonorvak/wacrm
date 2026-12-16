/**
 * Hover prefetch for every screen of the CRM, without touching each screen.
 *
 * 1. Learn: while a screen opens, the read requests it makes (database
 *    selects and GET /api calls) are remembered for that address.
 * 2. Warm: hovering a link to that address replays those reads early.
 * 3. Serve: when the screen opens and asks for the same thing, it gets the
 *    answer that is already here (or already on the way) instead of waiting.
 *
 * Safety: only reads are replayed; any write (POST/PATCH/DELETE…) clears
 * every warm answer; each warm answer is used once and lasts a few seconds,
 * so polling screens and later reloads always go to the network.
 */

type Entry = {
  at: number;
  status: number;
  statusText: string;
  headers: [string, string][];
  body: ArrayBuffer | null;
};

type Recipe = { url: string; method: "GET" | "HEAD"; headers: Record<string, string> };

const WARM_TTL_MS = 12_000;
const LEARN_WINDOW_MS = 6_000;
const MAX_RECIPES = 16;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const STORAGE_KEY = "crm:warm-routes:v1";
/** Request headers that change the answer of a database read. */
const KEY_HEADERS = ["range", "range-unit", "prefer", "accept", "accept-profile"];
/** Writes that never change what a screen shows (presence heartbeat). */
const WRITE_IGNORE = /\/rest\/v1\/rpc\/touch_presence/;
/** GET routes that do something besides reading: never replay them. */
const API_DENY = /unsubscribe|track|open|callback|oauth|logout|export|download|media|webhook|\/auth\/|stream|events/i;

const warm = new Map<string, Entry>();
const inflight = new Map<string, Promise<Entry | null>>();
let learned: Record<string, Recipe[]> = {};
let visitKey = "";
let visitStartedAt = 0;
let visitRecipes = new Map<string, Recipe>();
let original: typeof fetch | null = null;
let supabaseRest = "";

function routeKey(href: string): string {
  try {
    const url = new URL(href, window.location.origin);
    const params = [...url.searchParams.entries()].sort(([a], [b]) => a.localeCompare(b));
    const search = new URLSearchParams(params).toString();
    return url.pathname.replace(/\/$/, "") + (search ? `?${search}` : "") || "/";
  } catch {
    return href;
  }
}

function loadLearned() {
  try {
    learned = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") ?? {};
  } catch {
    learned = {};
  }
}

let saveTimer: number | undefined;
function saveLearned() {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    try {
      // Keep the store small: the 60 most recent addresses.
      const keys = Object.keys(learned);
      if (keys.length > 60) for (const key of keys.slice(0, keys.length - 60)) delete learned[key];
      localStorage.setItem(STORAGE_KEY, JSON.stringify(learned));
    } catch {
      // Storage full or blocked: warming still works for this tab.
    }
  }, 500);
}

function requestParts(input: RequestInfo | URL, init?: RequestInit) {
  const request = input instanceof Request ? input : null;
  const url = request ? request.url : input instanceof URL ? input.href : String(input);
  const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
  const headers = new Headers(init?.headers ?? request?.headers ?? undefined);
  return { url, method, headers };
}

/** Which reads we warm: database selects and the CRM's own GET routes. */
function isWarmable(url: string): boolean {
  if (supabaseRest && url.startsWith(supabaseRest)) return true;
  try {
    const parsed = new URL(url, window.location.origin);
    return parsed.origin === window.location.origin &&
      parsed.pathname.startsWith("/api/") &&
      !API_DENY.test(parsed.pathname) &&
      // "Atualizar" goes to Meta again: only on a real click.
      !parsed.searchParams.has("refresh");
  } catch {
    return false;
  }
}

function isOurs(url: string): boolean {
  if (supabaseRest && url.startsWith(supabaseRest.replace(/\/rest\/v1\/$/, ""))) return true;
  try {
    return new URL(url, window.location.origin).origin === window.location.origin;
  } catch {
    return false;
  }
}

function cacheKey(method: string, url: string, headers: Headers): string {
  const absolute = new URL(url, window.location.origin).href;
  return [method, absolute, ...KEY_HEADERS.map((name) => headers.get(name) ?? "")].join("|");
}

function toResponse(entry: Entry): Response {
  return new Response(entry.body ? entry.body.slice(0) : null, {
    status: entry.status,
    statusText: entry.statusText,
    headers: entry.headers,
  });
}

async function toEntry(response: Response): Promise<Entry | null> {
  if (!response.ok) return null;
  const length = Number(response.headers.get("content-length") ?? 0);
  if (length > MAX_BODY_BYTES) return null;
  const body = await response.arrayBuffer();
  if (body.byteLength > MAX_BODY_BYTES) return null;
  return {
    at: Date.now(),
    status: response.status,
    statusText: response.statusText,
    headers: [...response.headers.entries()],
    body,
  };
}

function learn(method: "GET" | "HEAD", url: string, headers: Headers) {
  const key = routeKey(window.location.pathname + window.location.search);
  const now = Date.now();
  if (key !== visitKey) {
    visitKey = key;
    visitStartedAt = now;
    visitRecipes = new Map();
  }
  if (now - visitStartedAt > LEARN_WINDOW_MS || visitRecipes.size >= MAX_RECIPES) return;
  const kept: Record<string, string> = {};
  for (const name of KEY_HEADERS) {
    const value = headers.get(name);
    if (value) kept[name] = value;
  }
  const absolute = new URL(url, window.location.origin).href;
  visitRecipes.set(`${method} ${absolute}`, { url: absolute, method, headers: kept });
  learned[key] = [...visitRecipes.values()];
  saveLearned();
}

function clearWarm() {
  warm.clear();
  inflight.clear();
}

export function installWarmFetch() {
  if (typeof window === "undefined" || original) return;
  original = window.fetch.bind(window);
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  supabaseRest = base ? `${base.replace(/\/$/, "")}/rest/v1/` : "";
  loadLearned();

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const fetcher = original!;
    let parts: ReturnType<typeof requestParts>;
    try {
      parts = requestParts(input, init);
    } catch {
      return fetcher(input, init);
    }
    const { url, method, headers } = parts;

    if (method !== "GET" && method !== "HEAD") {
      // A write: anything warmed before it may be outdated now.
      if (isOurs(url) && !WRITE_IGNORE.test(url)) clearWarm();
      return fetcher(input, init);
    }
    if (!isWarmable(url)) return fetcher(input, init);

    learn(method, url, headers);
    const key = cacheKey(method, url, headers);
    const ready = warm.get(key);
    if (ready) {
      warm.delete(key);
      if (Date.now() - ready.at < WARM_TTL_MS) return toResponse(ready);
    }
    const pending = inflight.get(key);
    if (pending) {
      inflight.delete(key);
      const entry = await pending.catch(() => null);
      warm.delete(key);
      if (entry) return toResponse(entry);
    }
    return fetcher(input, init);
  };
}

async function freshAuthHeaders(): Promise<Record<string, string>> {
  const { createClient } = await import("@/lib/supabase/client");
  const { data } = await createClient().auth.getSession();
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
  const token = data.session?.access_token ?? anon;
  return { apikey: anon, Authorization: `Bearer ${token}` };
}

const lastWarm = new Map<string, number>();

/** Replays the reads a screen made last time, so it opens ready. */
export async function warmRoute(href: string) {
  if (typeof window === "undefined" || !original) return;
  const key = routeKey(href);
  if (key === routeKey(window.location.pathname + window.location.search)) return;
  const recipes = learned[key];
  if (!recipes?.length) return;
  const last = lastWarm.get(key) ?? 0;
  if (Date.now() - last < WARM_TTL_MS - 2_000) return;
  lastWarm.set(key, Date.now());

  const needsAuth = recipes.some((r) => supabaseRest && r.url.startsWith(supabaseRest));
  const auth = needsAuth ? await freshAuthHeaders().catch(() => null) : null;

  for (const recipe of recipes) {
    const isDb = supabaseRest && recipe.url.startsWith(supabaseRest);
    if (isDb && !auth) continue;
    const headers = new Headers(recipe.headers);
    if (isDb && auth) for (const [name, value] of Object.entries(auth)) headers.set(name, value);
    const entryKey = cacheKey(recipe.method, recipe.url, headers);
    if (warm.has(entryKey) || inflight.has(entryKey)) continue;
    const promise = original(recipe.url, {
      method: recipe.method,
      headers,
      credentials: isDb ? "omit" : "same-origin",
    })
      .then(toEntry)
      .then((entry) => {
        if (inflight.get(entryKey) === promise) {
          inflight.delete(entryKey);
          if (entry) warm.set(entryKey, entry);
        }
        return entry;
      })
      .catch(() => {
        inflight.delete(entryKey);
        return null;
      });
    inflight.set(entryKey, promise);
  }
}

export function forgetWarmRoutes() {
  learned = {};
  clearWarm();
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

if (typeof window !== "undefined") installWarmFetch();
