import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarX2, Network, Plus, Undo2 } from "lucide-react";
import { toast } from "sonner";

import { PageShell } from "@/components/layout/PageShell";
import { GlassCard } from "@/components/ui/GlassCard";
import { DataTable } from "@/components/ui/DataTable";
import type { DataTableCardSpec } from "@/components/ui/DataTableCards";
import type { AppColumnDef } from "@/components/ui/tableTypes";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { LoadingCard } from "@/components/ui/LoadingCard";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { FormField } from "@/components/ui/FormField";
import { RowActions, type RowAction } from "@/components/ui/RowActions";
import { SearchableCombobox, type ComboboxOption } from "@/components/ui/SearchableCombobox";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { handleApiError } from "@/lib/error-handler";
import { currentBusinessDateISO } from "@/lib/date-format-utils";
import { pmAssignmentService, type PmAssignment } from "@/services/pmAssignmentService";
import { userService } from "@/services/userService";
import type { UserProfile } from "@/types";

const QUERY_KEY = ["admin", "pm-assignments"];

const PM_CARD: DataTableCardSpec = {
  title: "line_manager",
  meta: ["project_manager", "effective_from", "effective_to"],
  actions: "actions",
};

// The business day (Europe/Tirane), the same clock the server judges pairings by.
const todayIso = () => currentBusinessDateISO();

const toOptions = (profiles: UserProfile[]): ComboboxOption[] =>
  profiles.map((p) => {
    const name = [p.user.first_name, p.user.last_name].filter(Boolean).join(" ") || p.user.username;
    return { value: String(p.user.id), label: name, description: p.user.username };
  });

/** The server's refusal text (400 `{error}`), or null for any other failure. */
const refusalOf = (err: unknown): string | null => {
  const data = (err as { response?: { status?: number; data?: { error?: unknown } } })?.response;
  return data?.status === 400 && typeof data.data?.error === "string" ? data.data.error : null;
};

/**
 * Admin page for Project Manager ↔ Line Manager pairings (owner ruling R3:
 * admins only). A Line Manager has at most one current Project Manager;
 * assigning a new one ends the old pairing the day before.
 */
