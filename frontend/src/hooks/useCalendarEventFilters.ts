import { useState, useMemo, useCallback } from "react";

type EventType = "standby" | "vacation" | "sick" | "recovery_holiday" | "leave";

export const useCalendarEventFilters = () => {
  const [showStandby, setShowStandby] = useState(true);
  const [showVacation, setShowVacation] = useState(true);
  const [showSick, setShowSick] = useState(true);
  const [showRecovery, setShowRecovery] = useState(true);
  const [showLeave, setShowLeave] = useState(true);

  const toggleEventType = useCallback((type: EventType) => {
    const toggles: Record<EventType, React.Dispatch<React.SetStateAction<boolean>>> = {
      standby: setShowStandby,
      vacation: setShowVacation,
      sick: setShowSick,
      recovery_holiday: setShowRecovery,
      leave: setShowLeave,
    };
    toggles[type]?.((state) => !state);
  }, []);

  const resetFilters = useCallback(() => {
    setShowStandby(true);
    setShowVacation(true);
    setShowSick(true);
    setShowRecovery(true);
    setShowLeave(true);
  }, []);

  const hiddenFilterCount = useMemo(
    () =>
      [showStandby, showVacation, showSick, showRecovery, showLeave].filter((value) => !value)
        .length,
    [showStandby, showVacation, showSick, showRecovery, showLeave]
  );

  return {
    showStandby,
    setShowStandby,
    showVacation,
    setShowVacation,
    showSick,
    showRecovery,
    showLeave,
    setShowSick,
    toggleEventType,
    resetFilters,
    hiddenFilterCount,
  };
};
