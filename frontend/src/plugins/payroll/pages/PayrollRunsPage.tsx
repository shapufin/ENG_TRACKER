/**
 * PayrollRunsPage — list and manage monthly payroll runs.
 */
import React, { useMemo, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { AppColumnDef } from "@/components/ui/tableTypes";
import { PageShell } from "@/components/layout/PageShell";
import { GlassCard } from "@/components/ui/GlassCard";
import { Button } from "@/components/ui/button";
import { LoadingCard } from "@/components/ui/LoadingCard";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { DataTable } from "@/components/ui/DataTable";
import type { DataTableCardSpec } from "@/components/ui/DataTableCards";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StatCard } from "@/components/ui/StatCard";
import { StatusBadge, type StatusVariant } from "@/components/ui/StatusBadge";
import { CheckCircle2, FilePen, Wallet } from "lucide-react";
import { payrollService, describeSkippedUsers } from "../services/payrollService";
import type { PayrollRun } from "../types";
import { usePluginPermissions } from "@/hooks/usePluginPermissions";
import { usePayrollRunScope } from "../hooks/usePayrollRunScope";
import { AutomatedLifecycleNotice } from "../components/AutomatedLifecycleNotice";
import { PayrollCalculationInfoDialog } from "../components/PayrollCalculationInfoDialog";
import { handleApiError } from "@/lib/error-handler";
import { currentBusinessMonthKey } from "@/lib/date-format-utils";
import { toast } from "sonner";

const STATUS_VARIANT: Record<PayrollRun["status"], StatusVariant> = {
  draft: "pending",
  finalized: "approved",
  cancelled: "cancelled",
};

const STATUS_LABEL: Record<PayrollRun["status"], string> = {
  draft: "Draft",
  finalized: "Finalized",
  cancelled: "Cancelled",
};

/** Phone card: the period and its status, then headcount, net and rule set. */
const RUN_CARD: DataTableCardSpec = {
  title: "period",
  status: "status",
  meta: ["line_count", "net", "rule_set_name"],
};

