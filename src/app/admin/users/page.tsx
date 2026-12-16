"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { LoaderCircle, RefreshCw, ShieldAlert, Unlink, Users } from "lucide-react";
import { MetricCard } from "@/components/dashboard/metric-card";
import { useAdminAccess } from "@/components/admin/admin-access";
import { Collaborators } from "@/components/admin/collaborators";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { UserAvatar } from "@/components/admin/user-avatar";

interface PlatformUser {
  id: string;
  email: string | null;
  full_name: string | null;
  photo_url: string | null;
  account_id: string | null;
  account_name: string | null;
  account_role: string | null;
  created_at: string;
  last_sign_in_at: string | null;
  email_confirmed: boolean;
  access_status: "enabled" | "suspended";
  profile_status: "pending" | "approved" | "denied" | "suspended";
}

const PAGE_SIZE = 50;

function formatDate(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("pt-BR");
}

const ROLE_LABELS: Record<string, string> = {
  owner: "Dono",
  admin: "Administrador",
  agent: "Atendente",
  viewer: "Visualizador",
};

export default function PlatformUsersPage() {
  const t = useTranslations("PlatformAdmin");
  const router = useRouter();
  const { isOwner } = useAdminAccess();
  const [users, setUsers] = useState<PlatformUser[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setDenied(false);
    setFailed(false);
    try {
      const response = await fetch(`/api/platform-admin/users?page=${page}`, {
        cache: "no-store",
      });
      if (response.status === 401 || response.status === 403) {
        setDenied(true);
        return;
      }
      if (!response.ok) {
        setFailed(true);
        return;
      }
      const data = (await response.json()) as {
        users: PlatformUser[];
        hasMore: boolean;
      };
      setUsers(data.users);
      setHasMore(data.hasMore);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const unlinkedCount = users.filter((user) => !user.account_id).length;
  const normalizedQuery = query.trim().toLowerCase();
  const visibleUsers = users.filter((user) => {
    if (!normalizedQuery) return true;
    return [user.email, user.full_name, user.account_name, user.account_role]
      .some((value) => value?.toLowerCase().includes(normalizedQuery));
  });

  return (
    <div>
      {isOwner && <Collaborators />}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
          <h2 className="text-lg font-semibold">{t("usersPage")}</h2>
          <Button
            type="button"
            variant="outline"
            onClick={() => void loadUsers()}
            disabled={loading}
            aria-label={t("refresh")}
            title={t("refresh")}
          >
            {loading ? <LoaderCircle className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
            <span>{t("refresh")}</span>
          </Button>
        </div>
        <label className="mb-4 block max-w-md">
          <span className="sr-only">Buscar usuário</span>
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar por nome, e-mail ou conta"
            className="h-10 bg-card"
          />
        </label>
        <div className="mb-4 grid grid-cols-2 gap-4">
          <MetricCard title={t("usersPage")} value={loading ? "…" : String(users.length)} icon={Users} />
          <MetricCard title={t("unlinkedCount")} value={loading ? "…" : String(unlinkedCount)} icon={Unlink} tone="amber" />
        </div>

        {denied ? (
          <div className="flex min-h-64 flex-col items-center justify-center gap-3 text-center">
            <ShieldAlert className="size-8 text-amber-500" />
            <p className="max-w-md text-sm text-muted-foreground">{t("accessDenied")}</p>
          </div>
        ) : failed ? (
          <div className="flex min-h-64 items-center justify-center text-sm text-destructive">{t("loadFailed")}</div>
        ) : loading ? (
          <div className="flex min-h-64 items-center justify-center text-sm text-muted-foreground">
            <LoaderCircle className="mr-2 size-4 animate-spin" />{t("loading")}
          </div>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {visibleUsers.map((user) => {
                const name = user.full_name || user.email || "Usuário";
                const href = isOwner && user.account_id
                  ? `/admin/accounts/${user.account_id}?user=${user.id}`
                  : `/admin/users/${user.id}`;
                return (
                  <article
                    key={user.id}
                    className="dash-panel p-5 text-center"
                  >
                    <UserAvatar name={name} src={user.photo_url} size={72} />
                    <p className="mt-3 truncate text-base font-semibold text-foreground">{name}</p>
                    <p className="truncate text-sm text-muted-foreground">{user.email ?? "Sem e-mail"}</p>
                    <p className="mt-1 truncate text-xs text-muted-foreground">{user.account_name ?? "Sem conta"}</p>
                    <span className="mt-3 inline-flex rounded-full bg-muted px-3 py-1 text-xs font-medium text-foreground">
                      {user.account_role ? ROLE_LABELS[user.account_role] ?? user.account_role : "Sem papel"}
                    </span>
                    <p className="mt-3 text-xs text-muted-foreground">Último acesso {formatDate(user.last_sign_in_at)}</p>
                    <Button
                      type="button"
                      className="mt-4"
                      data-warm-href={href}
                      onClick={() => router.push(href)}
                    >
                      Abrir
                    </Button>
                  </article>
                );
              })}
            </div>

            <footer className="flex items-center justify-between border-t border-border py-4">
              <span className="text-xs text-muted-foreground">{t("page", { page })} · {PAGE_SIZE} por página</span>
              <div className="flex gap-2">
                <Button type="button" variant="outline" disabled={loading || page === 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>{t("previous")}</Button>
                <Button type="button" variant="outline" disabled={loading || !hasMore} onClick={() => setPage((current) => current + 1)}>{t("next")}</Button>
              </div>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
