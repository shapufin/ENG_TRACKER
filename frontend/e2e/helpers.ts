/**
 * Shared E2E helpers — login via the UI, inject queued offline mutations
 * directly into localStorage, and query the offline queue state.
 *
 * These helpers keep the authenticated E2E tests robust by avoiding
 * brittle interactions with complex React form components (Select,
 * DatePicker, TimeHoursGrid). The offline queue's enqueue/flush logic is
 * already unit-tested in Vitest; the E2E suite validates the integration
 * (login → queue → flush → backend persistence).
 */
import { execFileSync } from "child_process";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";
import { request, type Page, type Request } from "@playwright/test";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Runs Django code on the e2e database and gives back what it printed. */
export const django = (code: string) => {
  const [python, ...version] = process.platform === "win32" ? ["py", "-3.14"] : ["python"];
  return execFileSync(
    python,
    [...version, "manage.py", "shell", "--settings=config.settings_e2e", "-c", code],
    { cwd: ROOT, stdio: "pipe", encoding: "utf8" }
  );
};

const E2E_PASSWORD = "e2e_pass_2026";

export const E2E_CREDENTIALS = {
  employeeA: { username: "e2e_employee_a", password: E2E_PASSWORD },
  employeeB: { username: "e2e_employee_b", password: E2E_PASSWORD },
  /** Plain employee on the Line Manager's team (no elevated role). */
  employeeC: { username: "e2e_employee_c", password: E2E_PASSWORD },
  teamLeader: { username: "e2e_tl", password: E2E_PASSWORD },
  hr: { username: "e2e_hr", password: E2E_PASSWORD },
  admin: { username: "e2e_admin", password: E2E_PASSWORD },
  teamLeaderHr: { username: "e2e_tl_hr", password: E2E_PASSWORD },
  // Line Manager + the HBPR they are paired with (seeded with an explicit
  // HbprAlbanianTlAssignment) — see `seed_e2e_data`.
  albanianTeamLeader: { username: "e2e_tl_b", password: E2E_PASSWORD },
  hbpr: { username: "e2e_hbpr", password: E2E_PASSWORD },
  /** Superuser (staff-only admin surfaces). Seeded by `seed_e2e_data`. */
  superuser: { username: "e2e_super", password: E2E_PASSWORD },
  /** Control-room-only identity. Seeded by `seed_e2e_data`. */
  controlRoom: { username: "e2e_cr", password: E2E_PASSWORD },
};

export type E2ERole = keyof typeof E2E_CREDENTIALS;

const API_ORIGIN = "http://127.0.0.1:8000";

/**
 * Log in through the API in an isolated request context and return a bearer
 * token. The app keeps its own access token in memory (never in localStorage),
 * so specs that call the API directly from `page.evaluate` need their own.
 */
export async function fetchApiToken(creds: {
  username: string;
  password: string;
}): Promise<string> {
  const context = await request.newContext({ baseURL: API_ORIGIN });
  try {
    const response = await context.post("/api/auth/token/", { data: creds });
    if (!response.ok()) {
      throw new Error(`API login failed for ${creds.username}: ${response.status()}`);
    }
    return (await response.json()).access as string;
  } finally {
    await context.dispose();
  }
}

/**
 * Log in via the UI login page and wait for redirect away from /login.
 * Returns the user object stored in localStorage.
 */
export async function loginAsUser(
  page: Page,
  creds: { username: string; password: string }
): Promise<{ id: number; username: string }> {
  await page.goto("/login");
  await page.fill("#username", creds.username);
  await page.fill("#password", creds.password);
  await page.click('button[type="submit"]');
  // Wait for the app to redirect away from the login page
  await page.waitForURL((url) => !url.pathname.includes("/login"), {
    timeout: 15_000,
  });
  // Wait for the user object to be persisted in localStorage
  await page.waitForFunction(() => {
    const raw = localStorage.getItem("user");
    return raw !== null && JSON.parse(raw).id != null;
  });
  // Test-only: several specs call the API from page.evaluate and read the
  // token from this key; the app itself never uses it (see fetchApiToken).
  const apiToken = await fetchApiToken(creds);
  await page.evaluate((token) => localStorage.setItem("access_token", token), apiToken);
  const user = await page.evaluate<{ id: number; username: string }>(() =>
    JSON.parse(localStorage.getItem("user")!)
  );
  // Seeded users have no second factor, so the logon prompt (MfaPromptModal)
  // would cover the page and intercept every click. Use the app's own snooze.
  await page.evaluate(
    (id) => sessionStorage.setItem(`mfa_prompt_dismissed:${id}`, "true"),
    user.id
  );
  // Close an already-mounted dialog via its Escape handler. The snooze above
  // can unmount it during a render, so clicking its button can race removal.
  const prompt = page.getByRole("dialog", { name: "Two-factor authentication is required" });
  if (await prompt.isVisible()) await page.keyboard.press("Escape");
  await prompt.waitFor({ state: "hidden" });
  return user;
}

