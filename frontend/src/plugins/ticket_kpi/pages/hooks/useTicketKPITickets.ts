import { useState, useMemo, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { ticketKPIService } from "../../services/ticketKPIService";
import type { TicketQueryFilters } from "../../types/ticketKPI";

const DEFAULT_PAGE_SIZE = 25;
const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

export interface UseTicketKPITicketsArgs {
  /** Single month (YYYY-MM-DD). Mutually exclusive with `year`. */
  month?: string;
  /** Full year (YYYY). Mutually exclusive with `month`. */
  year?: number;
  userId?: number;
  enabled?: boolean;
}

/**
 * Server-side paginated + filtered query for a user's normalized ticket rows
 * for a given month OR year. Exposes filter state, the dynamic `available_fields`
 * and `filter_options` returned by the backend, and pagination controls.
 *
 * Query key includes every parameter that changes the result (month/year, userId,
 * page, page_size, and each filter field) per the project query-key rules.
 */
export const useTicketKPITickets = ({
  month,
  year,
  userId,
  enabled = true,
}: UseTicketKPITicketsArgs) => {
  const timeKey = month ?? (year ? "year-" + year : "none");
  const scopeKey = JSON.stringify([timeKey, userId]);
  const [pagination, setPagination] = useState({ scopeKey, page: 1 });
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [filters, setFilters] = useState<TicketQueryFilters>({});
  const [ordering, setOrdering] = useState<string>();
  if (pagination.scopeKey !== scopeKey) {
    setPagination({ scopeKey, page: 1 });
    setFilters({});
  }
  const page = pagination.scopeKey === scopeKey ? pagination.page : 1;
  const setPage = useCallback(
    (nextPage: number) => {
      setPagination({ scopeKey, page: nextPage });
    },
    [scopeKey]
  );

  const queryKey = useMemo(
    () => [
      "ticket_kpi",
      "tickets",
      timeKey,
      userId ?? "self",
      page,
      pageSize,
      filters.status ?? "",
      filters.priority ?? "",
      filters.category ?? "",
      filters.assignee ?? "",
      filters.requester ?? "",
      filters.search ?? "",
      filters.sla_breached === undefined ? "" : String(filters.sla_breached),
      filters.is_standby === undefined ? "" : String(filters.is_standby),
      JSON.stringify(filters.dynamicFields ?? {}),
      ordering ?? "",
    ],
    [timeKey, userId, page, pageSize, filters, ordering]
  );

  const { data, isLoading, isError, isFetching } = useQuery({
    queryKey,
    queryFn: () =>
      ticketKPIService.getTickets({
        month,
        year,
        user_id: userId,
        page,
        page_size: pageSize,
        filters,
        ordering,
      }),
    enabled: enabled && (!!month || !!year) && !!userId,
    placeholderData: (previous, query) =>
      query?.queryKey[2] === timeKey && query.queryKey[3] === (userId ?? "self")
        ? previous
        : undefined,
  });

  const updateFilter = useCallback(
    <K extends keyof TicketQueryFilters>(key: K, value: TicketQueryFilters[K]) => {
      setFilters((prev) => ({ ...prev, [key]: value }));
      setPage(1);
    },
    [setPage]
  );

  const updateDynamicField = useCallback(
    (field: string, value: string) => {
      setFilters((prev) => ({
        ...prev,
        dynamicFields: { ...prev.dynamicFields, [field]: value },
      }));
      setPage(1);
    },
    [setPage]
  );

  const resetFilters = useCallback(() => {
    setFilters({});
    setPage(1);
  }, [setPage]);

  /** Cycles one column: ascending, descending, then the server's default order. */
  const toggleSort = useCallback(
    (field: string) => {
      setOrdering((prev) =>
        prev === field ? `-${field}` : prev === `-${field}` ? undefined : field
      );
      setPage(1);
    },
    [setPage]
  );

  const availableFields = data?.available_fields ?? [];
  const filterOptions = data?.filter_options ?? {
    status: [],
    priority: [],
    category: [],
    assignee: [],
    requester: [],
  };
  const totalCount = data?.count ?? 0;
  const totalPages = data?.total_pages ?? 1;

  return {
    data,
    isLoading,
    isFetching,
    isError,
    page,
    pageSize,
    setPage,
    setPageSize: (size: number) => {
      setPageSize(size);
      setPage(1);
    },
    pageSizeOptions: PAGE_SIZE_OPTIONS,
    filters,
    updateFilter,
    updateDynamicField,
    resetFilters,
    ordering,
    setOrdering: (next: string | undefined) => {
      setOrdering(next);
      setPage(1);
    },
    /** Cycles one column: ascending, descending, then the server's default order. */
    toggleSort,
    availableFields,
    filterOptions,
    totalCount,
    totalPages,
  };
};
