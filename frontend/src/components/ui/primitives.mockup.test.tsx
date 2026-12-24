/** S4: the shared primitives follow the PM mockup, keeping 44px touch targets. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Check } from "lucide-react";
import { Badge } from "./badge";
import { BulkActionBar } from "./BulkActionBar";
import { Button } from "./button";
import { CardTitle } from "./card";
import { controlSurface } from "./controlSurface";
import { Dialog, DialogContent, DialogTitle } from "./dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem } from "./dropdown-menu";
import { Popover, PopoverContent } from "./popover";
import { SegmentedSwitch } from "./SegmentedSwitch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select";
import { StatusBadge } from "./StatusBadge";
import { Tabs, TabsList, TabsTrigger } from "./tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./tooltip";
import { DURATION, EASE } from "@/lib/motion";

const classes = (el: Element) => el.className.split(/\s+/);

describe("badges", () => {
  it("are 12px rounded-md tags", () => {
    render(<Badge>Tag</Badge>);
    render(<StatusBadge variant="approved" />);
    for (const el of [screen.getByText("Tag"), screen.getByRole("status")]) {
      expect(classes(el)).toContain("rounded-md");
      expect(classes(el)).toContain("text-xs");
      expect(classes(el)).not.toContain("rounded-full");
      expect(el.className).not.toContain("backdrop-blur");
    }
  });
});

describe("card title", () => {
  it("is the 14px bold section title", () => {
    render(<CardTitle>Title</CardTitle>);
    expect(classes(screen.getByText("Title"))).toEqual(
      expect.arrayContaining(["text-sm", "font-bold"])
    );
  });
});

describe("floating surfaces", () => {
  it("dialog uses the 12px radius, a light scrim blur and a bold title", () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Heading</DialogTitle>
        </DialogContent>
      </Dialog>
    );
    const dialog = screen.getByRole("dialog");
    expect(classes(dialog)).toEqual(expect.arrayContaining(["rounded-xl", "shadow-xl"]));
    expect(dialog.className).not.toMatch(/rounded-(2xl|3xl)(\s|$)/);
    expect(document.body.innerHTML).toContain("backdrop-blur-[1px]");
    expect(classes(screen.getByText("Heading"))).toContain("font-bold");
  });

  it("popover is padded p-3", () => {
    render(
      <Popover open>
        <PopoverContent>Inside</PopoverContent>
      </Popover>
    );
    expect(classes(screen.getByText("Inside"))).toContain("p-3");
  });

  it("tooltip is the compact ink label", () => {
    render(
      <TooltipProvider>
        <Tooltip open>
          <TooltipTrigger>t</TooltipTrigger>
          <TooltipContent>Hint</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
    const tip = screen.getAllByText("Hint")[0].closest(".bg-tooltip")!;
    expect(classes(tip)).toEqual(expect.arrayContaining(["px-2.5", "py-1.5", "font-medium"]));
  });
});

describe("menus and tabs", () => {
  it("select items are 12px, checked on the left, 44px on touch", () => {
    render(
      <Select open value="a">
        <SelectTrigger aria-label="Pick">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="a">Alpha</SelectItem>
        </SelectContent>
      </Select>
    );
    expect(classes(screen.getByRole("option"))).toEqual(
      expect.arrayContaining(["text-xs", "pl-8", "pointer-coarse:min-h-11"])
    );
  });

  it("dropdown items are 12px and 44px on touch", () => {
    render(
      <DropdownMenu open>
        <DropdownMenuContent>
          <DropdownMenuItem>Export</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
    expect(classes(screen.getByRole("menuitem"))).toEqual(
      expect.arrayContaining(["text-xs", "pointer-coarse:min-h-11"])
    );
  });

  it.each(["pill", "underline"] as const)("%s tabs are 12px semibold and 44px on touch", (v) => {
    render(
      <Tabs value="a" variant={v}>
        <TabsList aria-label="t">
          <TabsTrigger value="a">Alpha</TabsTrigger>
        </TabsList>
      </Tabs>
    );
    expect(classes(screen.getByRole("tab"))).toEqual(
      expect.arrayContaining(["text-xs", "font-semibold", "pointer-coarse:min-h-11"])
    );
  });

  it("segmented toggles default to the ink active look and are 44px on touch", () => {
    render(
      <SegmentedSwitch
        ariaLabel="g"
        value="a"
        onChange={() => undefined}
        options={[{ value: "a", label: "Alpha" }]}
      />
    );
    expect(classes(screen.getByRole("button"))).toEqual(
      expect.arrayContaining(["bg-foreground", "pointer-coarse:min-h-11"])
    );
  });
});

describe("controls", () => {
  it("fields carry no shadow and buttons a 1px focus offset", () => {
    expect(controlSurface({})).not.toContain("shadow-");
    render(<Button>Go</Button>);
    expect(classes(screen.getByRole("button"))).toContain("focus-visible:ring-offset-1");
  });

  it("bulk bar buttons, custom ones included, are 44px on touch", () => {
    render(
      <BulkActionBar
        selectedCount={1}
        onClear={vi.fn()}
        actions={[{ label: "Approve", icon: Check, onClick: vi.fn() }]}
      />
    );
    expect(classes(screen.getByRole("status"))).toContain("pointer-coarse:[&_button]:min-h-11");
  });
});

describe("motion and toasts", () => {
  it("uses the mockup durations and curve", () => {
    expect(DURATION.fast).toBe(0.16);
    expect(EASE.out).toEqual([0.22, 1, 0.36, 1]);
  });

  it("mounts the shared Toaster, not sonner's default", () => {
    const app = readFileSync(resolve(__dirname, "../../App.tsx"), "utf8");
    expect(app).toContain('from "@/components/ui/Toaster"');
  });
});
