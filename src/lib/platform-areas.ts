/** Areas of the master panel. The database accepts only these keys (migration 105). */
export const PLATFORM_AREAS = [
  { key: "results", label: "Resultados", href: "/admin" },
  { key: "ads", label: "Anúncios", href: "/admin/anuncios" },
  { key: "users", label: "Usuários", href: "/admin/users" },
  { key: "scripts", label: "Scripts", href: "/admin/scripts" },
  { key: "notifications", label: "Avisos", href: "/admin/notifications" },
  { key: "requests", label: "Pedidos", href: "/admin/requests" },
  { key: "flows", label: "Fluxos", href: "/admin/fluxos" },
] as const;

export type PlatformArea = (typeof PLATFORM_AREAS)[number]["key"];

export function isPlatformArea(value: unknown): value is PlatformArea {
  return PLATFORM_AREAS.some((area) => area.key === value);
}

/** A collaborator without areas would sign in to nothing. */
export function parseAreas(value: unknown): PlatformArea[] | null {
  if (!Array.isArray(value) || value.length === 0 || !value.every(isPlatformArea)) return null;
  return PLATFORM_AREAS.map((area) => area.key).filter((key) => value.includes(key));
}

/** The owner has every area; anyone else only what was released. */
export function canUseArea(
  admin: { role: string; areas?: readonly string[] | null },
  ...areas: PlatformArea[]
): boolean {
  if (admin.role === "super_admin") return true;
  return admin.role === "collaborator" && areas.some((area) => admin.areas?.includes(area) === true);
}

export function areaOfPath(pathname: string): PlatformArea {
  const inside = PLATFORM_AREAS.find(
    (area) => area.href !== "/admin" && (pathname === area.href || pathname.startsWith(`${area.href}/`)),
  );
  return inside?.key ?? "results";
}

export function jobOf(areas: readonly string[]): "Gestor de tráfego" | "Personalizado" {
  return areas.length === 1 && areas[0] === "ads" ? "Gestor de tráfego" : "Personalizado";
}
