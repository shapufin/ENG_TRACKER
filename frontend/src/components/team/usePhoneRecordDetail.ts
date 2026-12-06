import { useCallback, useMemo, useState } from "react";
import { MOBILE_CARD_QUERY } from "@/components/ui/DataTableCards";
import { useMediaQuery } from "@/hooks/useMediaQuery";

/**
 * Tap a phone card to read the whole record in a sheet. `onRowClick` is only
 * defined below md, so tables on tablet and desktop keep their current behaviour.
 */
export const usePhoneRecordDetail = <T>() => {
  const isPhone = useMediaQuery(MOBILE_CARD_QUERY);
  const [record, setRecord] = useState<T | null>(null);
  const openRecord = useCallback((row: T) => setRecord(row), []);
  const onRowClick = useMemo(() => (isPhone ? openRecord : undefined), [isPhone, openRecord]);
  const onOpenChange = useCallback((open: boolean) => {
    if (!open) setRecord(null);
  }, []);

  return {
    record,
    openRecord,
    onRowClick,
    onOpenChange,
  };
};
