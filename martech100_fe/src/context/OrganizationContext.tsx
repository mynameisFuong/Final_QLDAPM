"use client";

import type { ReactNode } from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useAuth } from "@/context/AuthContext";
import { listMyOrganizations, type OrganizationSummary } from "@/services/organizationsService";

const ACTIVE_ORG_STORAGE_KEY = "martech100:activeOrgId";

type OrganizationContextValue = {
  /** Every organization the current user belongs to. */
  organizations: OrganizationSummary[];
  /** The organization every org-scoped page should act on — null while loading or if the user belongs to none. */
  activeOrg: OrganizationSummary | null;
  /** Switches the active organization; persisted so it survives a reload. */
  setActiveOrgId: (orgId: string) => void;
  loading: boolean;
  /** Re-fetches the list — call after creating, joining, or leaving an organization. */
  refresh: () => Promise<void>;
};

const OrganizationContext = createContext<OrganizationContextValue | null>(null);

export function useOrganization() {
  const context = useContext(OrganizationContext);
  if (!context) {
    throw new Error("useOrganization phải được dùng bên trong OrganizationProvider.");
  }
  return context;
}

export function OrganizationProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuth();
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [activeOrgId, setActiveOrgIdState] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!isAuthenticated) {
      setOrganizations([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const result = await listMyOrganizations();
      setOrganizations(result);
      setActiveOrgIdState((current) => {
        if (current && result.some((entry) => entry.organization.id === current)) {
          return current;
        }
        const stored =
          typeof window !== "undefined" ? window.localStorage.getItem(ACTIVE_ORG_STORAGE_KEY) : null;
        const fromStorage = stored ? result.find((entry) => entry.organization.id === stored) : undefined;
        return (fromStorage ?? result[0])?.organization.id ?? null;
      });
    } catch {
      setOrganizations([]);
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial load reacts to auth state, not a render-time computation
    void refresh();
  }, [refresh]);

  const setActiveOrgId = useCallback((orgId: string) => {
    setActiveOrgIdState(orgId);
    try {
      window.localStorage.setItem(ACTIVE_ORG_STORAGE_KEY, orgId);
      if (window.sessionStorage.getItem("martech:channel")) {
        window.sessionStorage.removeItem("martech:channel");
        window.location.replace(window.location.pathname);
      }
    } catch {
      // Best-effort — the selection just won't survive a reload.
    }
  }, []);

  const activeOrg = useMemo(
    () => organizations.find((entry) => entry.organization.id === activeOrgId) ?? null,
    [organizations, activeOrgId],
  );

  const value = useMemo<OrganizationContextValue>(
    () => ({ organizations, activeOrg, setActiveOrgId, loading, refresh }),
    [organizations, activeOrg, setActiveOrgId, loading, refresh],
  );

  return <OrganizationContext.Provider value={value}>{children}</OrganizationContext.Provider>;
}