export const PmAssignmentsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"current" | "history">("current");
  const [assignOpen, setAssignOpen] = useState(false);
  const [lineManagerId, setLineManagerId] = useState<string | null>(null);
  const [projectManagerId, setProjectManagerId] = useState<string | null>(null);
  const [startsOn, setStartsOn] = useState(todayIso);
  const [assignError, setAssignError] = useState<string | null>(null);
  const [ending, setEnding] = useState<PmAssignment | null>(null);
  const [lastDay, setLastDay] = useState(todayIso);
  const [cancelling, setCancelling] = useState<PmAssignment | null>(null);

  const rowsQuery = useQuery({ queryKey: QUERY_KEY, queryFn: () => pmAssignmentService.list() });

  const lineManagersQuery = useQuery({
    queryKey: ["admin", "pm-assignments", "line-managers"],
    queryFn: () => userService.getProfiles({ role: "albanian_tl", page_size: 1000 }),
    enabled: assignOpen,
  });
  const projectManagersQuery = useQuery({
    queryKey: ["admin", "pm-assignments", "project-managers"],
    queryFn: () => userService.getProfiles({ role: "project_manager", page_size: 1000 }),
    enabled: assignOpen,
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: QUERY_KEY });

  const closeAssign = () => {
    setAssignOpen(false);
    setLineManagerId(null);
    setProjectManagerId(null);
    setStartsOn(todayIso());
    setAssignError(null);
  };

  const assignMutation = useMutation({
    mutationFn: () =>
      pmAssignmentService.create({
        line_manager_id: Number(lineManagerId),
        project_manager_id: Number(projectManagerId),
        effective_from: startsOn,
      }),
    onSuccess: () => {
      toast.success("Project Manager assigned");
      closeAssign();
      refresh();
    },
    onError: (err) => {
      const refusal = refusalOf(err);
      if (refusal) setAssignError(refusal);
      else handleApiError(err);
    },
  });

  const endMutation = useMutation({
    mutationFn: (row: PmAssignment) => pmAssignmentService.end(row.id, lastDay),
    onSuccess: () => {
      toast.success("Pairing ended");
      setEnding(null);
      refresh();
    },
    onError: (err) => handleApiError(err),
  });

  const cancelMutation = useMutation({
    mutationFn: (row: PmAssignment) => pmAssignmentService.cancel(row.id),
    onSuccess: () => {
      toast.success("Pairing cancelled");
      setCancelling(null);
      refresh();
    },
    onError: (err) => handleApiError(err),
  });

  const rows = rowsQuery.data ?? [];
  const today = todayIso();
  const current = rows.filter((r) => r.effective_to === null || r.effective_to >= today);
  const history = rows.filter((r) => r.effective_to !== null && r.effective_to < today);

  const columns = useMemo<AppColumnDef<PmAssignment>[]>(
    () => [
      {
        id: "line_manager",
        header: "Line Manager",
        accessorFn: (row) => row.line_manager.full_name,
      },
      {
        id: "project_manager",
        header: "Project Manager",
        accessorFn: (row) => row.project_manager.full_name,
      },
      { id: "effective_from", header: "From", accessorKey: "effective_from" },
      {
        id: "effective_to",
        header: "Last day",
        accessorFn: (row) => row.effective_to ?? "Open",
      },
      {
        id: "assigned_by",
        header: "Assigned by",
        accessorFn: (row) => row.assigned_by_name ?? "Not recorded",
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => {
          const name = row.original.line_manager.full_name;
          const actions: RowAction[] = [];
          if (row.original.effective_to === null) {
            actions.push({
              label: `End pairing of ${name}`,
              shortLabel: "End",
              icon: CalendarX2,
              tone: "warning",
              onClick: () => {
                setLastDay(todayIso());
                setEnding(row.original);
              },
            });
          }
          // Not run yet: a mistake can still be removed (final review #1).
          if (row.original.effective_from >= todayIso()) {
            actions.push({
              label: `Cancel pairing of ${name}`,
              shortLabel: "Cancel",
              icon: Undo2,
              tone: "danger",
              onClick: () => setCancelling(row.original),
            });
          }
          return actions.length > 0 ? <RowActions actions={actions} /> : null;
        },
      },
    ],
    []
  );

  const table = (data: PmAssignment[], empty: string) => (
    <DataTable
      columns={columns}
      data={data}
      searchColumn={["line_manager", "project_manager"]}
      searchPlaceholder="Search people..."
      getRowId={(row) => String(row.id)}
      emptyMessage={empty}
      mobileCard={PM_CARD}
    />
  );

  return (
    <PageShell
      title="PM Assignments"
      subtitle="Pair each Line Manager with their Project Manager."
      actions={
        <Button onClick={() => setAssignOpen(true)}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Assign Project Manager
        </Button>
      }
    >
      {rowsQuery.isLoading ? (
        <LoadingCard rows={4} />
      ) : rowsQuery.isError ? (
        <ErrorCard message="Could not load the pairings." onRetry={() => rowsQuery.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={Network}
          title="No pairings yet"
          description="Assign a Project Manager to a Line Manager to start."
        />
      ) : (
        <GlassCard delay={0} className="p-5">
          <Tabs value={tab} onValueChange={(v) => setTab(v as "current" | "history")}>
            <TabsList>
              <TabsTrigger value="current">Current ({current.length})</TabsTrigger>
              <TabsTrigger value="history">History ({history.length})</TabsTrigger>
            </TabsList>
            <TabsContent value="current">{table(current, "No current pairings.")}</TabsContent>
            <TabsContent value="history">{table(history, "No ended pairings.")}</TabsContent>
          </Tabs>
        </GlassCard>
      )}

      <Dialog
        open={assignOpen}
        onOpenChange={(open) => (open ? setAssignOpen(true) : closeAssign())}
      >
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>Assign Project Manager</DialogTitle>
            <DialogDescription>
              A Line Manager has one Project Manager at a time. A current pairing ends the day
              before the new one starts.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <SearchableCombobox
              ariaLabel="Line Manager"
              options={toOptions(lineManagersQuery.data?.results ?? [])}
              value={lineManagerId}
              onChange={setLineManagerId}
              placeholder="Choose a Line Manager"
              searchPlaceholder="Search Line Managers..."
            />
            <SearchableCombobox
              ariaLabel="Project Manager"
              options={toOptions(projectManagersQuery.data?.results ?? [])}
              value={projectManagerId}
              onChange={setProjectManagerId}
              placeholder="Choose a Project Manager"
              searchPlaceholder="Search Project Managers..."
            />
            <FormField
              id="pm-assign-starts-on"
              label="Starts on"
              type="date"
              value={startsOn}
              onChange={setStartsOn}
              required
            />
            {assignError && (
              <p role="alert" className="text-tone-danger-text text-sm">
                {assignError}
              </p>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={closeAssign} disabled={assignMutation.isPending}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                setAssignError(null);
                assignMutation.mutate();
              }}
              disabled={
                !lineManagerId || !projectManagerId || !startsOn || assignMutation.isPending
              }
            >
              Assign
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={ending !== null}
        onOpenChange={(open) => {
          if (!open) setEnding(null);
        }}
        title="End pairing"
        description={
          ending
            ? `${ending.line_manager.full_name} stops reporting to ${ending.project_manager.full_name} after the last day.`
            : undefined
        }
        confirmLabel="End pairing"
        confirmDisabled={!lastDay}
        isConfirming={endMutation.isPending}
        onConfirm={() => ending && endMutation.mutate(ending)}
      >
        <FormField
          id="pm-end-last-day"
          label="Last day"
          type="date"
          value={lastDay}
          onChange={setLastDay}
          required
        />
      </ConfirmDialog>
      <ConfirmDialog
        open={cancelling !== null}
        onOpenChange={(open) => {
          if (!open) setCancelling(null);
        }}
        title="Cancel pairing"
        description={
          cancelling
            ? `Removes the pairing of ${cancelling.line_manager.full_name} with ${cancelling.project_manager.full_name} that starts on ${cancelling.effective_from}. Use this for a pairing entered by mistake.`
            : undefined
        }
        confirmLabel="Cancel pairing"
        variant="destructive"
        isConfirming={cancelMutation.isPending}
        onConfirm={() => cancelling && cancelMutation.mutate(cancelling)}
      />
    </PageShell>
  );
};

export default PmAssignmentsPage;
