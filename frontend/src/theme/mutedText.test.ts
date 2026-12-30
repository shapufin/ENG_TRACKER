/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const src = resolve(process.cwd(), "src");
// Decorative, aria-hidden icons: no text to read.
const ICON_FILES = [
  "components/calendar/ListViewEmptyState.tsx",
  "plugins/notifications/components/NotificationBell.tsx",
  "plugins/onboarding/components/FolderBrowser.tsx",
  "plugins/tl_scorecard/components/team/TeamMemberDetailPanel.tsx",
];

describe("muted text", () => {
  // --muted-foreground is only just AA at full strength: any alpha step fails it.
  it("is never written with an alpha step", () => {
    const found = readdirSync(src, { recursive: true, encoding: "utf8" })
      .map((file) => file.replaceAll("\\", "/"))
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
      .filter((file) => !ICON_FILES.includes(file))
      .filter((file) => /text-muted-foreground\/\d/.test(readFileSync(join(src, file), "utf8")));
    expect(found).toEqual([]);
  });
});
