"use client";

import { createContext, useContext } from "react";
import { canUseArea, type PlatformArea } from "@/lib/platform-areas";

export interface AdminAccess {
  isOwner: boolean;
  areas: PlatformArea[];
  /** Also has a CRM to go back to. */
  hasAccount: boolean;
}

const AdminAccessContext = createContext<AdminAccess>({ isOwner: false, areas: [], hasAccount: false });

export const AdminAccessProvider = AdminAccessContext.Provider;

/** Only decides what to show: every route checks the permission again. */
export function useAdminAccess() {
  const access = useContext(AdminAccessContext);
  return {
    ...access,
    can: (area: PlatformArea) =>
      canUseArea({ role: access.isOwner ? "super_admin" : "collaborator", areas: access.areas }, area),
  };
}
