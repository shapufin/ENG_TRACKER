import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { extractApiErrorMessage } from "@/lib/apiFormError";
import {
  userService,
  type TechDeletionImpact,
  type TechLevelDeletionImpact,
} from "@/services/userService";

type DeletionImpact = TechDeletionImpact | TechLevelDeletionImpact;

function impactCounts(impact: DeletionImpact): [string, number][] {
  if ("level_count" in impact) {
    return [
      ["Levels removed", impact.level_count],
      ["Assignments removed", impact.assignments_removed_count],
      ["Held grades lost", impact.graded_assignments_count],
      ["Blocking category bindings", impact.protected_categories_count],
      ["Blocking Standard revisions", impact.protected_revisions_count],
    ];
  }

  return [
    ["Assignments retained", impact.assignments_retained_count],
    ["Grades cleared", impact.grades_cleared_count],
    ["Blocking Standard revisions", impact.protected_revisions_count],
  ];
}

export function TechDeletionDialog({
  kind,
  target,
  onClose,
}: {
  kind: "tech" | "level";
  target: { id: number; name: string };
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [message, setMessage] = useState("");
  const isTech = kind === "tech";
  const label = isTech ? "Tech" : "level";
  const queryKey = ["catalog-deletion-impact", kind, target.id];
  const preview = useQuery<DeletionImpact>({
    queryKey,
    queryFn: () =>
      isTech
        ? userService.getTechDeletionImpact(target.id)
        : userService.getTechLevelDeletionImpact(target.id),
    refetchOnMount: "always",
  });

  const action = useMutation({
    mutationFn: async (operation: "delete" | "deactivate") => {
      setMessage("");
      if (operation === "deactivate") {
        const update = isTech ? userService.updateTech : userService.updateTechLevel;
        await update(target.id, { is_active: false });
        return;
      }

      if (!preview.data?.can_delete || preview.isFetching) {
        throw new Error("Deletion impact changed. Review it and try again.");
      }
      const remove = isTech ? userService.deleteTech : userService.deleteTechLevel;
      await remove(target.id, preview.data.confirm_token);
    },
    onSuccess: (_, operation) => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "techs"] });
      void queryClient.invalidateQueries({ queryKey: ["skills", "readiness"] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "profiles"] });
      void queryClient.invalidateQueries({ queryKey: ["skills", "standards", "fields"] });
      toast.success(
        `${isTech ? "Tech" : "Level"} ${operation === "delete" ? "deleted" : "deactivated"}`
      );
      onClose();
    },
    onError: (error, operation) => {
      const response = (error as { response?: { status: number; data?: DeletionImpact } }).response;
      if (operation === "delete" && response?.status === 409) {
        if (response.data?.confirm_token) queryClient.setQueryData(queryKey, response.data);
        else void preview.refetch();
      }
      setMessage(extractApiErrorMessage(error, `Failed to ${operation} ${label}.`));
    },
  });

  const impact = preview.data;
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open && !action.isPending) onClose();
      }}
      title={`Delete ${label}`}
      description={`Review what deleting ${impact?.name ?? target.name} will affect.`}
      variant="destructive"
      confirmLabel={`Delete ${label}`}
      confirmDisabled={!impact?.can_delete || preview.isFetching || preview.isError}
      isConfirming={action.isPending}
      onConfirm={() => {
        if (impact?.can_delete && !preview.isFetching && !preview.isError) action.mutate("delete");
      }}
    >
      {preview.isFetching && <p role="status">Loading deletion impact…</p>}
      {preview.isError && (
        <p role="alert">
          Failed to load deletion impact.{" "}
          <Button variant="outline" onClick={() => void preview.refetch()}>
            Retry
          </Button>
        </p>
      )}
      {message && (
        <p role="alert" className="mb-3 text-sm">
          {message}
        </p>
      )}
      {impact && (
        <div className="space-y-4">
          <dl className="space-y-2 text-sm">
            {impactCounts(impact).map(([key, count]) => (
              <div key={key} className="flex justify-between gap-4">
                <dt className="text-muted-foreground">{key}</dt>
                <dd className="font-mono tabular-nums">{count}</dd>
              </div>
            ))}
          </dl>
          {!impact.can_delete && (
            <p className="text-sm">References must be kept. Deletion is blocked.</p>
          )}
          {impact.is_active && (
            <div className="space-y-2">
              <p className="text-muted-foreground text-sm">
                Deactivation preserves assignments and published Standards.
              </p>
              <Button
                variant="outline"
                disabled={action.isPending || preview.isFetching}
                onClick={() => action.mutate("deactivate")}
              >
                Deactivate {label}
              </Button>
            </div>
          )}
        </div>
      )}
    </ConfirmDialog>
  );
}
