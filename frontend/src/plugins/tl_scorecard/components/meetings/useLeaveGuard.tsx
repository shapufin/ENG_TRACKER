import React, { useContext, useEffect, useEffectEvent, useRef, useState } from "react";
import { UNSAFE_NavigationContext, useLocation } from "react-router-dom";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { guardLeaving } from "@/lib/leaveGuard";
import { signOutCount } from "@/lib/sessionDrafts";

interface LeaveGuardOptions {
  /** Something typed is not on the server yet: leaving, closing or reloading the page asks first. */
  unsaved: boolean;
  /**
   * Tries to save what no copy in the browser would bring back. False when it is still unsaved.
   * A sign-out clears that copy too, so then everything has to be saved.
   */
  save: (signingOut: boolean) => Promise<boolean>;
}

/** The place of the current entry in the history, as the router numbers it. */
const historyIndex = () => (window.history.state as { idx?: number } | null)?.idx;

type Navigator = React.ContextType<typeof UNSAFE_NavigationContext>["navigator"];

/** Lets `guard` decide about every navigation by a link or by code. Returns how to stop that. */
const interceptNavigator = (navigator: Navigator, guard: (go: () => void) => void) => {
  const { push, replace } = navigator;
  navigator.push = (...target) => guard(() => push(...target));
  navigator.replace = (...target) => guard(() => replace(...target));
  return () => {
    navigator.push = push;
    navigator.replace = replace;
  };
};

/**
 * Leaving the page saves first and asks only when that failed: links, navigation by code, the
 * browser's Back and Forward, and a sign-out. `useBlocker` needs a data router, which the app does
 * not have, so the navigator of the router and the history event are caught here. After a sign-out
 * nothing is held back: the words belonged to that session.
 */
export function useLeaveGuard({ unsaved, save }: LeaveGuardOptions) {
  const { navigator } = useContext(UNSAFE_NavigationContext);
  const location = useLocation();
  const [blocked, setBlocked] = useState<{ go: () => void } | null>(null);
  const [session] = useState(signOutCount);
  const released = useRef(false);
  /** Counts the attempts to leave: only the last one goes on. */
  const attempts = useRef(0);
  const here = useRef<number | undefined>(undefined);
  useEffect(() => void (here.current = historyIndex()), [location]);

  const holds = useEffectEvent(() => unsaved && !released.current && session === signOutCount());

  const attempt = useEffectEvent(async (go: () => void, signingOut = false) => {
    const number = ++attempts.current;
    const saved = await save(signingOut);
    if (number !== attempts.current) return;
    if (saved) go();
    else setBlocked({ go });
  });

  useEffect(() => {
    const stopIntercepting = interceptNavigator(navigator, (go) => {
      if (holds()) void attempt(go);
      else go();
    });
    return () => {
      stopIntercepting();
      attempts.current += 1; // the page is gone, so an attempt under way must not navigate
    };
  }, [navigator]);

  useEffect(() => {
    let returned: (() => void) | null = null;
    let leaving = false;
    /** The browser has moved already, so it is moved back while the page saves or asks. */
    const onPop = (event: PopStateEvent) => {
      const index = historyIndex();
      if (returned && index === here.current) {
        event.stopImmediatePropagation();
        returned();
        returned = null;
        return;
      }
      if (!returned && (leaving || !holds())) {
        leaving = false;
        return;
      }
      event.stopImmediatePropagation(); // before the router sees it
      // An entry the router did not number is one the user went back to.
      const steps = index === undefined || here.current === undefined ? -1 : index - here.current;
      if (steps === 0) return;
      const back = new Promise<void>((resolve) => (returned = resolve));
      window.history.go(-steps);
      void attempt(async () => {
        await back;
        leaving = true;
        window.history.go(steps);
      });
    };
    return guardLeaving({
      onPop,
      onSignOut: (signOut) => {
        if (holds()) void attempt(signOut, true);
        else signOut();
      },
    });
  }, []);

  useEffect(() => {
    if (!unsaved) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [unsaved]);

  const dialog = (
    <ConfirmDialog
      open={blocked !== null}
      onOpenChange={(open) => !open && setBlocked(null)}
      title="Leave without saving?"
      description="Some of what you typed is not saved or not sent, and the browser does not keep it. If you leave now, it is lost."
      confirmLabel="Leave and lose it"
      variant="destructive"
      onConfirm={() => {
        setBlocked(null);
        blocked?.go();
      }}
    />
  );
  /** The meeting is gone, so its unsaved words are too: the next navigation just goes. */
  const release = () => void (released.current = true);
  return { release, dialog };
}
