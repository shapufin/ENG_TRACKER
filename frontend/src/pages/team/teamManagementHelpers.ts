export const handleRejectConfirm = (
  rejectingRecord: { id: number; type: "overtime" | "standby" | "leave" } | null,
  reason: string,
  mutations: {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    otReject: { mutate: (p: any, o?: { onSuccess?: () => void }) => void };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    sbReject: { mutate: (p: any, o?: { onSuccess?: () => void }) => void };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    leaveReject: { mutate: (p: any, o?: { onSuccess?: () => void }) => void };
  },
  onClear: () => void
) => {
  if (!rejectingRecord) return;
  const { id, type } = rejectingRecord;
  const payload = { id, reason };
  if (type === "overtime") mutations.otReject.mutate(payload, { onSuccess: onClear });
  else if (type === "standby") mutations.sbReject.mutate(payload, { onSuccess: onClear });
  else mutations.leaveReject.mutate(payload, { onSuccess: onClear });
};
