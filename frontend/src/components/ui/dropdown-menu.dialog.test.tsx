import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { useEffect, useState } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./dropdown-menu";

function Page() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onReminder = () => setOpen(true);
    window.addEventListener("reminder", onReminder);
    return () => window.removeEventListener("reminder", onReminder);
  }, []);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger>Menu</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onSelect={() => setOpen(true)}>Open dialog</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>Dialog</DialogTitle>
          <DialogDescription>Text</DialogDescription>
        </DialogContent>
      </Dialog>
    </>
  );
}

const pressEscape = () =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

// A page left with pointer-events: none on <body> takes no click until a reload.
async function closeAndExpectUsablePage() {
  await screen.findByRole("dialog");
  pressEscape();
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  if (screen.queryByRole("menu")) pressEscape(); // it was open before the dialog
  await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
  expect(document.body.style.pointerEvents).not.toBe("none");
}

describe("a menu and a dialog on one page", () => {
  // Two copies keep two lists of open layers: their focus traps then fight in an endless loop
  // that freezes the tab (and this runner, so it is checked before anything is rendered).
  beforeAll(() => {
    const lock = JSON.parse(readFileSync(resolve("package-lock.json"), "utf8")) as {
      packages: Record<string, unknown>;
    };
    for (const name of ["dismissable-layer", "focus-scope"]) {
      const copies = Object.keys(lock.packages).filter((path) =>
        path.endsWith(`/@radix-ui/react-${name}`)
      );
      expect(copies, `one copy of react-${name}`).toHaveLength(1);
    }
  });

  it("leaves the page usable when a menu item opens the dialog", async () => {
    render(<Page />);
    fireEvent.keyDown(screen.getByRole("button", { name: "Menu" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Open dialog" }));
    await closeAndExpectUsablePage();
  });

  it("leaves the page usable when a dialog opens by itself over an open menu", async () => {
    render(<Page />);
    fireEvent.keyDown(screen.getByRole("button", { name: "Menu" }), { key: "Enter" });
    await screen.findByRole("menu");
    act(() => void window.dispatchEvent(new Event("reminder")));
    await closeAndExpectUsablePage();
  });
});
