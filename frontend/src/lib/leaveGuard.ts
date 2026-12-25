/** The open page, when it wants to save or ask before it is left. */
interface LeaveGuard {
  /** Back or Forward: the browser has moved, the router has not seen it yet. */
  onPop: (event: PopStateEvent) => void;
  /** A sign-out the user chose. Not called when a session ends by itself. */
  onSignOut: (signOut: () => void) => void;
}

let guard: LeaveGuard | null = null;

/** Returns how to stop guarding. */
export function guardLeaving(next: LeaveGuard): () => void {
  guard = next;
  return () => {
    if (guard === next) guard = null;
  };
}

/** Signs out, after the open page has had its say. */
export function beforeSignOut(signOut: () => void): void {
  if (guard) guard.onSignOut(signOut);
  else signOut();
}

// Browsers call the listeners of `window` in the order they were added, capture or not. This one
// has to come before the router's, so `main.tsx` loads this file before it renders.
window.addEventListener("popstate", (event) => guard?.onPop(event));
