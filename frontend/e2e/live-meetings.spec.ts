/**
 * Template meetings, clicked as the Line Manager who holds them, then read as the employee and the
 * Project Manager. Each run enters meetings on free past days, so it can be repeated on one database.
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
import { E2E_CREDENTIALS, fetchApiToken, loginAsUser } from "./helpers";

const API = "http://127.0.0.1:8000/api/plugins/tl_scorecard";
const LM = E2E_CREDENTIALS.albanianTeamLeader;
const EMPLOYEE = E2E_CREDENTIALS.employeeC;
const PM = { username: "e2e_pm", password: LM.password };
const SHOTS = process.env.SHOTS;

test.describe.configure({ timeout: 90_000 });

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
            .filter((el) => !el.matches("[role=tablist], textarea, table, [data-scroll-x]"))
            .map((el) => `${el.tagName}.${String(el.className).slice(0, 80)}`)
        );
        expect(wide, `${name} scrolls sideways`).toEqual([]);
        if (!SHOTS) return;
        await page.screenshot({ path: `${SHOTS}/${info.project.name}-${scheme}-${name}.png` });
      };
      return { page, context, errors, look, phone };
    };

    /** Enters a past meeting on a free day and waits for its page. */
    const enterPast = async (page: Page, family: "1:1" | "Squad") => {
      const token = await fetchApiToken(LM);
      const taken = await (
        await page.request.get(`${API}/meetings/?page_size=200`, {
          headers: { Authorization: `Bearer ${token}` },
        })
      ).json();
      const days = new Set(
        (taken.results ?? taken).map((row: { occurred_on: string }) => row.occurred_on)
      );
      const day = new Date();
      do day.setDate(day.getDate() - 1);
      while (days.has(day.toISOString().slice(0, 10)));
      const date = day.toISOString().slice(0, 10);
      await page.goto("/tl-scorecard?tab=meetings");
      await page.getByRole("button", { name: "Enter a past meeting" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("button", { name: family, exact: true }).click();
      if (family === "1:1") {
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
    /** "Close action 3" for the box "Action 3": the number survives a new row after it. */
    const closeName = async (box: Locator) =>
      `Close ${((await box.getAttribute("aria-label")) ?? "").toLowerCase()}`;
    /** It stays on the screen, so on a phone it may not take the page away. */
    const shortHeader = async (page: Page) => {
      const box = await page
        .locator("header")
        .filter({ has: page.locator("h1") })
        .boundingBox();
      expect(box!.height).toBeLessThan(120);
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
      const { id } = await enterPast(page, "1:1");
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

      const add = page.getByRole("textbox", { name: "New action" });
      await add.fill(`${mark} call the client`);
      await add.press("Enter");
      const last = page.getByRole("textbox", { name: /^Action \d+$/ }).last();
      await expect(last).toHaveValue(`${mark} call the client`);
      const row = page.locator("li").filter({
        has: page.getByRole("button", { name: await closeName(last), exact: true }),
      });
      await row.getByRole("button", { name: "Escalate to PM/HBPR" }).click();
      await expect(row.getByRole("button", { pressed: true, name: /Escalate/ })).toBeVisible();
      await row.getByRole("combobox").click();
      await page.getByRole("option").nth(1).click();
      await row.getByRole("button", { name: "Ongoing" }).click();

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
      await expect(page.getByRole("button", { name: "Shared", exact: true })).toBeVisible();

      const employee = await signIn(browser, info, EMPLOYEE);
      await employee.page.goto("/my-records");
      await employee.page.getByRole("tab", { name: "1-on-1 feedback" }).click();
      const minutes = employee.page.locator("li").filter({ hasText: `${mark} first point` });
      await expect(minutes).toContainText("Workload pulse: 4/5 (5 = too much)");
      await expect(minutes).not.toContainText(/idle|allocation|PM\/HBPR|SECRET/i);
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
      await pm.page.goto(`/pm/scorecard?tab=records&q=${mark}`);
      await pm.page.getByRole("button", { name: /^View/ }).locator("visible=true").first().click();
      // The PM reads what the employee does not: the allocation and what is escalated.
      const read = pm.page.getByRole("dialog");
      await expect(read).toContainText("Allocation: IDLE risk");
      await expect(read).toContainText("for PM/HBPR");
      await expect(read).not.toContainText("SECRET");
      await pm.look("pm-records");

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
      await page.getByRole("button", { name: "1:1", exact: true }).click();
      await expect(page).toHaveURL(/family=one_on_one/);
      expect(id).toBeGreaterThan(0);
      for (const { errors } of [lm, employee, pm]) expect(errors).toEqual([]);
      for (const { context } of [lm, employee, pm]) await context.close();
    });

    test("squad: attendance, topics, note, minutes for the PM by hand", async ({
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
      await people.getByRole("button", { name: /^Add Project Manager/ }).click();
      await expect(
        people.getByRole("button", { name: /\(Project Manager\): present/ })
      ).toBeVisible();

      await page.getByRole("textbox", { name: /^Priorities/ }).fill(`${mark} migration`);
      const topics = page.getByRole("group", { name: "Topic", exact: true });
      const summary = page.getByRole("textbox", { name: "Rotating Topic" });
      if (await topics.locator("[aria-pressed=true]").count())
        await topics.locator("[aria-pressed=true]").click();
      await topics.getByRole("button", { name: /^A/ }).click();
      await summary.fill("Lesson A");
      await topics.getByRole("button", { name: /^B/ }).click();
      await expect(summary).toHaveValue("");
      await summary.fill("Runbook B");
      await topics.getByRole("button", { name: /^A/ }).click();
      await expect(summary).toHaveValue("Lesson A");
      await page
        .getByRole("group", { name: "Next topic type" })
        .getByRole("button", { name: /^B/ })
        .click();
      await page.getByRole("textbox", { name: "Next presenter" }).fill("Ana");
      await page.getByRole("textbox", { name: "Next topic", exact: true }).fill("Backups");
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

      await expect(page.getByRole("button", { name: "Share with Project Manager" })).toBeDisabled();
      await page.getByRole("button", { name: "Share with squad" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Share with squad" }).click();
      await expect(page.getByRole("button", { name: "Shared", exact: true })).toBeVisible();
      expect((await pmRows())[0].shared_summary).toBeNull();
      await page.getByRole("button", { name: "Share with Project Manager" }).click();
      await expect(
        page.getByRole("button", { name: "Stop sharing with Project Manager" })
      ).toBeVisible();
      expect((await pmRows())[0].shared_summary).toContain(`${mark} migration`);

      const pm = await signIn(browser, info, PM);
      await pm.page.goto(`/pm/scorecard?tab=records&type=meeting&status=team_meeting&q=${mark}`);
      await pm.page.getByRole("button", { name: /^View/ }).locator("visible=true").first().click();
      await expect(pm.page.getByRole("dialog")).toContainText(`${mark} migration`);
      await pm.look("pm-squad-minutes");

      const employee = await signIn(browser, info, EMPLOYEE);
      await employee.page.goto("/my-records");
      await employee.page.getByRole("tab", { name: "Squad meetings" }).click();
      const minutes = employee.page.locator("li").filter({ hasText: `${mark} migration` });
      await expect(minutes).toContainText("Lesson A");
      await expect(minutes).not.toContainText(/Runbook B|PM\/HBPR|note/);
      await employee.look("employee-squad");
      for (const { errors } of [lm, employee, pm]) expect(errors).toEqual([]);
      for (const { context } of [lm, employee, pm]) await context.close();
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

      const add = page.getByRole("textbox", { name: "New action" });
      await add.fill("Goes with the meeting");
      await add.press("Enter");
      const item = page.getByRole("textbox", { name: /^Action \d+$/ }).last();
      await expect(item).toHaveValue("Goes with the meeting");
      const close = await closeName(item);
      await page.getByRole("button", { name: close, exact: true }).click();
      await page
        .getByRole("button", { name: close.replace("Close", "Reopen"), exact: true })
        .click();
      await expect(item).toHaveValue("Goes with the meeting");
      await add.fill("A typing mistake");
      await add.press("Enter");
      await expect(item).toHaveValue("A typing mistake");
      await page
        .getByRole("button", { name: /^Delete action/ })
        .last()
        .click();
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
      const { id } = await enterPast(page, "1:1");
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
      const add = page.getByRole("textbox", { name: "New action" });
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
      await page.waitForURL(/tab=meetings/);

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
            await page.goto("/tl-scorecard?tab=meetings");
            await page
              .getByRole("region", { name: "All meetings" })
              .getByText(date.split("-").reverse().join("/"))
              .locator("visible=true")
              .first()
              .click();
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
      const { id } = await enterPast(page, "1:1");
      const here = new RegExp(`/tl-scorecard/meetings/${id}$`);
      await page.getByRole("textbox", { name: /^Workload, Standby/ }).fill(mark);
      const add = page.getByRole("textbox", { name: "New action" });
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
      await expect(page.getByRole("button", { name: "Shared", exact: true })).toBeVisible();
      await expect(page.getByRole("textbox", { name: /^Action \d+$/ }).last()).toHaveValue(
        `${mark} action`
      );
      expect(shared).toHaveLength(1);
      expect(lm.errors).toEqual([]);
      await lm.context.close();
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
  });
}
