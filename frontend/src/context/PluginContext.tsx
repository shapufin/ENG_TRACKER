import React, { createContext, useContext, useCallback, useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { pluginService, type PluginMetadata } from "@/services/pluginService";
import { useAuth } from "@/context/AuthContext";
import { FRESH_MS } from "@/lib/queryFreshness";

interface PluginContextType {
  activePlugins: PluginMetadata[];
  isLoading: boolean;
  getInjectedComponents: (
    slot: string
  ) => { pluginName: string; componentName: string; section?: string }[];
  refreshActivePlugins: () => Promise<void>;
}

const DEFAULT_PLUGIN_CONTEXT: PluginContextType = {
  activePlugins: [],
  isLoading: false,
  getInjectedComponents: () => [],
  refreshActivePlugins: async () => {},
};

const PluginContext = createContext<PluginContextType>(DEFAULT_PLUGIN_CONTEXT);

export const PluginProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, user, isLoading: authLoading } = useAuth();
  const enabled = isAuthenticated && !!user && !authLoading;

  const { data, isPending, error, refetch } = useQuery({
    queryKey: ["plugins", "active-metadata", user?.id ?? null],
    queryFn: () => pluginService.getActiveMetadata(),
    enabled,
    // Every other query in this app keeps refetchOnWindowFocus: false (the
    // QueryProvider default; see lib/queryOptions.ts and useDashboardData.ts)
    // to avoid refetch storms on tab-switch. This one is a deliberate exception:
    // the active plugin list drives the sidebar/admin-panel injection surface,
    // so enabling a plugin on the backend self-heals on refocus once FRESH_MS
    // (60s) old without burning requests on rapid alt-tabs.
    staleTime: FRESH_MS,
    refetchOnWindowFocus: true,
  });

  useEffect(() => {
    if (!error) return;
    console.error("Failed to fetch active plugins metadata:", error);
    const err = error as { response?: { status?: number }; message?: string };
    if (err?.response?.status === 401) {
      console.warn("Authentication required for plugin metadata - user may need to log in");
    } else if (err?.response?.status === 403) {
      console.warn("Permission denied for plugin metadata");
    } else {
      console.error("Unexpected error fetching plugin metadata:", err?.message);
    }
  }, [error]);

  const activePlugins = useMemo(() => data ?? [], [data]);
  const isLoading = authLoading || (enabled && isPending);

  const getInjectedComponents = useCallback(
    (slot: string) => {
      const components: { pluginName: string; componentName: string; section?: string }[] = [];
      activePlugins.forEach((plugin) => {
        plugin.injection_slots.forEach((injection) => {
          if (injection.slot === slot) {
            components.push({
              pluginName: plugin.name,
              componentName: injection.component,
              section: injection.section,
            });
          }
        });
      });
      return components;
    },
    [activePlugins]
  );

  const refreshActivePlugins = async () => {
    await refetch();
  };

  return (
    <PluginContext.Provider
      value={{ activePlugins, isLoading, getInjectedComponents, refreshActivePlugins }}
    >
      {children}
    </PluginContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const usePlugins = () => {
  const context = useContext(PluginContext);
  return context ?? DEFAULT_PLUGIN_CONTEXT;
};
