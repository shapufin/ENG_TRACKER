/** Unsaved text kept for a reload. Every key starts with this, so a sign-out finds them all. */
export const SESSION_DRAFT_PREFIX = "engtracker:draft:";

/** Written at a sign-out only to wake the other tabs: each has its own session storage. */
const SIGNED_OUT_KEY = "engtracker:signed-out";

let signOuts = 0;

/** A page that is still open after a sign-out has an older number and must not write any more. */
export const signOutCount = (): number => signOuts;

function clearOwnDrafts(): void {
  signOuts += 1;
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith(SESSION_DRAFT_PREFIX)) sessionStorage.removeItem(key);
    }
  } catch {
    // Storage is blocked, so nothing was kept.
  }
}

/** For a sign-out: the drafts of this tab and, through the storage event, of every other one. */
export function clearSessionDrafts(): void {
  clearOwnDrafts();
  try {
    localStorage.setItem(SIGNED_OUT_KEY, `${Date.now()}-${signOuts}`);
  } catch {
    // Storage is blocked, so no other tab kept anything either.
  }
}

// The browser sends this event only to the tabs that did not write the value.
window.addEventListener("storage", (event) => {
  if (event.key === SIGNED_OUT_KEY) clearOwnDrafts();
});
