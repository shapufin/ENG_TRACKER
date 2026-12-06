import { useCallback, useRef } from "react";
import { useHoursLogPageState } from "./useHoursLogPageState";
import { useHoursLogQueryCallbacks } from "./useHoursLogQueryCallbacks";

interface UseHoursLogPageSetupOptions {
  setFormOpen: (v: boolean) => void;
  resetForm: () => void;
  onAddAnotherReset?: () => void;
}

export const useHoursLogPageSetup = ({
  setFormOpen,
  resetForm,
  onAddAnotherReset,
}: UseHoursLogPageSetupOptions) => {
  const state = useHoursLogPageState();
  const addAnotherRef = useRef(false);

  const markAddAnother = useCallback(() => {
    addAnotherRef.current = true;
  }, []);

  const clearAddAnother = useCallback(() => {
    addAnotherRef.current = false;
  }, []);

  const consumeAddAnother = useCallback(() => {
    const val = addAnotherRef.current;
    addAnotherRef.current = false;
    return val;
  }, []);

  const queryCallbacks = useHoursLogQueryCallbacks({
    ...state,
    setFormOpen,
    resetForm,
    consumeAddAnother,
    clearAddAnother,
    onAddAnotherReset,
  });

  return { ...state, markAddAnother, clearAddAnother, queryCallbacks };
};
