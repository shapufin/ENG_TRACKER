import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

interface BulkApproveResult {
  approved_count: number;
  failed_ids?: number[];
  [key: string]: unknown;
}
interface BulkRejectResult {
  rejected_count: number;
  failed_ids?: number[];
  [key: string]: unknown;
}
interface BulkDeleteResult {
  deleted_count: number;
  failed_ids?: number[];
  failed_users?: Array<{ id: number; reason: string }>;
  total_requested: number;
}

interface BulkOperationOptions {
  queryKey: unknown[];
  onSuccess?: (res: unknown) => void;
  entityName?: string;
  approveFn?: (ids: number[]) => Promise<BulkApproveResult>;
  rejectFn?: (ids: number[], reason: string) => Promise<BulkRejectResult>;
  deleteFn?: (ids: number[]) => Promise<BulkDeleteResult>;
}

export const useBulkOperations = ({
  queryKey,
  onSuccess,
  entityName = "entries",
  approveFn,
  rejectFn,
  deleteFn,
}: BulkOperationOptions) => {
  const qc = useQueryClient();

  const reportOutcome = (verb: string, count: number, failedIds: number[] = []) => {
    if (failedIds.length > 0) {
      toast.warning(
        `${verb} ${count} ${entityName}; ${failedIds.length} failed. Refresh to review the remaining entries.`
      );
    } else {
      toast.success(`${verb} ${count} ${entityName}`);
    }
  };

  const handleSuccess = (message: string, res: unknown) => {
    qc.refetchQueries({ queryKey });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
    const result = res as {
      approved_count?: number;
      rejected_count?: number;
      failed_ids?: number[];
    };
    const count = result.approved_count ?? result.rejected_count;
    if (result.failed_ids?.length)
      reportOutcome(message.split(" ")[0], count ?? 0, result.failed_ids);
    else toast.success(message);
    if (onSuccess) onSuccess(res);
  };

  const bulkApproveMutation = useMutation({
    mutationFn: (ids: number[]) =>
      approveFn ? approveFn(ids) : Promise.reject(new Error("approveFn not configured")),
    onSuccess: (res) => handleSuccess(`Approved ${res.approved_count} ${entityName}`, res),
  });

  const bulkRejectMutation = useMutation({
    mutationFn: ({ ids, reason }: { ids: number[]; reason: string }) =>
      rejectFn ? rejectFn(ids, reason) : Promise.reject(new Error("rejectFn not configured")),
    onSuccess: (res) => handleSuccess(`Rejected ${res.rejected_count} ${entityName}`, res),
  });

  const bulkDeleteMutation = useMutation({
    mutationFn: (ids: number[]) =>
      deleteFn ? deleteFn(ids) : Promise.reject(new Error("deleteFn not configured")),
    onSuccess: (res: BulkDeleteResult) => {
      qc.refetchQueries({ queryKey });
      qc.invalidateQueries({ queryKey: ["dashboard"] });

      const failedCount = res.failed_ids?.length ?? res.failed_users?.length ?? 0;
      if (failedCount > 0) {
        const deletedCount = res.deleted_count;
        const reasons = res.failed_users?.map((f) => `ID ${f.id}: ${f.reason}`).join("; ");
        toast.warning(
          `Deleted ${deletedCount} ${entityName}; ${failedCount} failed.${reasons ? ` ${reasons}` : " Refresh to review the remaining entries."}`
        );
      } else {
        toast.success(`Deleted ${res.deleted_count} ${entityName}`);
      }

      if (onSuccess) onSuccess(res);
    },
  });

  return { bulkApproveMutation, bulkRejectMutation, bulkDeleteMutation };
};
