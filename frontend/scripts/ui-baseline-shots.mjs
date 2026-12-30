/**
 * Screenshots every non-admin route per role, at 1440 (desktop) and 390 (phone: mobile and touch
 * emulation), light and dark, and writes report.json with table row counts, error boundaries and
 * failed API calls. A phone page gets a fixed-viewport shot and a `.full` one of the whole page.
 * Exits non-zero when a route cannot be resolved or a page does not finish loading.
 *
 * Needs the e2e servers (Django with config.settings_e2e, Vite on 5173) and
 * `python scripts/seed_ui_demo_data.py`. Not part of CI.
 *
 * To compare two runs pixel by pixel: restore the same database before each, and set
 * UI_FIXED_TIME (ISO date-time) so the browser clock reads the same in both.
 *
 *   node scripts/ui-baseline-shots.mjs <output-dir> [role,...]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";

const ORIGIN = "http://127.0.0.1:5173";
const PASSWORD = "e2e_pass_2026"; // fixture password of seed_e2e_data
const out = resolve(process.argv[2] ?? "ui-shots");
const only = process.argv[3]?.split(",");

const ROLES = {
  anonymous: [null, ["/login", "/phone-approve/00000000-0000-0000-0000-000000000000"]],
  employee: [
    "e2e_employee_c",
    [
      "/dashboard",
      "/overtime",
      "/standby",
      "/leave-management",
      "/calendar",
      "/my-records",
      "/ticket-kpi/dashboard",
      "/ticket-kpi/upload",
      "/skills",
      "/skills/history",
      "/notifications",
      "/organigrama",
      "/onboarding",
      "/analytics",
      "/settings",
    ],
  ],
  "line-manager": [
    "e2e_tl_b",
    [
      "/dashboard",
      "/team",
      "/team/approvals",
      "/tl-scorecard",
      "/tl-scorecard/meetings/:meeting",
      "/tl-scorecard/visualize",
      "/ticket-kpi/team",
      "/ticket-kpi/team-management",
      "/skills/team",
      "/engagement/metrics",
      "/engagement/visualize",
      "/analytics",
      "/notifications",
    ],
  ],
  manager: ["e2e_tl", ["/dashboard", "/team", "/team/approvals", "/tl-scorecard", "/organigrama"]],
  pm: [
    "e2e_pm",
    [
      "/pm/line-managers",
      "/pm/line-managers/:manager",
      "/pm/team-availability",
      "/pm/leave",
      "/pm/meetings",
      "/pm/scorecard",
    ],
  ],
  hbpr: ["e2e_hbpr", ["/hbpr", "/tl-scorecard/visualize", "/notifications"]],
  hr: [
    "e2e_hr",
    [
      "/hr/leave-requests",
      "/hr/reports",
      "/hr/team-leaders",
      "/hr/calendars",
      "/hr/payroll/runs",
      "/hr/payroll/runs/:run",
      "/hr/payroll/wages",
    ],
  ],
  "control-room": ["e2e_cr", ["/control-room/dashboard", "/control-room/access"]],
  admin: ["e2e_admin", ["/admin", "/admin/users", "/admin/leave-requests"]],
};

/** Open dialogs and drawers, per role: name, route, and the button that opens it. */
const DIALOGS = {
  employee: [
    ["overtime-new", "/overtime", /^Add Entry$/],
    ["overtime-view", "/overtime", /^View \d+$/],
    ["leave-new", "/leave-management", /^New Request$/],
  ],
  "line-manager": [["team-view", "/team", /^View \d+$/]],
  pm: [["employee-drawer", "/pm/team-availability", /^E2E EmployeeC$/]],
  admin: [["user-create", "/admin/users", /^Create User$/]],
};

/** The ids behind the `:name` parts of a route, read with the signed-in role's own API access. */
const LOOKUPS = {
  ":manager": "/api/users/pm-workspace/line-managers/",
  ":meeting": "/api/plugins/tl_scorecard/meetings/",
  ":run": "/api/plugins/payroll/runs/",
};

async function signIn(page, username) {
  await page.goto(`${ORIGIN}/login`);
  await page.fill("#username", username);
  await page.fill("#password", PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL((url) => !url.pathname.includes("/login"), { timeout: 30_000 });
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("user") ?? "null")?.id);
  // The second-factor prompt would cover every page; use the app's own snooze.
  await page.evaluate(() => {
    const { id } = JSON.parse(localStorage.getItem("user"));
    sessionStorage.setItem(`mfa_prompt_dismissed:${id}`, "true");
  });
}

/** Waits for the page to finish loading and gives back what never did. */
async function settle(page) {
  const late = [];
  await page
    .waitForLoadState("networkidle", { timeout: 15_000 })
    .catch(() => late.push("timeout: network never idle"));
  await page
    .waitForFunction(
      () =>
        // A status dot pulses for ever; only something bigger is a skeleton or a spinner.
        [...document.querySelectorAll(".animate-pulse, .animate-spin")].every(
          (el) => el.getBoundingClientRect().width <= 8
        ),
      null,
      { timeout: 8_000 }
    )
    .catch(() => late.push("timeout: still loading"));
  await page.waitForTimeout(400);
  return late;
}

