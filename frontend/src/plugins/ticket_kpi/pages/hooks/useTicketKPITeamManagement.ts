import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { RowSelectionState } from "@tanstack/react-table";
import { ticketKPIService } from "../../services/ticketKPIService";
import { toast } from "sonner";
import { extractApiErrorMessage } from "@/lib/apiFormError";
import type { TicketImportBatch } from "../../types/ticketKPI";

export interface BatchRow extends TicketImportBatch {
  user_name?: string;
}

export type ReviewStatusFilter = "all" | "pending" | "reviewed";

export const useTicketKPITeamManagement = (isTeamLeader: boolean) => {
  const qc = useQueryClient();
  const [selectedMonth, setSelectedMonth] = useState("");
  const [reviewStatus, setReviewStatus] = useState<ReviewStatusFilter>("all");
  const [search, setSearch] = useState("");
  const [batchToDelete, setBatchToDelete] = useState<TicketImportBatch | null>(null);
  // Keyed by batch id (DataTable's getRowId), not row index — the id is the
  // only thing stable across sorting, search, and pagination.
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const changeMonth = (month: string) => {
    setSelectedMonth(month === "all" ? "" : month);
    setRowSelection({});
  };
  const changeReviewStatus = (status: ReviewStatusFilter) => {
    setReviewStatus(status);
    setRowSelection({});
  };
  const changeSearch = (value: string) => {
    setSearch(value);
    setRowSelection({});
  };

  const { data: batches, isLoading } = useQuery({
    queryKey: ["ticket_kpi", "team_batches", selectedMonth || "all"],
    queryFn: () => ticketKPIService.getTeamBatches(selectedMonth || undefined),
    enabled: isTeamLeader,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => ticketKPIService.deleteTeamBatch(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["ticket_kpi", "team_batches"] });
      qc.invalidateQueries({ queryKey: ["ticket_kpi", "team_summary"] });
      qc.invalidateQueries({ queryKey: ["ticket_kpi", "dashboard"] });
      toast.success("Upload deleted. The user can now re-upload.");
      setBatchToDelete(null);
    },
    onError: () => {
      toast.error("Failed to delete upload.");
    },
  });

  const bulkReviewMutation = useMutation({
    mutationFn: (batchIds: number[]) => ticketKPIService.bulkReviewBatches(batchIds),
    onSuccess: ({ data }) => {
      qc.invalidateQueries({ queryKey: ["ticket_kpi", "team_batches"] });
      setRowSelection({});
      if (data.skipped.length === 0) {
        toast.success(`Reviewed ${data.reviewed.length} import(s).`);
      } else {
        toast.warning(
          `Reviewed ${data.reviewed.length} import(s); skipped ${data.skipped.length} ` +
            `(${data.skipped[0].reason}${data.skipped.length > 1 ? "…" : ""}).`
        );
      }
    },
    onError: (error) => {
      toast.error(extractApiErrorMessage(error, "Failed to review the selected imports."));
    },
  });

  const reviewMutation = useMutation({
    mutationFn: (id: number) => ticketKPIService.reviewBatch(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["ticket_kpi", "team_batches"] });
      toast.success("Import reviewed.");
    },
    onError: (error) => {
      toast.error(extractApiErrorMessage(error, "Failed to review this import."));
      qc.invalidateQueries({ queryKey: ["ticket_kpi", "team_batches"] });
    },
  });

  const unreviewMutation = useMutation({
    mutationFn: (id: number) => ticketKPIService.unreviewBatch(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["ticket_kpi", "team_batches"] });
      toast.success("Review taken back. The import is open again.");
    },
    onError: (error) => {
      toast.error(extractApiErrorMessage(error, "Could not take the review back."));
      qc.invalidateQueries({ queryKey: ["ticket_kpi", "team_batches"] });
    },
  });

  const statusRows = useMemo(
    () =>
      (batches ?? [])
        .filter(
          (batch) => reviewStatus === "all" || batch.is_reviewed === (reviewStatus === "reviewed")
        )
        .map((batch) => ({ ...batch, user_name: batch.username || `User ${batch.user}` })),
    [batches, reviewStatus]
  );
  const rows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return query
      ? statusRows.filter((batch) => batch.user_name.toLowerCase().includes(query))
      : statusRows;
  }, [search, statusRows]);
  const selectedBatchIds = rows.filter((batch) => rowSelection[batch.id]).map((batch) => batch.id);

  const stats = useMemo(() => {
    const totalRecords = statusRows.reduce((sum, b) => sum + (b.record_count || 0), 0);
    const uniqueUsers = new Set(statusRows.map((b) => b.user)).size;
    const uniqueMonths = new Set(statusRows.map((b) => b.month)).size;
    return { totalRecords, uniqueUsers, uniqueMonths };
  }, [statusRows]);

  return {
    selectedMonth,
    changeMonth,
    reviewStatus,
    changeReviewStatus,
    search,
    changeSearch,
    batchToDelete,
    setBatchToDelete,
    rows,
    stats,
    isLoading,
    deleteMutation,
    rowSelection,
    setRowSelection,
    selectedBatchIds,
    bulkReviewMutation,
    reviewMutation,
    unreviewMutation,
  };
};
