import React from "react";
import { QueryClient, QueryClientProvider, QueryCache } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  formatRateLimitMessage,
  isMaintenanceError,
  isRateLimitError,
  RATE_LIMIT_TOAST_ID,
  shouldRetryQuery,
} from "@/lib/api";

// eslint-disable-next-line react-refresh/only-export-components
export const createQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 0,
        refetchOnMount: true,
        refetchOnWindowFocus: false,
        retry: shouldRetryQuery,
      },
    },
    queryCache: new QueryCache({
      onError: (error, query) => {
        // Allow individual queries to opt out of the global toast via
        // `meta: { silentError: true }` in their useQuery options.
        if (query.meta?.silentError) return;
        // A closed platform is not a data error: the maintenance screen already
        // explains it, and one toast per failed query would bury the page.
        if (isMaintenanceError(error)) return;
        if (isRateLimitError(error)) {
          toast.error(formatRateLimitMessage(error), { id: RATE_LIMIT_TOAST_ID });
          return;
        }
        toast.error("Failed to load data");
      },
    }),
  });

const queryClient = createQueryClient();

export const QueryProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);