export function loginAsRole(page: Page, role: E2ERole) {
  return loginAsUser(page, E2E_CREDENTIALS[role]);
}

/**
 * Inject a queued offline mutation directly into localStorage, matching
 * the exact format the offlineQueue module uses. This simulates what
 * happens when requestWithOfflineQueue catches a network failure.
 *
 * The queue key is `engtracker:offline-queue:v2:<userId>`.
 */
export async function injectQueuedMutation(
  page: Page,
  userId: number,
  mutation: {
    url: string;
    method: "POST" | "PUT" | "PATCH" | "DELETE";
    body: unknown;
    description: string;
  }
): Promise<void> {
  await page.evaluate(
    ({ userId, mutation }) => {
      const key = `engtracker:offline-queue:v2:${userId}`;
      const existing = JSON.parse(localStorage.getItem(key) || "[]");
      existing.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        timestamp: Date.now(),
        userId: String(userId),
        idempotencyKey:
          typeof crypto?.randomUUID === "function"
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2, 14)}`,
        ...mutation,
        headers: {},
      });
      localStorage.setItem(key, JSON.stringify(existing));
    },
    { userId, mutation }
  );
}

/**
 * Read the queued mutations for a user from localStorage.
 */
export async function getQueuedMutations(page: Page, userId: number): Promise<unknown[]> {
  return page.evaluate((userId) => {
    const key = `engtracker:offline-queue:v2:${userId}`;
    return JSON.parse(localStorage.getItem(key) || "[]");
  }, userId);
}

/**
 * Wait for the offline queue for a user to become empty.
 */
export async function waitForQueueEmpty(
  page: Page,
  userId: number,
  timeoutMs = 15_000
): Promise<void> {
  await page.waitForFunction(
    (userId) => {
      const key = `engtracker:offline-queue:v2:${userId}`;
      const queue = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(queue) && queue.length === 0;
    },
    userId,
    { timeout: timeoutMs }
  );
}

/**
 * Collect the most recent API request to a given URL pattern, useful for
 * verifying that a queued mutation was actually sent to the backend.
 */
export function captureApiRequests(page: Page, urlPattern: string): Request[] {
  const captured: Request[] = [];
  page.on("request", (req) => {
    if (req.url().includes(urlPattern)) captured.push(req);
  });
  return captured;
}

/**
 * Log out via the UI. Logout lives in the sidebar profile row's account menu
 * (a Radix dropdown: it opens on pointerdown or Enter, a JS click does
 * nothing). On mobile the sidebar is a drawer, so "Open menu" comes first.
 * Waits for redirect to /login.
 */
export async function openLogoutMenuItem(page: Page): Promise<void> {
  const trigger = page.locator('button[aria-label^="Account menu,"]');
  if (!(await trigger.isVisible().catch(() => false))) {
    await page.getByRole("button", { name: "Open menu" }).click();
  }
  await trigger.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: "Log out" }).click();
}

export async function logoutViaUI(page: Page): Promise<void> {
  await openLogoutMenuItem(page);

  // With unsent offline changes the app asks first (audit H1); a test that logs out on purpose confirms.
  const confirm = page.getByRole("button", { name: "Log out anyway" });
  // The dialog opens once the menu has closed, so wait for it (isVisible does not wait).
  if (
    await confirm.waitFor({ state: "visible", timeout: 1_500 }).then(
      () => true,
      () => false
    )
  ) {
    await confirm.click();
  }

  await page.waitForURL(/\/login/, { timeout: 10_000 });
}
