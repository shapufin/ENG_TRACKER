import React from "react";
import { usePermissions } from "@/context/PermissionContext";
import { useAuth } from "@/context/AuthContext";
import { PageShell } from "@/components/layout/PageShell";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { Button } from "@/components/ui/button";
import { BulkActionBar } from "@/components/ui/BulkActionBar";
import { ShieldAlert, CheckCircle2 } from "lucide-react";
import { useTicketKPITeamManagement } from "./hooks/useTicketKPITeamManagement";
import { TicketKPITeamControls } from "../components/TicketKPITeamControls";
import { TicketKPITeamStats } from "../components/TicketKPITeamStats";
import { TicketKPITeamBatchesTable } from "../components/TicketKPITeamBatchesTable";
import { AutoMatchReview } from "../components/links/AutoMatchReview";
import { formatMonthLabel } from "@/lib/monthOptions";

export const TicketKPITeamManagementPage: React.FC = () => {
  const { isTeamLeader, isAdmin, isHR } = usePermissions();
  const { user } = useAuth();
  // Admins review every team's imports; a team leader only their own team's.
  const canOpen = isTeamLeader || isAdmin;
  const {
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
  } = useTicketKPITeamManagement(canOpen);

  if (!canOpen) {
    return (
      <PageShell title="Ticket Review">
        <EmptyState
          icon={ShieldAlert}
          title="You do not have team leader permissions."
          description="This module is reserved for assigned Team Leaders. Aggregate metrics are available in HR Reports."
          action={
            isAdmin || isHR ? (
              <Button variant="outline" size="sm" asChild>
                <a href="/hr/reports">Go to HR Reports</a>
              </Button>
            ) : undefined
          }
        />
      </PageShell>
    );
  }

  return (
    <PageShell
      title="Ticket Review"
      subtitle="Review and manage your team members' ticket imports."
    >
      <div className="space-y-6">
        <AutoMatchReview />
        <TicketKPITeamStats
          totalRecords={stats.totalRecords}
          uniqueUsers={stats.uniqueUsers}
          uniqueMonths={stats.uniqueMonths}
        />
        {selectedBatchIds.length > 0 && (
          <BulkActionBar
            selectedCount={selectedBatchIds.length}
            onClear={() => setRowSelection({})}
            entityName="imports"
            actions={[
              {
                label: bulkReviewMutation.isPending ? "Reviewing..." : "Review Selected",
                icon: CheckCircle2,
                onClick: () => bulkReviewMutation.mutate(selectedBatchIds),
                disabled: bulkReviewMutation.isPending,
              },
            ]}
          />
        )}
        <TicketKPITeamBatchesTable
          rows={rows}
          isLoading={isLoading}
          onDelete={setBatchToDelete}
          onReview={(b) => reviewMutation.mutate(b.id)}
          onUnreview={(b) => unreviewMutation.mutate(b.id)}
          // An admin takes back any review; a leader only their own (the server checks too).
          canUnreview={(b) => isAdmin || (b.reviewed_by != null && b.reviewed_by === user?.id)}
          rowSelection={rowSelection}
          rowSelectionDisabled={bulkReviewMutation.isPending}
          onRowSelectionChange={setRowSelection}
          toolbarActions={
            <TicketKPITeamControls
              selectedMonth={selectedMonth}
              onMonthChange={changeMonth}
              reviewStatus={reviewStatus}
              onReviewStatusChange={changeReviewStatus}
              search={search}
              onSearchChange={changeSearch}
            />
          }
        />
      </div>

      <ConfirmDialog
        open={!!batchToDelete}
        onOpenChange={(open) => !open && setBatchToDelete(null)}
        title="Delete Import"
        description={
          batchToDelete
            ? `Remove the import for ${batchToDelete.username || `User ${batchToDelete.user}`} for ${formatMonthLabel(batchToDelete.month)}? This will delete ${batchToDelete.record_count} records and allow the user to re-upload.`
            : ""
        }
        onConfirm={() => batchToDelete && deleteMutation.mutate(batchToDelete.id)}
        isConfirming={deleteMutation.isPending}
        confirmLabel="Delete"
        variant="destructive"
      />
    </PageShell>
  );
};
