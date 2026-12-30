import React, { useState } from "react";
import { useClosedYearLeave } from "@/hooks/useClosedYearLeave";
import { isOwnTakenLeave } from "@/lib/leaveRules";
import { useLeaveQueries } from "@/hooks/useLeaveQueries";
import { useAuth } from "@/context/AuthContext";
import { Plus, X } from "lucide-react";
import type { LeaveRequest } from "@/types";
import { RecordDetailModal } from "@/components/team/RecordDetailModal";
import { usePhoneRecordDetail } from "@/components/team/usePhoneRecordDetail";
import { usePermissions } from "@/context/PermissionContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DataTable } from "@/components/ui/DataTable";
import { GlassCard } from "@/components/ui/GlassCard";
import { FormDialog } from "@/components/ui/FormDialog";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { PageShell } from "@/components/layout/PageShell";
import { LoadingCard } from "@/components/ui/LoadingCard";
import { HoursLogExportButtons } from "@/pages/hours_logs/components/HoursLogExportButtons";
import { exportData } from "@/utils/exportUtils";
import { currentBusinessMonthKey } from "@/lib/date-format-utils";
import { useLeaveForm } from "./hooks/useLeaveForm";
import { getRemainingDays } from "./hooks/leaveBalanceUtils";
import { useLeaveColumns } from "./hooks/useLeaveColumns";
import { LeaveStatsCards } from "./components/LeaveStatsCards";
import { LeaveRequestForm } from "./components/LeaveRequestForm";
import { leaveTypeLabel } from "@/lib/export-leave-requests";

const LEAVE_CARD = {
  title: "request_type",
  hero: "days_requested",
  status: "status",
  meta: ["user_name", "start_date", "end_date"],
};