export const PayrollRunsPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { canManage } = usePluginPermissions();
  const { isCompanyScope, canMutateRuns } = usePayrollRunScope();
  const canManagePayroll = canManage("payroll") && isCompanyScope && canMutateRuns;
  const [createOpen, setCreateOpen] = useState(false);
  const [newYear, setNewYear] = useState<number | null>(null);
  const [newMonth, setNewMonth] = useState(() => Number(currentBusinessMonthKey().slice(5, 7)));

  // The list defaults to the server's business year, never the browser clock:
  // a viewer in another timezone (or with a wrong machine clock) would open the
  // wrong year, and the first 50 runs used to hide older ones entirely.
  const { data: runYears } = useQuery({
    queryKey: ["payroll", "run-years"],
    queryFn: () => payrollService.getRunYears(),
  });
  const [yearOverride, setYearOverride] = useState<number | null>(null);
  const businessYear = runYears?.businessYear;
  const selectedYear = yearOverride ?? businessYear;
  const yearOptions = runYears?.years ?? (businessYear ? [businessYear] : []);

  const {
    data: runs,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ["payroll-runs", { year: selectedYear }],
    queryFn: () => payrollService.getRuns({ year: selectedYear }),
    enabled: selectedYear !== undefined,
  });

  const createMutation = useMutation({
    mutationFn: () =>
      payrollService.createRun({
        year: newYear ?? businessYear ?? new Date().getFullYear(),
        month: newMonth,
      }),
    onSuccess: (run) => {
      queryClient.invalidateQueries({ queryKey: ["payroll-runs"] });
      setCreateOpen(false);
      const skippedDetail = describeSkippedUsers(run.skipped_users);
      if (skippedDetail) {
        toast.warning(`Payroll run created — ${run.skipped_users?.length} employee(s) skipped`, {
          description: skippedDetail,
        });
      } else {
        toast.success("Payroll run created");
      }
      navigate(`${location.pathname}/${run.id}`);
    },
    onError: (error) => handleApiError(error),
  });

  const columns = useMemo<AppColumnDef<PayrollRun>[]>(
    () => [
      {
        id: "period",
        header: "Period",
        cell: ({ row }) => (
          <span className="font-mono text-base font-semibold">
            {row.original.year}-{String(row.original.month).padStart(2, "0")}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <StatusBadge
            variant={STATUS_VARIANT[row.original.status] ?? "pending"}
            label={STATUS_LABEL[row.original.status] ?? row.original.status}
            isCompact
            appearance="plain"
          />
        ),
      },
      {
        accessorKey: "line_count",
        header: "Employees",
      },
      {
        id: "net",
        header: "Net",
        cell: ({ row }) =>
          row.original.totals?.total_net
            ? `${Number(row.original.totals.total_net).toLocaleString()} Lek`
            : "—",
      },
      {
        accessorKey: "rule_set_name",
        header: "Rule Set",
        cell: ({ row }) => (
          <span className="block max-w-64 truncate" title={row.original.rule_set_name}>
            {row.original.rule_set_name}
          </span>
        ),
      },
    ],
    []
  );

  const draftCount = (runs ?? []).filter((run) => run.status === "draft").length;
  const latestFinalized = (runs ?? [])
    .filter((run) => run.status === "finalized")
    .reduce<PayrollRun | null>(
      (best, run) =>
        !best || run.year * 12 + run.month > best.year * 12 + best.month ? run : best,
      null
    );
  const latestNet = latestFinalized?.totals?.total_net;

  // Until the server names the year the list query is disabled, so this is the
  // loading state too — otherwise the page flashes zeros for every KPI.
  if (isLoading || selectedYear === undefined)
    return <LoadingCard rows={4} className="min-h-[300px]" />;
  if (error) return <ErrorCard title="Failed to load payroll runs" onRetry={refetch} />;

  return (
    <PageShell
      title="Payroll Runs"
      subtitle="Monthly payroll calculation runs"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <PayrollCalculationInfoDialog />
          {canManagePayroll && <Button onClick={() => setCreateOpen(true)}>New Payroll Run</Button>}
        </div>
      }
    >
      <AutomatedLifecycleNotice />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Runs" value={runs?.length ?? 0} icon={Wallet} />
        <StatCard label="Drafts" value={draftCount} icon={FilePen} />
        <StatCard
          label="Latest finalized net"
          value={latestNet ? `${Number(latestNet).toLocaleString()} Lek` : "—"}
          icon={CheckCircle2}
          trend={
            latestFinalized
              ? `${latestFinalized.year}-${String(latestFinalized.month).padStart(2, "0")}`
              : undefined
          }
        />
      </div>

      <GlassCard className="overflow-hidden p-0">
        <div className="border-border/60 flex flex-wrap items-center gap-2 border-b px-6 py-4">
          <Label htmlFor="payroll-year">Year</Label>
          <Select
            value={selectedYear ? String(selectedYear) : ""}
            onValueChange={(value) => setYearOverride(Number(value))}
          >
            <SelectTrigger id="payroll-year" className="w-32" aria-label="Payroll year">
              <SelectValue placeholder="Year" />
            </SelectTrigger>
            <SelectContent>
              {yearOptions.map((year) => (
                <SelectItem key={year} value={String(year)}>
                  {year}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <DataTable
          embedded
          columns={columns}
          data={runs ?? []}
          getRowId={(row) => String(row.id)}
          onRowClick={(run) => navigate(`${location.pathname}/${run.id}`)}
          emptyMessage="No payroll runs yet. Create one to get started."
          mobileCard={RUN_CARD}
        />
      </GlassCard>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader className="shrink-0">
            <DialogTitle>New Payroll Run</DialogTitle>
            <DialogDescription>Start a new payroll run for a processing period.</DialogDescription>
          </DialogHeader>
          <div className="no-scrollbar min-h-0 flex-1 space-y-4 overflow-y-auto px-1 py-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <Label htmlFor="year">Year</Label>
                <Input
                  id="year"
                  type="number"
                  value={newYear ?? businessYear ?? ""}
                  onChange={(e) => setNewYear(Number(e.target.value))}
                />
              </div>
              <div>
                <Label htmlFor="month">Month</Label>
                <Input
                  id="month"
                  type="number"
                  min={1}
                  max={12}
                  value={newMonth}
                  onChange={(e) => setNewMonth(Number(e.target.value))}
                />
              </div>
            </div>
          </div>
          <DialogFooter className="shrink-0 border-t pt-4">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => createMutation.mutate()} disabled={createMutation.isPending}>
              {createMutation.isPending ? "Creating..." : "Create Run"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageShell>
  );
};
