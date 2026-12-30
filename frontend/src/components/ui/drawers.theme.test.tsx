/** Theme phase 5b: banded dialogs, flat drawer sections, one inline empty and error state. */
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import { Inbox } from "lucide-react";
import { describe, expect, it, vi } from "vitest";
import { DetailDrawerHero, DetailDrawerMetricCard, DetailDrawerSection } from "./DetailDrawer";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "./dialog";
import { EmptyState } from "./EmptyState";
import { ErrorCard } from "./ErrorCard";
import { FormDialog } from "./FormDialog";
import { LoadingCard } from "./LoadingCard";

const dialog = (padded?: boolean) => (
  <Dialog open>
    <DialogContent padded={padded}>
      <DialogHeader data-testid="head">
        <DialogTitle>Title</DialogTitle>
      </DialogHeader>
      <DialogFooter data-testid="foot">
        <button>OK</button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
);

describe("dialog bands", () => {
  it("run the full width of a padded dialog, with a filled footer", () => {
    render(dialog());
    expect(screen.getByTestId("head")).toHaveClass("-mx-4", "pl-4", "sm:-mx-6", "sm:pl-6");
    expect(screen.getByTestId("foot")).toHaveClass("-mx-4", "sm:-mx-6", "sm:-mb-6", "bg-band");
  });

  it("keep the header text clear of the close button at both widths", () => {
    render(dialog());
    expect(screen.getByTestId("head")).toHaveClass("pr-14", "sm:pr-16");
  });

  it("add no negative margin to a dialog that pads itself", () => {
    render(dialog(false));
    for (const id of ["head", "foot"]) {
      expect(screen.getByTestId(id).className).not.toContain("-mx-");
    }
  });

  it("keep 44px buttons on touch only", () => {
    render(dialog());
    const foot = screen.getByTestId("foot");
    expect(foot).toHaveClass("pointer-coarse:[&>button]:min-h-11");
    expect(foot.className.split(" ")).not.toContain("[&>button]:min-h-11");
  });

  it("put Cancel on the left of a form", () => {
    render(
      <FormDialog open onOpenChange={vi.fn()} title="New" onSubmit={vi.fn()}>
        x
      </FormDialog>
    );
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveClass("sm:mr-auto");
  });
});

describe("drawer", () => {
  it("shows a round avatar", () => {
    render(<DetailDrawerHero name="Ada Lovelace" />);
    expect(screen.getByText("AL")).toHaveClass("rounded-full", "h-10");
  });

  it("separates sections with a rule, not a box", () => {
    render(
      <>
        <DetailDrawerSection title="Leave">x</DetailDrawerSection>
        <DetailDrawerMetricCard label="Days" value="3" />
      </>
    );
    const section = screen.getByText("Leave").closest("section")!;
    expect(section).toHaveClass("border-b");
    for (const el of [section, screen.getByText("Days").parentElement!]) {
      expect(el.className).not.toMatch(/(^| )(rounded-xl|border)( |$)/);
      expect(el.className).not.toContain("bg-");
    }
  });
});

describe("states inside a table, drawer or card", () => {
  it("has an inline empty state with no box", () => {
    const { container } = render(<EmptyState size="inline" title="No leave yet" />);
    expect(screen.getByText("No leave yet")).toHaveClass("text-xs");
    expect(container.innerHTML).not.toContain("border");
  });

  it("still shows an icon on the block sizes", () => {
    const { container } = render(<EmptyState icon={Inbox} title="Empty" />);
    expect(container.querySelector("svg")).not.toBeNull();
  });

  it.each([
    ["error", <ErrorCard flat key="e" />],
    ["loading", <LoadingCard flat key="l" />],
  ])("draws a flat %s card without edge or shadow", (_name, card) => {
    const { container } = render(card);
    expect(container.firstElementChild).toHaveClass("border-0", "shadow-none");
  });
});

it.each([
  "pages/pm/PmEmployeeDrawer.tsx",
  "pages/pm/PmEmployeeTicketsTab.tsx",
  "pages/pm/PmLineManagerLeaveDrawer.tsx",
  "pages/pm/PmOvertimeStandbyDrawer.tsx",
])("%s draws no dashed box of its own", (file) => {
  expect(readFileSync(resolve(__dirname, "../..", file), "utf8")).not.toContain("border-dashed");
});

const read = (file: string) => readFileSync(resolve(__dirname, "../..", file), "utf8");

it("no footer restates the band's edge and padding", () => {
  const dir = resolve(__dirname, "../..");
  const offenders = readdirSync(dir, { recursive: true, encoding: "utf8" }).filter(
    (file) =>
      file.endsWith(".tsx") &&
      !file.includes(".test.") &&
      /<DialogFooter[^>]*className="[^"]*\bpt-4\b/.test(read(file))
  );
  expect(offenders).toEqual([]);
});

it("the group dialog keeps its footer outside the scrolling fields", () => {
  const source = read("pages/admin/components/ResourceAccessGroupDialog.tsx");
  expect(source).toContain("<DialogBody");
  expect(source.indexOf("</DialogBody>")).toBeLessThan(source.indexOf("<DialogFooter"));
});

it("a drawer with no body pushes its footer to the bottom", () => {
  expect(read("pages/pm/PmRecordDetailDrawer.tsx")).toContain('<DialogFooter className="mt-auto"');
});