// fallow-ignore-next-line complexity
export const LeavePage: React.FC = () => {
  const { user } = useAuth();
  const { isAdmin, isHR, isTeamLeader } = usePermissions();
  const canApprove = isAdmin || isHR || isTeamLeader;
  const closedYearError = useClosedYearLeave();
  // The server refuses every edit in a closed year. "vacation" has no role exception there.
  const canEdit = (request: LeaveRequest) =>
    !isOwnTakenLeave(user, request) && !closedYearError("vacation", request.start_date);
  const canDelete = (request: LeaveRequest) =>
    !isOwnTakenLeave(user, request) && (isAdmin || request.user === user?.id);
  const userId = user?.id ?? "anonymous";

  const {
    formData,
    setFormData,
    formErrors,
    setFormErrors,
    editing,
    formOpen,
    setFormOpen,
    resetForm,
    openCreate,
    openEdit,
    validateForm,
  } = useLeaveForm();
  const detail = usePhoneRecordDetail<LeaveRequest>();

  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectingId, setRejectingId] = useState<number | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  const {
    requests,
    balances,
    requestsLoading,
    balancesLoading,
    createMutation,
    updateMutation,
    deleteMutation,
    approveMutation,
    rejectMutation,
  } = useLeaveQueries({
    userId,
    onCreateSuccess: () => {
      setFormOpen(false);
      resetForm();
    },
    onUpdateSuccess: () => {
      setFormOpen(false);
      resetForm();
    },
    onApproveSuccess: () => {
      setRejectOpen(false);
      setRejectingId(null);
      setRejectReason("");
    },
    onRejectSuccess: () => {
      setRejectOpen(false);
      setRejectingId(null);
      setRejectReason("");
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;
    if (editing) {
      updateMutation.mutate({
        id: editing.id,
        data: formData as unknown as Record<string, unknown>,
      });
    } else {
      const closed = closedYearError(formData.request_type, formData.start_date);
      if (closed) {
        setFormErrors({ start_date: closed });
        return;
      }
      createMutation.mutate(formData);
    }
  };

  const handleRejectClick = (id: number) => {
    setRejectingId(id);
    setRejectOpen(true);
  };

  // The leave page lists every request, so its PDF covers the business year (Europe/Tirane).
  const businessYear = currentBusinessMonthKey().slice(0, 4);
  const pendingCount = requests.filter((r) => r.status === "pending").length;
  const approvedCount = requests.filter((r) => r.status === "approved").length;
  const rejectingRequest = requests.find((r) => r.id === rejectingId) ?? null;
  // DRF serializes DecimalFields as strings — the helper normalizes at the
  // boundary so the banner always receives a real number.
  const remainingDays = getRemainingDays(balances);

  const columns = useLeaveColumns(
    canApprove,
    openEdit,
    canEdit,
    (id) => deleteMutation.mutate(id),
    canDelete,
    (id) => approveMutation.mutate(id),
    handleRejectClick
  );

  const handleExportCSV = async () => {
    exportData(requests ?? [], "vacations", "csv", {
      headers: ["ID", "User", "Type", "Start", "End", "Days", "Status", "Reason"],
      rowMapper: (r: LeaveRequest) => [
        String(r.id),
        r.user_name || String(r.user),
        leaveTypeLabel(r),
        r.start_date,
        r.end_date,
        String(r.days_requested),
        r.status,
        r.reason || "",
      ],
    });
  };

  return (
    <PageShell
      title="Leave Management"
      subtitle="Manage leave requests and vacation balances."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <HoursLogExportButtons
            logs={requests ?? []}
            filename="vacations"
            scopeLabel="All requests (PDF: this year)"
            onExportCsv={handleExportCSV}
            pdfParams={{
              source: "leave",
              date_from: `${businessYear}-01-01`,
              date_to: `${businessYear}-12-31`,
            }}
          />
          <Button size="control" className="gap-1.5" onClick={openCreate}>
            <Plus className="h-3.5 w-3.5" /> New Request
          </Button>
        </div>
      }
    >
      {requestsLoading || balancesLoading ? (
        <LoadingCard rows={4} className="min-h-[300px]" />
      ) : (
        <>
          <LeaveStatsCards
            pendingCount={pendingCount}
            approvedCount={approvedCount}
            balances={balances}
            isLoading={requestsLoading || balancesLoading}
          />
          <GlassCard delay={0} className="overflow-hidden p-0">
            <DataTable
              embedded
              data={requests}
              enableColumnVisibility
              storageKey="table-visibility-vacations-page"
              mobileCard={LEAVE_CARD}
              onRowClick={detail.onRowClick}
              columns={columns}
            />
          </GlassCard>
        </>
      )}

      <RecordDetailModal
        open={detail.record !== null}
        onOpenChange={detail.onOpenChange}
        record={detail.record}
      />

      <FormDialog
        mobileSheet
        open={formOpen}
        onOpenChange={setFormOpen}
        title={editing ? "Edit Request" : "New Request"}
        description="Submit a leave request for review."
        onSubmit={handleSubmit}
        isSubmitting={createMutation.isPending || updateMutation.isPending}
      >
        <LeaveRequestForm
          formData={formData}
          formErrors={formErrors}
          remainingDays={remainingDays}
          onChange={(data) => {
            setFormData(data);
            setFormErrors((prev) => ({
              ...prev,
              request_type: undefined,
              start_date: undefined,
              end_date: undefined,
            }));
          }}
        />
      </FormDialog>

      <ConfirmDialog
        open={rejectOpen}
        onOpenChange={setRejectOpen}
        title="Reject Request"
        description="Provide a reason for rejection:"
        icon={<X className="h-4 w-4" />}
        contextSlot={
          rejectingRequest && (
            <div className="border-destructive/20 bg-destructive/10 text-foreground rounded-xl border p-3 text-xs">
              Rejecting{" "}
              <strong>
                {rejectingRequest.request_type_display || rejectingRequest.request_type}
              </strong>{" "}
              leave for <strong>{rejectingRequest.user_name ?? "employee"}</strong> (
              {rejectingRequest.start_date} → {rejectingRequest.end_date}).
            </div>
          )
        }
        onConfirm={() =>
          rejectingId && rejectMutation.mutate({ id: rejectingId, reason: rejectReason })
        }
        isConfirming={rejectMutation.isPending}
        confirmLabel="Reject"
        variant="destructive"
      >
        <div className="pt-2">
          <Input
            placeholder="Rejection reason"
            aria-label="Rejection reason"
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
          />
        </div>
      </ConfirmDialog>
    </PageShell>
  );
};
