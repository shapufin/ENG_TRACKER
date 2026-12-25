import { useEffect, useRef } from "react";

/**
 * Where the keyboard goes when a dialog closes. Radix gives it back only to a trigger of its own, and
 * these dialogs open from state. Set it to the button that opens the dialog, or to another place when
 * that button goes away.
 */
export function useDialogFocus(isOpen: boolean) {
  const target = useRef<HTMLElement | null>(null);
  useEffect(() => {
    // Not earlier: an open dialog takes the focus back.
    if (isOpen || !target.current) return;
    target.current.focus();
    target.current = null;
  }, [isOpen]);
  return target;
}