/** The app scrolls inside its own container, so grow the window to get the whole page in one shot. */
async function shootWholePage(page, { width, height }, path) {
  const extra = await page.evaluate(() =>
    Math.max(
      0,
      ...[...document.querySelectorAll("body, body *")]
        .filter((el) => /auto|scroll/.test(getComputedStyle(el).overflowY))
        .filter((el) => el.clientHeight > window.innerHeight / 2)
        .map((el) => el.scrollHeight - el.clientHeight),
      document.documentElement.scrollHeight - window.innerHeight
    )
  );
  await page.setViewportSize({ width, height: Math.min(height + extra, 6000) });
  await page.waitForTimeout(250);
  await page.screenshot({ path, animations: "disabled" });
  await page.setViewportSize({ width, height });
}

const DEVICES = [
  { viewport: { width: 1440, height: 900 } },
  { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
];

/** Opens the list page that shows the record and follows it: meetings and runs have no fixed id. */
async function resolveRoute(username, route) {
  const key = Object.keys(LOOKUPS).find((name) => route.includes(name));
  if (!key) return route;
  const token = await fetch("http://127.0.0.1:8000/api/auth/token/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password: PASSWORD }),
  }).then((r) => r.json());
  const response = await fetch(`http://127.0.0.1:8000${LOOKUPS[key]}`, {
    headers: { Authorization: `Bearer ${token.access}` },
  });
  if (!response.ok) return null;
  const body = await response.json();
  const rows = Array.isArray(body) ? body : body.results;
  // Only a template meeting opens in the live editor.
  const row = rows.find((item) => key !== ":meeting" || item.template_version > 0) ?? rows[0];
  if (row) return route.replace(key, row.id);
  return null;
}

const report = [];
const browser = await chromium.launch();
for (const [role, [username, routes]] of Object.entries(ROLES)) {
  if (only && !only.includes(role)) continue;
  mkdirSync(join(out, role), { recursive: true });
  for (const device of DEVICES) {
    const { width } = device.viewport;
    const context = await browser.newContext({
      ...device,
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    if (process.env.UI_FIXED_TIME)
      await context.clock.setFixedTime(new Date(process.env.UI_FIXED_TIME));
    const page = await context.newPage();
    let failed = [];
    let errors = [];
    page.on("response", (response) => {
      const url = new URL(response.url());
      if (url.pathname.startsWith("/api/") && response.status() >= 400)
        failed.push(`${response.status()} ${url.pathname}`);
    });
    page.on("pageerror", (error) => errors.push(error.message.slice(0, 200)));
    if (username) await signIn(page, username);
    else await page.goto(`${ORIGIN}/login`);

    for (const theme of ["light", "dark"]) {
      await page.evaluate((value) => localStorage.setItem("theme", value), theme);
      for (const template of routes) {
        const route = await resolveRoute(username, template);
        if (!route) {
          report.push({ role, theme, width, route: template, problem: "no record to open" });
          continue;
        }
        failed = [];
        errors = [];
        const name = template
          .slice(1)
          .replace(/\/:?/g, "_")
          .replace(/_0{8}.*$/, "");
        const file = join(out, role, `${name}.${width}.${theme}`);
        await page.goto(ORIGIN + route);
        const late = await settle(page);
        if (device.isMobile) {
          await page.screenshot({ path: `${file}.png`, animations: "disabled" });
          await shootWholePage(page, device.viewport, `${file}.full.png`);
        } else {
          await shootWholePage(page, device.viewport, `${file}.png`);
        }
        const state = await page.evaluate(() => ({
          path: location.pathname,
          tables: [...document.querySelectorAll("table")].map(
            (table) => table.querySelectorAll("tbody tr").length
          ),
          boundary: /something went wrong|failed to load|unexpected error/i.test(
            document.body.innerText
          ),
        }));
        report.push({
          role,
          theme,
          width,
          route: template,
          ...state,
          problem: late.join(", ") || undefined,
          failed: [...new Set(failed)],
          errors: [...new Set(errors)],
        });
      }
      for (const [dialog, route, button] of DIALOGS[role] ?? []) {
        failed = [];
        errors = [];
        await page.goto(ORIGIN + route);
        const late = await settle(page);
        const opened = await page
          .getByRole("button", { name: button })
          .first()
          .click({ timeout: 5_000 })
          .then(() => page.getByRole("dialog").first().waitFor({ timeout: 5_000 }))
          .then(() => true)
          .catch(() => false);
        late.push(...(await settle(page)));
        await page.mouse.move(0, 0);
        if (opened)
          await page.screenshot({
            path: join(out, role, `dialog-${dialog}.${width}.${theme}.png`),
            animations: "disabled",
          });
        report.push({
          role,
          theme,
          width,
          route: `dialog:${dialog}`,
          problem:
            [...late, opened ? "" : "dialog did not open"].filter(Boolean).join(", ") || undefined,
          failed: [...new Set(failed)],
          errors: [...new Set(errors)],
        });
      }
    }
    await context.close();
  }
  console.log(`${role}: done`);
}
await browser.close();
writeFileSync(
  join(out, `report${only ? `.${only.join("-")}` : ""}.json`),
  JSON.stringify(report, null, 1)
);

for (const row of report) {
  const flags = [
    row.problem,
    row.path && !row.route.includes(":") && row.path !== row.route && `redirected to ${row.path}`,
    row.boundary && "ERROR TEXT",
    row.failed?.length && row.failed.join(", "),
    row.errors?.length && row.errors.join(" | "),
  ].filter(Boolean);
  console.log(
    `${row.role} ${row.width} ${row.theme} ${row.route} rows=[${row.tables ?? ""}] ${flags.join("; ")}`
  );
}
if (report.some((row) => row.problem)) process.exitCode = 1;
