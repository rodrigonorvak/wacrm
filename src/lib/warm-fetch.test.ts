import { beforeEach, describe, expect, it, vi } from "vitest";

const DB = "https://db.example.co";
vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", DB);
vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: "tok" } } }) } }),
}));

// Minimal browser surface for warm-fetch (the suite runs in node).
const loc = { origin: "https://crm.example", pathname: "/", search: "" };
const store = new Map<string, string>();
const g = globalThis as unknown as Record<string, unknown>;
g.window = globalThis;
g.location = loc;
g.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
};
function go(path: string) {
  const url = new URL(path, loc.origin);
  loc.pathname = url.pathname;
  loc.search = url.search;
}

let calls: string[] = [];
const network = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = input instanceof Request ? input.url : String(input);
  calls.push(`${(init?.method ?? "GET").toUpperCase()} ${url}`);
  await new Promise((r) => setTimeout(r, 5));
  return new Response(JSON.stringify({ n: calls.length }), { status: 200, headers: { "content-type": "application/json" } });
});

async function load() {
  vi.resetModules();
  globalThis.fetch = network as unknown as typeof fetch;
  return import("./warm-fetch");
}

beforeEach(() => {
  calls = [];
  localStorage.clear();
  go("/settings?tab=overview");
});

describe("warm-fetch", () => {
  it("learns a screen's reads and serves them warm after a hover", async () => {
    const mod = await load();
    go("/settings?tab=profile");
    await fetch(`${DB}/rest/v1/profiles?select=*`);
    await fetch("/api/platform-admin/me");
    go("/settings?tab=overview");
    calls = [];

    await mod.warmRoute("/settings?tab=profile");
    await new Promise((r) => setTimeout(r, 30));
    expect(calls).toHaveLength(2);

    go("/settings?tab=profile");
    const res = await fetch(`${DB}/rest/v1/profiles?select=*`);
    const api = await fetch("/api/platform-admin/me");
    expect(calls).toHaveLength(2); // served from the warm copies
    expect(await res.json()).toHaveProperty("n");
    expect(api.ok).toBe(true);

    // A warm copy is used once: the next read goes to the network.
    await fetch(`${DB}/rest/v1/profiles?select=*`);
    expect(calls).toHaveLength(3);
  });

  it("drops warm copies after a write", async () => {
    const mod = await load();
    go("/contacts");
    await fetch(`${DB}/rest/v1/contacts?select=*`);
    go("/inbox");
    calls = [];
    await mod.warmRoute("/contacts");
    await new Promise((r) => setTimeout(r, 30));
    await fetch(`${DB}/rest/v1/contacts`, { method: "PATCH", body: "{}" });
    go("/contacts");
    await fetch(`${DB}/rest/v1/contacts?select=*`);
    expect(calls.filter((c) => c.startsWith("GET"))).toHaveLength(2);
  });

  it("does not replay a forced refresh", async () => {
    const mod = await load();
    go("/central/anuncios");
    await fetch("/api/platform-admin/ads/report?level=account&refresh=1");
    go("/central");
    calls = [];
    await mod.warmRoute("/central/anuncios");
    expect(calls).toEqual([]);
  });

  it("never touches other hosts or writes", async () => {
    await load();
    await fetch("https://graph.facebook.com/x");
    await fetch("/api/forms/a/submit", { method: "POST", body: "{}" });
    expect(calls).toEqual(["GET https://graph.facebook.com/x", "POST /api/forms/a/submit"]);
  });
});
