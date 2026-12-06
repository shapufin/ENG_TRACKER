interface UseHoursLogQueryCallbacksOptions {
  setFormOpen: (v: boolean) => void;
  resetForm: () => void;
  setDeleteOpen: (v: boolean) => void;
  setDeletingId: (v: number | null) => void;
  setRejectOpen: (v: boolean) => void;
  setRejectingId: (v: number | null) => void;
  setRejectReason: (v: string) => void;
  consumeAddAnother?: () => boolean;
  clearAddAnother?: () => void;
  onAddAnotherReset?: () => void;
}

export const useHoursLogQueryCallbacks = ({
  setFormOpen,
  resetForm,
  setDeleteOpen,
  setDeletingId,
  setRejectOpen,
  setRejectingId,
  setRejectReason,
  consumeAddAnother,
  clearAddAnother,
  onAddAnotherReset,
}: UseHoursLogQueryCallbacksOptions) => ({
  onCreateSuccess: () => {
    if (consumeAddAnother?.() && onAddAnotherReset) {
      onAddAnotherReset();
      return;
    }
    setFormOpen(false);
    resetForm();
  },
  onCreateError: () => {
    clearAddAnother?.();
  },
  onUpdateSuccess: () => {
    consumeAddAnother?.();
    setFormOpen(false);
    resetForm();
  },
  onDeleteSuccess: () => {
    setDeleteOpen(false);
    setDeletingId(null);
  },
  onRejectSuccess: () => {
    setRejectOpen(false);
    setRejectingId(null);
    setRejectReason("");
  },
});
