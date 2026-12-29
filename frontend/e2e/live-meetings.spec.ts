/**
 * Template meetings, clicked as the Line Manager who holds them, then read as the employee and the
 * Project Manager (the HBPR is refused a 1-on-1); their copy and PDF; the wording an admin publishes. Each run enters meetings on free past days, so it can be repeated on one database.
 *
 * SHOTS=<folder> also saves a picture of every screen.
 */
import {
  expect,
  test,
  type Browser,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { execFileSync } from "child_process";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";
import { E2E_CREDENTIALS, fetchApiToken, loginAsUser } from "./helpers";

const API = "http://127.0.0.1:8000/api/plugins/tl_scorecard";
const LM = E2E_CREDENTIALS.albanianTeamLeader;
const EMPLOYEE = E2E_CREDENTIALS.employeeC;
const HBPR = E2E_CREDENTIALS.hbpr;
const ADMIN = E2E_CREDENTIALS.admin;
const MANAGER = E2E_CREDENTIALS.teamLeader;
const PM = { username: "e2e_pm", password: LM.password };
const SHOTS = process.env.SHOTS;

test.describe.configure({ timeout: 90_000 });

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
/** Runs Django code on the e2e database and gives back what it printed. */
const django = (code: string) => {
  const [python, ...version] = process.platform === "win32" ? ["py", "-3.14"] : ["python"];
  return execFileSync(
    python,
    [...version, "manage.py", "shell", "--settings=config.settings_e2e", "-c", code],
    { cwd: ROOT, stdio: "pipe", encoding: "utf8" }
  );
};

// Only the last 7 days can be entered, and a later meeting asks about earlier open tasks: each
// test starts with none of this Line Manager's meetings.
test.beforeEach(() =>
  django(
    "from plugins.tl_scorecard.models import Meeting, MeetingActionItem as Item;" +
      `Item.objects.filter(leader__username='${LM.username}').delete();` +
      `Meeting.objects.filter(organizer__username='${LM.username}').delete()`
  )
);

for (const scheme of ["light", "dark"] as const) {
  test.describe(`live meetings, ${scheme}`, () => {
    /** Signs in and collects what must not happen: console errors and sideways scrolling. */
    const signIn = async (
      browser: Browser,
      info: TestInfo,
      who: { username: string; password: string },
      expected: RegExp = /$^/
    ) => {
      const phone = info.project.name.startsWith("mobile");
      const context = await browser.newContext({
        ...info.project.use,
        ...(phone ? { viewport: { width: 390, height: 844 } } : {}),
        colorScheme: scheme,
        reducedMotion: "reduce",
      });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on("console", (message) => {
        const { url } = message.location();
        if (message.type() !== "error" || url.endsWith("/api/auth/token/refresh/")) return;
        if (!expected.test(message.text())) errors.push(`${url} ${message.text()}`);
      });
      page.on("pageerror", (error) => errors.push(error.message));
      // The first words of a server error say more than "500".
      page.on("response", async (response) => {
        if (response.status() >= 500)
          errors.push((await response.text().catch(() => "")).slice(0, 300));
      });
      const { id } = await loginAsUser(page, who);
      // A new tab has its own session storage, so it would show the two-factor prompt again.
      await context.addInitScript(
        (user) => sessionStorage.setItem(`mfa_prompt_dismissed:${user}`, "true"),
        id
      );
      const look = async (name: string) => {
        const wide = await page.evaluate(() =>
          [document.documentElement, ...document.querySelectorAll("main *")]
            .filter((el) => el.scrollWidth > el.clientWidth + 1)
            .filter(
              (el) =>
                /auto|scroll/.test(getComputedStyle(el).overflowX) ||
                el === document.documentElement
            )
            .filter(
              (el) => !el.matches("[role=tablist], .no-scrollbar, textarea, table, [data-scroll-x]")
            )
            .map((el) => `${el.tagName}.${String(el.className).slice(0, 80)}`)
        );
        expect(wide, `${name} scrolls sideways`).toEqual([]);
        if (!SHOTS) return;
        await page.screenshot({ path: `${SHOTS}/${info.project.name}-${scheme}-${name}.png` });
      };
      return { page, context, errors, look, phone };
    };

    /** The PM's Meetings page, with the drawer of the one meeting that matches ``mark``. */
    const openForPm = async (page: Page, mark: string) => {
      await page.goto("/pm/meetings");
      await page.getByPlaceholder("Search meetings or people...").fill(mark);
      // A row on a desktop, a card on a phone: either one opens the drawer.
      const inspect = page.getByText("Inspect", { exact: true }).locator("visible=true");
      await expect(inspect).toHaveCount(1);
      await inspect.click();
      return page.getByRole("dialog");
    };

    /** Enters a past meeting on a free day and waits for its page. */
    const enterPast = async (page: Page, family: "1-on-1" | "Squad") => {
      const token = await fetchApiToken(LM);
      const days = new Set<string>();
      // Page by page: a day that is taken would open its meeting, already filled in.
      for (let url: string | null = `${API}/meetings/`; url; ) {
        const answer = await page.request.get(url, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const body = (await answer.json()) as {
          results: { occurred_on: string }[];
          next: string | null;
        };
        for (const row of body.results) days.add(row.occurred_on);
        url = body.next;
      }
      const day = new Date();
      do day.setDate(day.getDate() - 1);
      while (days.has(day.toISOString().slice(0, 10)));
      const date = day.toISOString().slice(0, 10);
      // Squad meetings are entered on their own tab.
      await page.goto(`/tl-scorecard?tab=${family === "Squad" ? "evidence" : "meetings"}`);
      await page.getByRole("button", { name: "Enter a past meeting" }).click();
      const dialog = page.getByRole("dialog");
      if (family === "1-on-1") {
        await dialog.getByRole("combobox").click();
        await page.getByRole("option").first().click();
      }
      await dialog.locator("#start-date").fill(date);
      await dialog.locator("#start-time").fill("10:00");
      await dialog.getByRole("button", { name: "Open meeting" }).click();
      await page.waitForURL(/\/tl-scorecard\/meetings\/\d+$/);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      return { id: Number(page.url().split("/").pop()), date };
    };
    /** The page scrolls inside the app shell, not in the window. */
    const toTop = (page: Page) =>
      page.evaluate(() => {
        for (let el = document.querySelector("h1")!.parentElement; el; el = el.parentElement)
          el.scrollTop = 0;
      });
    /** "Mark done: task 3" for the box "Task 3": the number survives a new row after it. */
    const closeName = async (box: Locator) =>
      `Mark done: ${((await box.getAttribute("aria-label")) ?? "").toLowerCase()}`;
    /** It stays on the screen, so on a phone it may not take the page away. */
    const shortHeader = async (page: Page) => {
      const box = await page
        .locator("header")
        .filter({ has: page.locator("h1") })
        .boundingBox();
      expect(box!.height).toBeLessThan(120);
    };
    /** On a phone the bar goes when there is nothing left to share. */
    const isShared = async ({ page, phone }: { page: Page; phone: boolean }) => {
      await expect(
        page.getByText("Shared on time").or(page.getByText("Shared late"))
      ).toBeVisible();
      await expect(page.getByRole("button", { name: "Shared", exact: true })).toHaveCount(
        phone ? 0 : 1
      );
      await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    };
    const saved = (page: Page) =>
      expect(page.locator("header").getByText(/^Saved \d/)).toBeVisible({ timeout: 10_000 });

    test("one-on-one: write, reload, share, read", async ({ browser }, info) => {
      const mark = `W${Date.now()}`;
      const lm = await signIn(browser, info, LM);
      const { page, look } = lm;
      await page.goto("/tl-scorecard?tab=meetings");
      await expect(page.getByRole("heading", { name: "All meetings" })).toBeVisible();
      await look("meetings-tab");
      const { id } = await enterPast(page, "1-on-1");
      await expect(page.locator("fieldset [aria-pressed=true]")).toHaveCount(0);
      await look("one-on-one-empty");
      if (lm.phone) await shortHeader(page);

      await page
        .getByRole("group", { name: /^Workload/ })
        .getByRole("button", { name: "4" })
        .click();
      await page.getByRole("button", { name: "IDLE risk" }).click();
      const workload = page.getByRole("textbox", { name: /^Workload, Standby/ });
      await workload.fill(`- ${mark} first point\n• second point`);
      await workload.press("Tab");
      await saved(page);
      // Typed and reloaded at once: the copy of this tab brings it back.
      page.once("dialog", (dialog) => dialog.accept());
      const blockers = page.getByRole("textbox", { name: /^Blockers/ });
      await blockers.pressSequentially("Typed just before a reload");
      await page.reload();
      await expect(blockers).toHaveValue("Typed just before a reload");
      await expect(workload).toHaveValue(`${mark} first point\nsecond point`);
      await saved(page);

      const add = page.getByRole("textbox", { name: "New task" });
      await add.fill(`${mark} call the client`);
      await add.press("Enter");
      const last = page.getByRole("textbox", { name: /^Task \d+$/ }).last();
      await expect(last).toHaveValue(`${mark} call the client`);
      const row = page.locator("li").filter({
        has: page.getByRole("button", { name: await closeName(last), exact: true }),
      });
      await row.getByRole("button", { name: "Flag for PM" }).click();
      await expect(row.getByRole("button", { pressed: true, name: "Flag for PM" })).toBeVisible();
      await row.getByRole("combobox").click();
      await page.getByRole("option").nth(1).click();
      await row.getByRole("button", { name: "In progress" }).click();

      const secret = page.getByRole("textbox", { name: "Key signals" });
      await secret.fill(`${mark} SECRET`);
      const kept = await page.evaluate(() =>
        JSON.stringify([{ ...sessionStorage }, { ...localStorage }])
      );
      expect(kept).not.toContain("SECRET");
      await secret.press("Tab");
      await page.getByRole("checkbox", { name: "I need to escalate something" }).click();
      await page.getByRole("textbox", { name: "Topic to escalate" }).fill(`${mark} SECRET topic`);
      await page.getByRole("textbox", { name: "Topic to escalate" }).press("Tab");
      await page.waitForTimeout(400);
      await look("one-on-one-private");
      await page.reload();
      await expect(secret).toHaveValue(`${mark} SECRET`);
      await workload.scrollIntoViewIfNeeded();
      await look("one-on-one-filled");

      await page.getByRole("button", { name: /^Share with (?!Project|HBPR)/ }).click();
      await look("one-on-one-share");
      await page
        .getByRole("dialog")
        .getByRole("button", { name: /^Share with/ })
        .click();
      await isShared(lm);

      const employee = await signIn(browser, info, EMPLOYEE);
      await employee.page.goto("/my-records");
      await employee.page.getByRole("tab", { name: "1-on-1 feedback" }).click();
      const minutes = employee.page
        .locator("li:has(time)")
        .filter({ hasText: `${mark} call the client` });
      // Tasks only (2026-12-29): no discussion, pulse or load.
      await expect(minutes).toContainText("Next action points");
      await expect(minutes).not.toContainText(
        /first point|pulse|idle|allocation|Flagged for|SECRET/i
      );
      await minutes.scrollIntoViewIfNeeded();
      await employee.look("employee-minutes");

      const pm = await signIn(browser, info, PM, /404/);
      const pmRead = async () => {
        const token = await fetchApiToken(PM);
        const answer = await pm.page.request.get(`${API}/pm/records/?search=${mark}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        return (await answer.json()).count as number;
      };
      expect(await pmRead()).toBe(0);
      await page.getByRole("button", { name: "Share with Project Manager" }).click();
      await expect(
        page.getByRole("button", { name: "Stop sharing with Project Manager" })
      ).toBeVisible();
      expect(await pmRead()).toBe(1);
      await openForPm(pm.page, mark);
      // The PM reads what the employee does not: the allocation and what is escalated.
      const read = pm.page.getByRole("dialog");
      await expect(read).toContainText(/Allocation\s*IDLE risk/);
      await expect(read).toContainText("Flagged for you");
      await expect(read).not.toContainText("SECRET");
      await pm.look("pm-records");
      await pm.page.keyboard.press("Escape");
      await expect(pm.page.getByRole("dialog")).toHaveCount(0);
      await pm.look("pm-meetings");

      await page.getByRole("button", { name: "Stop sharing with Project Manager" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Stop sharing" }).click();
      await expect(page.getByRole("button", { name: "Share with Project Manager" })).toBeVisible();
      expect(await pmRead()).toBe(0);

      await workload.fill(`${mark} changed later`);
      await workload.press("Tab");
      await expect(page.getByText(/^Changed since you shared it/)).toBeVisible();
      await toTop(page);
      await look("one-on-one-edited");
      await page.getByRole("button", { name: "Share again" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Share again" }).click();
      await expect(page.getByText(/^Changed since you shared it/)).toHaveCount(0);

      // Shared, so it cannot be discarded: the dialog says why.
      await page.getByRole("button", { name: "More actions" }).click();
      await page.getByRole("menuitem", { name: "Discard meeting" }).click();
      await expect(page.getByRole("dialog").getByRole("alert")).toContainText("was shared");
      await expect(
        page.getByRole("dialog").getByRole("button", { name: "Discard meeting" })
      ).toBeDisabled();
      await page.keyboard.press("Escape");

      // From the table back to the page.
      await page.getByRole("link", { name: "Back to meetings" }).click();
      await page.getByRole("button", { name: "1-on-1", exact: true }).click();
      await expect(page).toHaveURL(/family=one_on_one/);
      expect(id).toBeGreaterThan(0);
      for (const { errors } of [lm, employee, pm]) expect(errors).toEqual([]);
      for (const { context } of [lm, employee, pm]) await context.close();
    });

    test("squad: attendance, topics, note, Share for the squad, the PM and HBPR at the deadline", async ({
      browser,
    }, info) => {
      const mark = `S${Date.now()}`;
      const lm = await signIn(browser, info, LM);
      const { page, look } = lm;
      await enterPast(page, "Squad");
      const people = page.getByRole("group", { name: "Attendance", exact: true });
      const first = people.getByRole("button", { name: /: (not recorded|absent|present)/ }).first();
      await first.click();
      await expect(first).toHaveAccessibleName(/: present$/);
      await first.click();
      await expect(first).toHaveAccessibleName(/: absent$/);
      for (const reason of ["Shift or standby", "Client work", "Other", "Leave"]) {
        await page
          .getByRole("group", { name: /^Why/ })
          .getByRole("button", { name: reason })
          .click();
        await expect(first).toHaveAccessibleName(
          `${(await first.innerText()).trim()}: absent, ${reason}`
        );
      }
      // The Project Manager and the HBPR are listed from the start, attendance not recorded.
      const hrbp = people.getByRole("button", { name: /\(HBPR\): / });
      await expect(hrbp).toHaveAccessibleName(/: not recorded$/);
      await hrbp.click();
      await expect(people.getByRole("button", { name: /\(HBPR\): present/ })).toBeVisible();

      await page.getByRole("textbox", { name: /^Priorities/ }).fill(`${mark} migration`);
      const topics = page.getByRole("group", { name: "Format" }).first();
      const summary = page.getByRole("textbox", { name: "Rotating Topic" });
      if (await topics.locator("[aria-pressed=true]").count())
        await topics.locator("[aria-pressed=true]").click();
      await topics.getByRole("button", { name: "Knowledge sharing" }).click();
      await summary.fill("Lesson A");
      await topics.getByRole("button", { name: "Improvement" }).click();
      await expect(summary).toHaveValue("");
      await summary.fill("Runbook B");
      await topics.getByRole("button", { name: "Knowledge sharing" }).click();
      await expect(summary).toHaveValue("Lesson A");
      await page
        .getByRole("region", { name: "Next squad meeting (optional)" })
        .getByRole("group", { name: "Format" })
        .getByRole("button", { name: "Improvement" })
        .click();
      await page.getByRole("textbox", { name: "Topic", exact: true }).fill("Backups");
      // On a meeting that carried a presenter the box is already open.
      const presenter = page.getByRole("textbox", { name: "Presenter (optional)" });
      if (!(await presenter.isVisible())) {
        await page.getByRole("button", { name: "Add presenter" }).click();
        await expect(presenter).toBeFocused();
      }
      await presenter.fill("Ana");
      const mood = page.getByRole("group", { name: /^How is the team feeling today/ });
      await mood.getByRole("button", { name: "4" }).click();
      const note = page.getByRole("textbox", { name: "Note for your Project Manager" });
      await note.fill(`${mark} note`);
      await saved(page);
      await look("squad-note");
      await toTop(page);
      await look("squad-filled");

      const token = await fetchApiToken(PM);
      const pmRows = async () =>
        (
          await (
            await page.request.get(`${API}/pm/records/?search=${mark}`, {
              headers: { Authorization: `Bearer ${token}` },
            })
          ).json()
        ).results as { pm_note: string | null; shared_summary: string | null }[];
      expect(await pmRows()).toEqual([]); // written, not sent
      await page.getByRole("button", { name: "Send note" }).click();
      await expect(page.getByText(/can read this note/)).toBeVisible();
      await expect.poll(async () => (await pmRows())[0]?.pm_note).toBe(`${mark} note`);
      expect((await pmRows())[0].shared_summary).toBeNull();

      // Share is for the squad; the PM and HBPR get the report at its deadline (ruling 2026-12-29).
      await expect(page.getByRole("button", { name: /Project Manager$/ })).toHaveCount(0);
      await page.getByRole("button", { name: "Share minutes" }).click();
      await look("squad-share");
      await page.getByRole("dialog").getByRole("button", { name: "Share minutes" }).click();
      await isShared(lm);
      expect((await pmRows())[0].shared_summary).toBeNull();

      const id = Number(page.url().split("/").pop());
      django(
        "from django.utils import timezone; from plugins.tl_scorecard.models import Meeting;" +
          `Meeting.objects.filter(pk=${id}).update(release_due_at=timezone.now())`
      );
      await expect
        .poll(async () => (await pmRows())[0]?.shared_summary)
        .toContain(`${mark} migration`);
      await page.reload();
      await expect(page.getByText("Shared with E2E ProjectManager.")).toBeVisible();
      const released = page.getByRole("group", { name: "Report as released" });
      await released.getByText("Report as released").click();
      await expect(released).toContainText(`${mark} migration`);
      await look("squad-locked");

      const pm = await signIn(browser, info, PM);
      await pm.page.goto("/pm/meetings");
      await pm.page.getByText("Inspect").locator("visible=true").first().click();
      await expect(pm.page.getByRole("dialog")).toContainText(`${mark} migration`);
      await pm.look("pm-squad-minutes");
      await pm.page.keyboard.press("Escape");
      const [workbook] = await Promise.all([
        pm.page.waitForEvent("download"),
        pm.page.getByRole("button", { name: "Export Excel" }).click(),
      ]);
      expect(workbook.suggestedFilename()).toMatch(/^pm-meetings-.*\.xlsx$/);

      const hbpr = await page.request.get(`${API}/meetings/?page_size=100`, {
        headers: { Authorization: `Bearer ${await fetchApiToken(HBPR)}` },
      });
      const forHbpr = (await hbpr.json()).results as { shared_summary: string }[];
      expect(forHbpr.map((row) => row.shared_summary).join()).toContain(`${mark} migration`);

      const employee = await signIn(browser, info, EMPLOYEE);
      await employee.page.goto("/my-records");
      await employee.page.getByRole("tab", { name: "Squad meetings" }).click();
      const minutes = employee.page
        .locator("li:has(time)")
        .filter({ hasText: `${mark} migration` });
      await expect(minutes).toContainText("Lesson A");
      await expect(minutes).not.toContainText(/Runbook B|Flagged for|note/);
      await employee.look("employee-squad");

      // The Project Manager's part can be stopped alone, and for a released report that is final.
      await look("squad-shared-status");
      await page.getByRole("button", { name: "Stop sharing with E2E ProjectManager" }).click();
      const stop = page.getByRole("dialog", { name: "Stop sharing with E2E ProjectManager?" });
      await look("squad-stop-sharing");
      await stop.getByRole("button", { name: "Stop sharing" }).click();
      await expect(page.getByText("E2E ProjectManager cannot read these minutes.")).toBeVisible();
      expect((await pmRows())[0].shared_summary).toBeNull();
      await employee.page.reload();
      await employee.page.getByRole("tab", { name: "Squad meetings" }).click();
      await expect(minutes).toContainText("Lesson A");
      await look("squad-stopped");
      for (const { errors } of [lm, employee, pm]) expect(errors).toEqual([]);
      for (const { context } of [lm, employee, pm]) await context.close();
    });

    test("a carried task is checked, with a reason when not done, before sharing", async ({
      browser,
    }, info) => {
      const mark = `C${Date.now()}`;
      const lm = await signIn(browser, info, LM, /400/);
      const { page, look } = lm;
      await enterPast(page, "1-on-1");
      const add = page.getByRole("textbox", { name: "New task" });
      await add.fill(`${mark} order the laptop`);
      await add.press("Enter");
      await expect(page.getByRole("textbox", { name: "Task 1" })).toBeVisible();

      await page.goto("/tl-scorecard?tab=meetings");
      await page.getByRole("button", { name: "Start meeting" }).click();
      await page.getByRole("dialog").getByRole("combobox").click();
      await page.getByRole("option").first().click();
      await page.getByRole("dialog").getByRole("button", { name: "Start meeting" }).click();
      await page.waitForURL(/\/tl-scorecard\/meetings\/\d+$/);
      const check = page.getByRole("group", { name: "Check of task 1" });
      await expect(check).toContainText("Check before sharing:");
      await check.getByRole("button", { name: "Still open" }).click();
      const why = page.getByRole("textbox", { name: "Why is task 1 not done?" });
      await why.fill(`${mark} waiting for the supplier`);
      await look("task-reason");
      await page.getByRole("button", { name: "Save reason" }).click();
      await expect(check).toContainText("Checked:");
      await page.reload();
      await expect(why).toHaveValue(`${mark} waiting for the supplier`);
      await check.getByRole("button", { name: "Done" }).click();
      await expect(why).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Mark done: task 1" })).toHaveCount(0);
      await look("task-done");
      expect(lm.errors).toEqual([]);
      await lm.context.close();
    });

    test("two tabs, offline private notes, discard", async ({ browser }, info) => {
      const mark = `T${Date.now()}`;
      const lm = await signIn(browser, info, LM, /409|ERR_INTERNET_DISCONNECTED|ERR_FAILED/);
      const { page, look, context } = lm;
      // Today's: an action of an older day is also listed in the shared meetings after it.
      await page.goto("/tl-scorecard?tab=meetings");
      await page.getByRole("button", { name: "Start meeting" }).click();
      await page.getByRole("dialog").getByRole("combobox").click();
      await page.getByRole("option").first().click();
      await page.getByRole("dialog").getByRole("button", { name: "Start meeting" }).click();
      await page.waitForURL(/\/tl-scorecard\/meetings\/\d+$/);
      const id = Number(page.url().split("/").pop());
      const other = await context.newPage();
      await other.goto(`/tl-scorecard/meetings/${id}`);
      const growth = (tab: Page) => tab.getByRole("textbox", { name: /^Two-Way/ });
      const blockers = (tab: Page) => tab.getByRole("textbox", { name: /^Blockers/ });
      await expect(growth(other)).toBeVisible();

      // Another field merges in silence; the same field asks.
      await blockers(page).fill(`${mark} from the first tab`);
      await blockers(page).press("Tab");
      await saved(page);
      await growth(page).fill(`${mark} first`);
      await growth(page).press("Tab");
      await saved(page);
      await growth(other).fill(`${mark} second`);
      await growth(other).press("Tab");
      const notice = other.getByRole("region", { name: "Changed somewhere else too" });
      await expect(notice).toContainText(`${mark} first`);
      await expect(blockers(other)).toHaveValue(`${mark} from the first tab`);
      await other.getByRole("button", { name: "Show both versions" }).click();
      await expect(notice).toBeInViewport();
      if (SHOTS)
        await other.screenshot({ path: `${SHOTS}/${info.project.name}-${scheme}-conflict.png` });
      if (lm.phone) await shortHeader(other);
      await notice.getByRole("button", { name: /^Keep mine/ }).click();
      await expect(notice).toHaveCount(0);
      await saved(other);
      await other.close();

      // Offline, nothing in the browser keeps a private note: leaving asks first.
      await context.setOffline(true);
      const secret = page.getByRole("textbox", { name: "Key signals" });
      await secret.fill(`${mark} OFFLINE SECRET`);
      await secret.press("Tab");
      await expect(page.getByText("Offline, will retry").last()).toBeVisible();
      await page.getByRole("link", { name: "Back to meetings" }).click();
      const leaving = page.getByRole("dialog", { name: "Leave without saving?" });
      await expect(leaving).toBeVisible();
      await look("leave-offline");
      await leaving.getByRole("button", { name: "Cancel" }).click();
      await context.setOffline(false);
      await page
        .getByRole("button", { name: "Retry" })
        .last()
        .click({ timeout: 3_000 })
        .catch(() => {});
      await page.getByRole("link", { name: "Back to meetings" }).click();
      await page.waitForURL(/tab=meetings/);
      await page.goto(`/tl-scorecard/meetings/${id}`);
      await expect(secret).toHaveValue(`${mark} OFFLINE SECRET`);

      const add = page.getByRole("textbox", { name: "New task" });
      await add.fill("Goes with the meeting");
      await add.press("Enter");
      const item = page.getByRole("textbox", { name: /^Task \d+$/ }).last();
      await expect(item).toHaveValue("Goes with the meeting");
      const close = await closeName(item);
      await page.getByRole("button", { name: close, exact: true }).click();
      await page
        .getByRole("button", { name: close.replace("Mark done:", "Reopen"), exact: true })
        .click();
      await expect(item).toHaveValue("Goes with the meeting");
      await add.fill("A typing mistake");
      await add.press("Enter");
      await expect(item).toHaveValue("A typing mistake");
      await page
        .getByRole("button", { name: /^Delete task/ })
        .last()
        .click();
      const sure = page.getByRole("dialog", { name: "Delete this task?" });
      await expect(sure).toContainText("A typing mistake");
      await look("delete-action");
      await sure.getByRole("button", { name: "Delete task" }).click();
      await expect(sure).toHaveCount(0);
      await expect(add).toBeFocused();
      await expect(item).toHaveValue("Goes with the meeting");

      await page.getByRole("button", { name: "More actions" }).click();
      await page.getByRole("menuitem", { name: "Discard meeting" }).click();
      const dialog = page.getByRole("dialog", { name: "Discard this meeting?" });
      await expect(dialog.getByText("Goes with the meeting").first()).toBeVisible();
      await look("discard");
      await dialog.getByRole("button", { name: "Discard meeting" }).click();
      await page.waitForURL(/tab=meetings/);
      expect(lm.errors).toEqual([]);
      const gone = await context.newPage();
      await gone.goto(`/tl-scorecard/meetings/${id}`);
      await expect(gone.getByText("This meeting is not available")).toBeVisible();
      await context.close();
    });

    test("a lost answer and a sign-out: no text comes back or stays", async ({ browser }, info) => {
      const lm = await signIn(browser, info, LM, /409|401|ERR_FAILED|ERR_INTERNET_DISCONNECTED/);
      const { page, context } = lm;
      const { id } = await enterPast(page, "1-on-1");
      const door = `**/live-meetings/${id}/`;
      const growth = page.getByRole("textbox", { name: /^Two-Way/ });
      const stored = async () => {
        const answer = await page.request.get(`${API}/live-meetings/${id}/`, {
          headers: { Authorization: `Bearer ${await fetchApiToken(LM)}` },
        });
        return (await answer.json()).sections.growth as string[];
      };
      // B1: the second save is stored but its answer is lost; then the words are taken back.
      await growth.fill("One");
      await expect.poll(stored).toEqual(["One"]);
      await page.route(
        door,
        async (route) => {
          await route.fetch();
          await route.abort();
        },
        { times: 1 }
      );
      await growth.fill("One two");
      await expect.poll(stored).toEqual(["One two"]);
      await growth.fill("One");
      await expect.poll(stored, { timeout: 15_000 }).toEqual(["One"]);
      await expect(growth).toHaveValue("One");

      const drafts = (tab: Page) =>
        tab.evaluate(() => Object.keys(sessionStorage).filter((key) => key.includes(":draft:")));
      // N8: a sign-out in another tab clears the copy of this one.
      const other = await context.newPage();
      await other.goto("/tl-scorecard?tab=meetings");
      await expect(other.getByRole("heading", { name: "All meetings" })).toBeVisible();
      await page.route(door, (route) => route.abort());
      await growth.fill("Unsaved words");
      await expect.poll(() => drafts(page)).toHaveLength(1);
      await other.evaluate(() => localStorage.setItem("engtracker:signed-out", `${Date.now()}`));
      await expect.poll(() => drafts(page)).toHaveLength(0);
      await growth.fill("Still typing after it");
      await page.waitForTimeout(300);
      expect(await drafts(page)).toHaveLength(0);
      await other.close();
      await page.unroute(door);

      // B2: the save itself finds that the session has ended.
      page.once("dialog", (dialog) => dialog.accept());
      await page.goto(`/tl-scorecard/meetings/${id}`);
      await expect(growth).toBeVisible(); // the refresh of this page load is over
      await page.route("**/api/auth/token/refresh/", (route) =>
        route.fulfill({ status: 401, json: { detail: "ended" } })
      );
      await page.route(door, (route) =>
        route.request().method() === "PATCH"
          ? route.fulfill({ status: 401, json: { detail: "ended" } })
          : route.fallback()
      );
      page.on("dialog", (dialog) => void dialog.accept().catch(() => {}));
      await growth.fill("Words of an ended session");
      await expect(page).toHaveURL(/\/login/, { timeout: 15_000 });
      await expect(page.locator("#username")).toBeVisible();
      expect(await drafts(page)).toHaveLength(0);
      await context.close();
    });

    test("every way out keeps or asks about what was typed", async ({ browser }, info) => {
      test.setTimeout(180_000);
      const mark = `X${Date.now()}`;
      const lm = await signIn(browser, info, LM, /ERR_FAILED/);
      const { page, look, phone } = lm;
      await page.route(/\/notifications\/notifications\/(\?|$)/, async (route) => {
        await route.fulfill({
          json: [
            {
              id: 1,
              title: "Exit alert",
              message: "Opens the leave page",
              link: "/leave",
              is_read: true,
              created_at: new Date().toISOString(),
            },
          ],
        });
      });
      const { id, date } = await enterPast(page, "Squad");
      const here = new RegExp(`/tl-scorecard/meetings/${id}$`);
      const account = async (item: string) => {
        if (phone) await page.getByRole("button", { name: "Open menu" }).click();
        const trigger = page.locator('button[aria-label^="Account menu,"]');
        await trigger.focus();
        await page.keyboard.press("Enter");
        await page.getByRole("menuitem", { name: item }).click();
      };
      const exits: Record<string, () => Promise<unknown>> = {
        back: () => page.evaluate(() => window.history.back()),
        palette: async () => {
          await page.keyboard.press("Control+k");
          await page.getByRole("dialog").getByRole("combobox").fill("calendar");
          await page.getByRole("option").first().click();
        },
        ...(phone
          ? {}
          : {
              search: async () => {
                await page.getByRole("searchbox", { name: "Search pages" }).fill("calendar");
                await page.keyboard.press("Enter");
              },
            }),
        settings: () => account("Settings"),
        alert: async () => {
          await page
            .getByRole("button", { name: "Notifications", exact: true })
            .locator("visible=true")
            .click();
          await page.getByText("Exit alert").click();
        },
        logout: () => account("Log out"),
      };
      const note = page.getByRole("textbox", { name: "Note for your Project Manager" });
      const add = page.getByRole("textbox", { name: "New task" });
      const question = page.getByRole("dialog", { name: "Leave without saving?" });

      // An unsent note: each exit asks, and Cancel leaves the page as it was.
      await note.fill(`${mark} half a note`);
      for (const [name, exit] of Object.entries(exits)) {
        await test.step(`note, ${name}`, async () => {
          await exit();
          await expect(question).toBeVisible();
          if (name === "back") await look("leave-by-back");
          await question.getByRole("button", { name: "Cancel" }).click();
          await expect(question).toHaveCount(0);
          await expect(page).toHaveURL(here);
          await expect(note).toHaveValue(`${mark} half a note`);
          // The menu of the phone is still open behind the question.
          if (phone && (name === "settings" || name === "logout")) await page.mouse.click(380, 400);
        });
      }
      await exits.back();
      await question.getByRole("button", { name: "Leave and lose it" }).click();
      await page.waitForURL(/tab=evidence/);

      // Words in the box of a new action: each exit saves them and then goes.
      const texts = async () => {
        const answer = await page.request.get(`${API}/live-meetings/${id}/`, {
          headers: { Authorization: `Bearer ${await fetchApiToken(LM)}` },
        });
        return ((await answer.json()).action_items as { text: string }[]).map(({ text }) => text);
      };
      for (const [name, exit] of Object.entries(exits)) {
        await test.step(`action, ${name}`, async () => {
          if (!here.test(page.url())) {
            await page.goto("/tl-scorecard?tab=evidence");
            const day = date.split("-").reverse().join("/");
            await page.getByRole("button", { name: `Open squad meeting of ${day}` }).click();
          }
          await expect(add).toBeVisible();
          await add.fill(`${mark} by ${name}`);
          await exit();
          await expect(page).not.toHaveURL(here);
          expect(await texts()).toContain(`${mark} by ${name}`);
        });
      }
      await expect(page).toHaveURL(/\/login/);
      expect(lm.errors).toEqual([]);
      await lm.context.close();
    });

    test("an action still being created: leaving and sharing wait for it", async ({
      browser,
    }, info) => {
      const mark = `C${Date.now()}`;
      const lm = await signIn(browser, info, LM, /ERR_FAILED/);
      const { page } = lm;
      const { id } = await enterPast(page, "1-on-1");
      const here = new RegExp(`/tl-scorecard/meetings/${id}$`);
      await page.getByRole("textbox", { name: /^Workload, Standby/ }).fill(mark);
      const add = page.getByRole("textbox", { name: "New task" });
      const shared: string[] = [];
      page.on("request", (request) => {
        if (request.method() === "POST" && request.url().endsWith("/share/"))
          shared.push(request.url());
      });
      await page.route("**/action-items/", async (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        await new Promise((done) => setTimeout(done, 1_500));
        await route.abort();
      });

      await add.fill(`${mark} action`);
      await page.getByRole("link", { name: "Back to meetings" }).click();
      const question = page.getByRole("dialog", { name: "Leave without saving?" });
      await expect(question).toBeVisible();
      await question.getByRole("button", { name: "Cancel" }).click();
      await expect(page).toHaveURL(here);
      await expect(add).toHaveValue(`${mark} action`);

      await page.getByRole("button", { name: /^Share with (?!Project|HBPR)/ }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("button", { name: /^Share with/ }).click();
      await expect(dialog.getByRole("alert")).toContainText("nothing was shared");
      expect(shared).toEqual([]);
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(add).toHaveValue(`${mark} action`);

      await page.unroute("**/action-items/");
      await page.getByRole("button", { name: /^Share with (?!Project|HBPR)/ }).click();
      await dialog.getByRole("button", { name: /^Share with/ }).click();
      await isShared(lm);
      await expect(page.getByRole("textbox", { name: /^Task \d+$/ }).last()).toHaveValue(
        `${mark} action`
      );
      expect(shared).toHaveLength(1);
      expect(lm.errors).toEqual([]);
      await lm.context.close();
    });

    test("copy and PDF hold the shared version, for each reader", async ({ browser }, info) => {
      test.setTimeout(180_000);
      const mark = `P${Date.now()}`;
      const lm = await signIn(browser, info, LM);
      const { page, look, context } = lm;
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const { id } = await enterPast(page, "1-on-1");
      const menu = async (item: string) => {
        await page.getByRole("button", { name: "More actions" }).click();
        return page.getByRole("menuitem", { name: item });
      };
      await expect(await menu("Copy minutes")).toBeDisabled();
      await expect(page.getByRole("menuitem", { name: "Download PDF" })).toBeDisabled();
      await expect(page.getByText(/^Share the minutes first/)).toBeVisible();
      await look("copy-before-share");
      await page.keyboard.press("Escape");

      // Long enough for a second page.
      const lines = (name: string) =>
        Array.from(
          { length: 12 },
          (_, i) => `${mark} ${name} ${i + 1} ${"long words ".repeat(38)}`
        );
      await page.getByRole("button", { name: "IDLE risk" }).click();
      for (const name of [/^Workload, Standby/, /^Blockers/, /^Two-Way/]) {
        const box = page.getByRole("textbox", { name });
        await box.fill(lines("point").join("\n"));
        await box.press("Tab");
      }
      const secret = page.getByRole("textbox", { name: "Key signals" });
      await secret.fill(`${mark} SECRET`);
      await secret.press("Tab");
      const add = page.getByRole("textbox", { name: "New task" });
      await add.fill(`${mark} call the client`);
      await add.press("Enter");
      await saved(page);
      await page.getByRole("button", { name: /^Share with (?!Project|HBPR)/ }).click();
      await page
        .getByRole("dialog")
        .getByRole("button", { name: /^Share with/ })
        .click();
      await isShared(lm);
      const growth = page.getByRole("textbox", { name: /^Two-Way/ });
      await growth.fill(`${mark} NOT SHARED`);
      await growth.press("Tab");
      await expect(page.getByText(/^Changed since you shared it/)).toBeVisible();

      await (await menu("Copy minutes")).click();
      await expect(page.getByText("Minutes copied")).toBeVisible();
      const [html, plain] = await page.evaluate(async () => {
        const [item] = await navigator.clipboard.read();
        return Promise.all(
          ["text/html", "text/plain"].map(async (type) => (await item.getType(type)).text())
        );
      });
      expect(html).toContain("<h3>");
      for (const text of [html, plain]) {
        expect(text).toContain(`${mark} point 1`);
        expect(text).toContain(`${mark} call the client`);
        expect(text).not.toMatch(/SECRET|NOT SHARED|IDLE/);
      }

      /** Clicks a download and keeps the file when pictures are wanted. */
      const pdf = async (on: Page, click: () => Promise<void>, name: string) => {
        const [download] = await Promise.all([
          on.waitForEvent("download", { timeout: 60_000 }),
          click(),
        ]);
        expect(download.suggestedFilename()).toMatch(/^meeting-minutes-.*\.pdf$/);
        const file = `${SHOTS ?? info.outputDir}/${info.project.name}-${scheme}-${name}.pdf`;
        await download.saveAs(file);
      };
      await look("shared-menu");
      await pdf(page, async () => (await menu("Download PDF")).click(), "author");

      const employee = await signIn(browser, info, EMPLOYEE);
      await employee.page.goto("/my-records");
      await employee.page.getByRole("tab", { name: "1-on-1 feedback" }).click();
      const mine = employee.page
        .locator("li:has(time)")
        .filter({ hasText: `${mark} call the client` });
      await expect(mine).not.toContainText(`${mark} point 1 `);
      await pdf(
        employee.page,
        () => mine.getByRole("button", { name: "Download PDF" }).click(),
        "employee"
      );

      // A 1-on-1 is for the Project Manager only; the HBPR is offered nothing and refused.
      await expect(page.getByRole("button", { name: "Share with HBPR" })).toHaveCount(0);
      await page.getByRole("button", { name: "Share with Project Manager" }).click();
      const stop = page.getByRole("button", { name: "Stop sharing with Project Manager" });
      await expect(stop).toBeVisible();

      const hbpr = await signIn(browser, info, HBPR, /403|404/);
      await hbpr.page.goto("/hbpr?view=shared");
      await expect(hbpr.page.getByRole("tab", { name: "Overview" })).toHaveAttribute(
        "aria-selected",
        "true"
      );
      await expect(hbpr.page.getByRole("tab", { name: "Shared 1-on-1s" })).toHaveCount(0);
      const hbprHeaders = { Authorization: `Bearer ${await fetchApiToken(HBPR)}` };
      const printed = await hbpr.page.request.post(new URL("/api/exports/pdf/", API).href, {
        headers: hbprHeaders,
        data: { kind: "tl_scorecard.meeting", params: { meeting: id } },
      });
      expect(printed.status()).toBe(403);
      const direct = await hbpr.page.request.get(`${API}/meetings/${id}/`, {
        headers: hbprHeaders,
      });
      expect(direct.status()).toBe(404);

      const pm = await signIn(browser, info, PM, /403|404/);
      const read = await openForPm(pm.page, mark);
      await expect(read).toContainText(/Allocation\s*IDLE risk/);
      await expect(read).toContainText(`${mark} point 1`);
      await expect(read).not.toContainText(/SECRET|NOT SHARED|private/i);
      await pm.look("pm-minutes");
      const button = read.getByRole("button", { name: "Download PDF" });
      await pdf(pm.page, () => button.click(), "pm");
      // Stopped while the window is still open: no more PDF, and gone after a reload.
      await stop.click();
      await page.getByRole("dialog").getByRole("button", { name: "Stop sharing" }).click();
      await expect(page.getByRole("button", { name: "Share with Project Manager" })).toBeVisible();
      await button.click();
      await expect(pm.page.getByText("PDF export failed")).toBeVisible();
      await pm.page.reload();
      await expect(pm.page.getByText(`${mark} point 1 `)).toHaveCount(0);
      for (const { errors } of [lm, employee, hbpr, pm]) expect(errors).toEqual([]);
      for (const { context: open } of [lm, employee, hbpr, pm]) await open.close();
    });

    test("an admin publishes new wording: only later meetings have it", async ({
      browser,
    }, info) => {
      test.setTimeout(180_000);
      const mark = `W${Date.now()}`;
      const headers = { Authorization: `Bearer ${await fetchApiToken(ADMIN)}` };
      const lm = await signIn(browser, info, LM);
      await enterPast(lm.page, "1-on-1");
      const before = lm.page.url();
      const admin = await signIn(browser, info, ADMIN);
      const { page, look } = admin;
      try {
        await page.goto("/admin");
        if (admin.phone) await page.getByRole("button", { name: "Open menu" }).click();
        await page
          .getByRole("navigation", { name: "Admin navigation" })
          .getByText("Meeting templates")
          .click();
        if (admin.phone) await page.getByRole("button", { name: "Close menu" }).click();
        await page.waitForURL(/\/admin\/meeting-templates$/);
        const heading = page.getByRole("textbox", { name: "Heading" }).first();
        await expect(heading).toHaveValue(/^Workload, Standby/);
        await look("templates");
        await heading.fill("");
        await expect(page.getByRole("alert")).toContainText("needs a heading");
        await expect(page.getByRole("button", { name: "Publish" })).toBeDisabled();
        await heading.fill(`${mark} load`);
        await page.getByRole("textbox", { name: "Every month" }).fill(`${mark} question?`);
        const preview = page.getByRole("region", { name: "Preview" });
        await expect(preview).toContainText(`${mark} load`);
        await expect(preview).toContainText(`${mark} question?`);
        await preview.scrollIntoViewIfNeeded();
        await look("templates-preview");
        // Leaving with changes asks.
        await page.evaluate(() => window.history.back());
        const question = page.getByRole("dialog", { name: "Leave without saving?" });
        await question.getByRole("button", { name: "Cancel" }).click();
        await page.getByRole("button", { name: "Publish" }).click();
        await look("templates-publish");
        await page.getByRole("dialog").getByRole("button", { name: "Publish" }).click();
        await expect(page.getByText(/^In use: version \d+/)).toBeVisible();
        await expect(page.getByRole("dialog")).toHaveCount(0);

        await lm.page.reload();
        await expect(lm.page.getByRole("textbox", { name: /^Workload, Standby/ })).toBeVisible();
        await enterPast(lm.page, "1-on-1");
        expect(lm.page.url()).not.toBe(before);
        await expect(lm.page.getByRole("textbox", { name: `${mark} load` })).toBeVisible();
        await lm.look("new-wording");

        await page.getByRole("button", { name: "Restore the original" }).click();
        await expect(heading).toHaveValue(/^Workload, Standby/);
        await page.getByRole("button", { name: "Publish" }).click();
        await page.getByRole("dialog").getByRole("button", { name: "Publish" }).click();
        await expect(page.getByRole("button", { name: "Restore the original" })).toBeDisabled();
        await page.getByRole("button", { name: "Squad meeting" }).click();
        await expect(page.getByRole("textbox", { name: "Heading" })).toHaveCount(4);
        await look("templates-squad");
      } finally {
        // The other tests look for the original headings.
        const rows = await (
          await page.request.get(`${API}/meeting-templates/`, { headers })
        ).json();
        const [{ meeting_type, version, texts, original }] = rows;
        if (JSON.stringify(texts) !== JSON.stringify(original))
          await page.request.post(`${API}/meeting-templates/`, {
            headers,
            data: { meeting_type, version, ...original },
          });
      }
      // HR has no such page and no such API.
      const hrToken = await fetchApiToken(E2E_CREDENTIALS.hr);
      const refused = await page.request.get(`${API}/meeting-templates/`, {
        headers: { Authorization: `Bearer ${hrToken}` },
      });
      expect(refused.status()).toBe(403);
      const hr = await signIn(browser, info, E2E_CREDENTIALS.hr, /403/);
      await hr.page.goto("/admin/meeting-templates");
      await expect(hr.page).not.toHaveURL(/meeting-templates/);
      for (const { errors } of [lm, admin]) expect(errors).toEqual([]);
      for (const { context } of [lm, admin, hr]) await context.close();
    });

    test("schedules: change each cadence, skip every overdue slot", async ({ browser }, info) => {
      const headers = { Authorization: `Bearer ${await fetchApiToken(LM)}` };
      const lm = await signIn(browser, info, LM);
      const { page, look } = lm;
      const team = await (await page.request.get(`${API}/team-members/`, { headers })).json();
      const person = team[0] as { id: number; full_name: string };
      await page.goto("/tl-scorecard?tab=meetings");
      for (const cadence of ["Biweekly", "Monthly", "Weekly"]) {
        await page
          .getByRole("button", { name: `Change the 1-on-1 schedule of ${person.full_name}` })
          // Seeded people can share a full name; either row proves the change.
          .first()
          .click();
        const dialog = page.getByRole("dialog");
        await dialog.getByRole("combobox").first().click();
        await page.getByRole("option", { name: new RegExp(`^${cadence}`, "i") }).click();
        await dialog.getByRole("button", { name: /save/i }).click();
        await expect(dialog).toHaveCount(0);
        await expect(
          page
            .locator("li")
            .filter({ hasText: person.full_name })
            .filter({ hasText: cadence })
            .first()
        ).toBeVisible();
      }
      // A Manager meeting nobody held since the first of the month: a backlog to skip at once.
      const manager = await fetchApiToken(E2E_CREDENTIALS.teamLeader);
      const { user_id } = JSON.parse(
        Buffer.from(manager.split(".")[1], "base64url").toString()
      ) as { user_id: string };
      const plan = await page.request.post(`${API}/meeting-plans/`, {
        headers,
        data: {
          meeting_type: "tl_sync",
          counterparty: Number(user_id),
          cadence: "weekly",
          cadence_day_of_week: 1,
          effective_from: "2026-10-01",
        },
      });
      expect(plan.status()).toBe(200);
      const { id, status } = (await plan.json()) as { id: number; status: string };
      // A skip is kept for good, so a second run on the same database has no backlog left.
      test.skip(status !== "overdue", "the backlog of this database was skipped by an earlier run");
      await page.reload();
      const due = page.getByRole("region", { name: "Due now and next" });
      const slot = due.getByRole("listitem").filter({ hasText: "Manager meeting" });
      await expect(slot).toContainText("Overdue");
      await look("due-list");
      await slot.getByRole("button", { name: /^Skip/ }).click();
      const skip = page.getByRole("dialog");
      await skip.getByRole("textbox").fill("Client outage");
      await skip.getByRole("checkbox", { name: "Skip every overdue one" }).click();
      await look("skip-all");
      await skip.getByRole("button", { name: "Skip meeting" }).click();
      await expect(skip).toHaveCount(0);
      await expect(slot.getByText("Overdue")).toHaveCount(0);
      await page.getByRole("heading", { name: "1-on-1 schedules" }).scrollIntoViewIfNeeded();
      await look("schedules");
      await page.request.delete(`${API}/meeting-plans/${id}/`, { headers });
      expect(lm.errors).toEqual([]);
      await lm.context.close();
    });

    test("keyboard, a refused field, a final month and a closed year", async ({
      browser,
    }, info) => {
      const lm = await signIn(browser, info, LM, /status of (400|409)/);
      const { page, look } = lm;

      // A final month is said before the meeting exists; the answer names one here.
      const month = "2026-11-01";
      await page.route("**/live-meetings/start-options/", async (route) => {
        const answer = await route.fetch();
        await route.fulfill({
          response: answer,
          json: { ...(await answer.json()), final_months: [month] },
        });
      });
      await page.goto("/tl-scorecard?tab=meetings");
      await page.getByRole("button", { name: "Enter a past meeting" }).click();
      const start = page.getByRole("dialog");
      await start.locator("#start-date").fill("2026-12-01");
      await expect(start.getByText(/is final/)).toHaveCount(0);
      await start.locator("#start-date").fill("2026-11-30");
      await expect(start.getByRole("status")).toContainText(
        "The scorecard of November 2026 is final"
      );
      await look("start-final-month");
      await page.keyboard.press("Escape");

      const { id } = await enterPast(page, "Squad");
      // The keyboard stays in the attendance when "Mark the rest present" goes away.
      const people = page.getByRole("group", { name: "Attendance", exact: true });
      const rest = page.getByRole("button", { name: "Mark the rest present" });
      await rest.focus();
      await page.keyboard.press("Enter");
      await expect(rest).toHaveCount(0);
      await expect(people.getByRole("button", { name: /: present$/ }).first()).toBeFocused();
      // The HBPR is listed already, but only members are marked in bulk.
      await expect(people.getByRole("button", { name: /\(HBPR\): not recorded/ })).toBeVisible();
      await look("attendance-focus");

      // Close and Reopen are one place; a refused delete gives the keyboard back.
      await page.route("**/action-items/*/", (route) =>
        route.request().method() === "DELETE"
          ? route.fulfill({ status: 409, json: { detail: "Close the item instead." } })
          : route.fallback()
      );
      const add = page.getByRole("textbox", { name: "New task" });
      await add.fill("For the keyboard");
      await add.press("Enter");
      const item = page.getByRole("textbox", { name: /^Task \d+$/ }).last();
      await expect(item).toHaveValue("For the keyboard");
      const close = await closeName(item);
      await page.getByRole("button", { name: close, exact: true }).focus();
      await page.keyboard.press("Enter");
      const reopen = page.getByRole("button", {
        name: close.replace("Mark done:", "Reopen"),
        exact: true,
      });
      await expect(reopen).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("button", { name: close, exact: true })).toBeFocused();
      const remove = page.getByRole("button", {
        name: close.replace("Mark done:", "Delete"),
        exact: true,
      });
      await remove.focus();
      await page.keyboard.press("Enter");
      const sure = page.getByRole("dialog", { name: "Delete this task?" });
      await page.keyboard.press("Escape");
      await expect(sure).toHaveCount(0);
      await expect(remove).toBeFocused();
      await page.keyboard.press("Enter");
      await sure.getByRole("button", { name: "Delete task" }).focus();
      await page.keyboard.press("Enter");
      await expect(page.locator("li").getByRole("alert")).toHaveText("Close the item instead.");
      await expect(remove).toBeFocused();

      // The other two dialogs give the keyboard back as well.
      const shareIt = page.getByRole("button", { name: "Share minutes" });
      await shareIt.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(shareIt).toBeFocused();
      const more = page.getByRole("button", { name: "More actions" });
      await more.focus();
      await page.keyboard.press("Enter");
      await look("menu");
      await page.getByRole("menuitem", { name: "Discard meeting" }).focus();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("dialog")).toBeVisible();
      await expect(page.locator("[role=menu]")).toHaveCount(0); // it would take the Escape
      await page.keyboard.press("Escape");
      await expect(more).toBeFocused();

      // Which field was refused, in the header and at the field.
      const live = `**/live-meetings/${id}/`;
      await page.route(live, (route) =>
        route.request().method() === "PATCH" && route.request().postData()?.includes("REFUSE")
          ? route.fulfill({ status: 400, json: { sections: ["This text is not allowed."] } })
          : route.fallback()
      );
      const priorities = page.getByRole("textbox", { name: /^Priorities/ });
      await priorities.fill("REFUSE this");
      await priorities.press("Tab");
      await expect(priorities).toHaveAttribute("aria-invalid", "true");
      await expect(page.locator("header").getByRole("status").last()).toContainText(
        /Not saved.*Priorities.*not allowed/
      );
      await toTop(page);
      await look("refused-field");
      if (lm.phone) await shortHeader(page);
      await priorities.fill("Allowed");
      await priorities.press("Tab");
      await expect(priorities).not.toHaveAttribute("aria-invalid", "true");
      await saved(page);

      // The two topic buttons at 400% zoom.
      const size = page.viewportSize()!;
      await page.setViewportSize({ width: 320, height: 700 });
      const topics = page.getByRole("group", { name: "Format" }).first();
      await topics.scrollIntoViewIfNeeded();
      expect(await topics.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      await look("topics-320");
      await page.setViewportSize(size);

      // A closed year is a page to read.
      await page.unroute(live);
      await page.route(live, async (route) => {
        const answer = await route.fetch();
        await route.fulfill({
          response: answer,
          json: {
            ...(await answer.json()),
            read_only: "2026 is closed, so its meetings are read-only.",
          },
        });
      });
      await page.reload();
      await expect(page.getByText(/2026 is closed/)).toBeVisible();
      await expect(priorities).toHaveValue("Allowed");
      await expect(priorities).toHaveJSProperty("readOnly", true);
      expect(await priorities.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
      const choice = topics.getByRole("button").first();
      await expect(choice).toBeDisabled();
      expect(await choice.evaluate((el) => getComputedStyle(el).opacity)).toBe("0.5");
      await expect(add).toHaveCount(0);
      await expect(page.getByText("Saves as you type")).toHaveCount(0);
      await look("read-only");
      expect(lm.errors).toEqual([]);
      await lm.context.close();
    });

    test("the three kinds of meeting after the old forms, and an old record", async ({
      browser,
    }, info) => {
      const mark = `K${Date.now()}`;
      const headers = { Authorization: `Bearer ${await fetchApiToken(LM)}` };
      const lm = await signIn(browser, info, LM);
      const { page, look } = lm;
      const shell = page.getByRole("dialog");

      // 1-on-1, from the row of the person.
      await page.goto("/tl-scorecard?tab=team");
      await page
        .getByRole("button", { name: /^Start 1-on-1 with/ })
        .locator("visible=true")
        .first()
        .click();
      await expect(shell.getByRole("combobox")).not.toContainText("Select a team member");
      await look("start-from-team");
      await shell.getByRole("button", { name: "Start meeting" }).click();
      await page.waitForURL(/\/tl-scorecard\/meetings\/\d+$/);
      // Squad, on a past date.
      await enterPast(page, "Squad");
      await expect(page.getByText(/^Squad meeting ·/)).toBeVisible();
      // Manager, with the simple form.
      await page.goto("/tl-scorecard?tab=records&kind=meetings");
      await page.getByRole("button", { name: "Log meeting" }).click();
      await page.getByRole("button", { name: "Log Manager meeting", exact: true }).click();
      await expect(shell).toContainText("Log a Manager meeting");
      await expect(shell.getByRole("combobox")).toHaveCount(1);
      await shell.getByRole("combobox").click();
      await page.getByRole("option").first().click();
      await shell.getByLabel("Notes").fill(`${mark} sync`);
      await look("log-manager");
      await shell.getByRole("button", { name: "Log meeting" }).click();
      await expect(shell).toHaveCount(0);

      // An old 1-on-1 stays readable, editable and shareable.
      const people = await (await page.request.get(`${API}/team-members/`, { headers })).json();
      // Written straight to the database: the form no longer takes a day this old.
      const seeded = django(
        "from django.contrib.auth.models import User; from plugins.tl_scorecard.models import Meeting;" +
          `lm = User.objects.get(username='${LM.username}');` +
          `row = Meeting.objects.create(meeting_type='one_on_one', organizer=lm, recorded_by=lm, ` +
          `counterparty_id=${people[0].id}, occurred_on='2026-10-06', notes='${mark} old notes');` +
          "print('ID', row.pk)"
      );
      await page.goto("/tl-scorecard?tab=records&kind=meetings&from=2026-10-06&to=2026-10-06");
      await page
        .getByRole("tabpanel")
        .getByText(people[0].full_name, { exact: true })
        .locator("visible=true")
        .first()
        .click();
      await expect(shell).toContainText(/K\d+ old notes/);
      await look("old-record");
      const oldId = Number(/ID (\d+)/.exec(seeded)![1]);
      await page.keyboard.press("Escape");
      const share = await page.request.post(`${API}/meetings/${oldId}/share/`, {
        headers,
        data: { summary: `${mark} old summary` },
      });
      expect(share.status()).toBe(200);
      const employee = await signIn(browser, info, EMPLOYEE);
      await employee.page.goto("/my-records");
      await employee.page.getByRole("tab", { name: "1-on-1 feedback" }).click();
      // An old free-text summary cannot be cut to tasks, so the employee gets the date only.
      const row = employee.page.locator("li:has(time)").filter({ hasText: "06/10/2026" }).first();
      await expect(row).toContainText("No notes to show for this meeting.");
      await expect(row).not.toContainText(`${mark} old summary`);
      await expect(row.getByRole("button", { name: "Download PDF" })).toHaveCount(0);

      for (const { errors } of [lm, employee]) expect(errors).toEqual([]);
      for (const { context } of [lm, employee]) await context.close();
    });

    test("a task has its own line, its controls below, and the pulse controls share a line", async ({
      browser,
    }, info) => {
      test.skip(info.project.name.startsWith("mobile"), "a desktop layout");
      const lm = await signIn(browser, info, LM);
      const { page } = lm;
      await enterPast(page, "1-on-1");
      await page.getByRole("textbox", { name: "New task" }).fill("Book the exam");
      await page.getByRole("textbox", { name: "New task" }).press("Enter");
      // The new one is the last; earlier meetings may have left others open.
      const item = page.getByRole("region", { name: "Tasks" }).getByRole("listitem").last();
      const text = item.getByRole("textbox", { name: /^Task \d+$/ });
      await expect(text).toHaveValue("Book the exam");
      const date = item.getByRole("textbox", { name: "Due date" });
      await date.fill("30122026");
      await expect(item.getByRole("button", { name: "Clear due date" })).toBeVisible();
      const top = async (part: Locator) => (await part.boundingBox())!.y;
      // Asked again until the page has settled at its new width.
      const near = (parts: Locator[], first: Locator) =>
        expect(async () => {
          const line = await top(first);
          for (const part of parts) expect(Math.abs((await top(part)) - line)).toBeLessThan(3);
        }).toPass({ timeout: 5_000 });
      const row = [
        item.getByRole("combobox", { name: "Who will do it?" }),
        date,
        item.getByRole("group", { name: /^Status of task/ }),
        item.getByRole("button", { name: "Flag for PM" }),
        item.getByRole("button", { name: /^Mark done/ }),
      ];
      for (const width of [1280, 1440, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        const pulse = page.getByRole("group", { name: /^Allocation/ });
        await near([page.getByRole("group", { name: /^Standby and/ })], pulse);
        expect(await top(row[0])).toBeGreaterThan((await top(text)) + 20);
        // Room for a sentence, not a column of single words.
        expect((await text.boundingBox())!.width).toBeGreaterThan(300);
        // The keyboard goes the way the eye does.
        await text.focus();
        await page.keyboard.press("Tab");
        await expect(row[0]).toBeFocused();
        await lm.look(`action-row-${width}`);
        // The whole date can be read.
        expect(await date.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      }
      expect(lm.errors).toEqual([]);
      await lm.context.close();
    });

    test("a Manager holds and shares a 1-on-1 with a direct report", async ({ browser }, info) => {
      const mark = `M${Date.now()}`;
      const manager = await signIn(browser, info, MANAGER);
      const { page, look } = manager;
      const shell = page.getByRole("dialog");
      await page.goto("/tl-scorecard?tab=meetings");
      // No squad or Manager schedule: only a Line Manager plans those.
      await expect(page.getByRole("button", { name: "Start meeting" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Add meeting" })).toHaveCount(0);
      await look("manager-meetings");
      // The form is only for the Manager meeting.
      await page.getByRole("button", { name: "Log Manager meeting", exact: true }).click();
      await expect(shell).toContainText("Log a Manager meeting");
      await expect(shell.locator("#meeting-type")).toHaveCount(0);
      await page.keyboard.press("Escape");

      await page.getByRole("button", { name: "Start meeting" }).click();
      await shell.getByRole("combobox").click();
      // The Line Manager who reports to them is not somebody to hold a 1-on-1 with.
      await expect(page.getByRole("option")).toHaveCount(2);
      // Not the first: one-on-one-plan.spec.ts needs a backlog for them.
      const person = page.getByRole("option").last();
      const name = (await person.textContent())!.split(" · ")[0].trim();
      await person.click();
      await shell.getByRole("button", { name: "Start meeting" }).click();
      await page.waitForURL(/\/tl-scorecard\/meetings\/\d+$/);
      const url = page.url();
      await expect(page.getByRole("heading", { level: 1 })).toContainText(name);
      await page.getByRole("textbox", { name: /^Workload/ }).fill(`${mark} public`);
      await page.getByRole("textbox", { name: "Key signals" }).fill(`${mark} private`);
      await page.keyboard.press("Tab");
      // The employee reads tasks only, so this is what reaches them.
      const task = page.getByRole("textbox", { name: "New task" });
      await task.fill(`${mark} public task`);
      await task.press("Enter");
      await expect(page.getByRole("textbox", { name: /^Task \d+$/ }).last()).toHaveValue(
        `${mark} public task`
      );
      await expect(page.getByText(/^Saved/).first()).toBeVisible();
      await look("manager-one-on-one");
      await page.getByRole("button", { name: /^Share (again|with (?!Project|HBPR))/ }).click();
      await shell.getByRole("button", { name: /^Share/ }).click();
      await isShared(manager);
      await page.reload();
      await expect(page.getByRole("textbox", { name: "Key signals" })).toHaveValue(
        `${mark} private`
      );

      // The employee reads the minutes, never the private notes.
      const who = [E2E_CREDENTIALS.employeeA, E2E_CREDENTIALS.employeeB];
      const seen: string[] = [];
      for (const reader of who) {
        const token = await fetchApiToken(reader);
        const headers = { Authorization: `Bearer ${token}` };
        const answer = await page.request.get(`${API}/my-records/`, { headers });
        const text = await answer.text();
        expect(text).not.toContain(`${mark} private`);
        if (text.includes(`${mark} public`)) seen.push(reader.username);
        const id = url.split("/").pop();
        const door = await page.request.get(`${API}/live-meetings/${id}/confidential/`, {
          headers,
        });
        expect([403, 404]).toContain(door.status());
      }
      expect(seen).toHaveLength(1);

      // Another leader who types the address sees nothing.
      const lm = await signIn(browser, info, LM, /404|403/);
      await lm.page.goto(new URL(url).pathname);
      await expect(lm.page.getByText("This meeting is not available")).toBeVisible();
      for (const { errors } of [manager, lm]) expect(errors).toEqual([]);
      for (const { context } of [manager, lm]) await context.close();
    });
  });
}
