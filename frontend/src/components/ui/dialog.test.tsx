import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogTitle } from "./dialog";
import { FormDialog } from "./FormDialog";

const renderDialog = (content: React.ReactNode) =>
  render(
    <Dialog open onOpenChange={() => undefined}>
      {content}
    </Dialog>
  );

describe("Dialog mobile presentation", () => {
  it("keeps content within the viewport and exposes a touch-sized close control", () => {
    renderDialog(
      <DialogContent>
        <DialogTitle>Mobile dialog</DialogTitle>
      </DialogContent>
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog.className).toContain("max-h-[calc(100dvh-var(--safe-area-top)");
    expect(screen.getByRole("button", { name: "Close" }).className).toContain("h-11");
  });
});

describe("DialogContent side=bottom (phone sheet)", () => {
  it("pins to the bottom edge below md and stays the centred modal from md", () => {
    renderDialog(
      <DialogContent side="bottom">
        <DialogTitle>Sheet</DialogTitle>
      </DialogContent>
    );

    const cls = screen.getByRole("dialog").className;
    // Phone: full-width sheet on the bottom edge, rounded on top only, slides up.
    expect(cls).toContain("max-md:bottom-0");
    expect(cls).toContain("max-md:rounded-t-3xl");
    expect(cls).toContain("max-md:rounded-b-none");
    expect(cls).toContain("max-md:data-[state=open]:slide-in-from-bottom");
    // From md up it keeps the centred frame, so desktop dialogs do not change.
    expect(cls).toContain("left-[50%]");
    expect(cls).toContain("top-[50%]");
  });

  it("leaves the default centred modal untouched", () => {
    renderDialog(
      <DialogContent>
        <DialogTitle>Centre</DialogTitle>
      </DialogContent>
    );

    expect(screen.getByRole("dialog").className).not.toContain("max-md:bottom-0");
  });
});

describe("DialogContent size scale", () => {
  it.each([
    ["sm", "max-w-md"],
    ["md", "max-w-lg"],
    ["lg", "max-w-2xl"],
    ["xl", "max-w-4xl"],
  ] as const)("size=%s renders %s", (size, expected) => {
    renderDialog(
      <DialogContent size={size}>
        <DialogTitle>Sized</DialogTitle>
      </DialogContent>
    );
    expect(screen.getByRole("dialog").className).toContain(expected);
  });

  it("defaults to md and emits the width unprefixed so callsites can override", () => {
    renderDialog(
      <DialogContent>
        <DialogTitle>Default</DialogTitle>
      </DialogContent>
    );
    const className = screen.getByRole("dialog").className;
    expect(className).toContain("max-w-lg");
    expect(className).not.toContain("sm:max-w-lg");
  });
});

describe("DialogContent scroll contract", () => {
  it("owns overflow-hidden and never emits overflow-y on the container", () => {
    renderDialog(
      <DialogContent>
        <DialogTitle>Scrolling</DialogTitle>
        <DialogBody>body</DialogBody>
      </DialogContent>
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog.className).toContain("flex flex-col overflow-hidden");
    // `overflow-y-auto` is a different tailwind-merge group from
    // `overflow-hidden` — both would survive and re-create a double scroll.
    expect(dialog.className).not.toContain("overflow-y-auto");
  });

  it("puts the only scroller on DialogBody", () => {
    renderDialog(
      <DialogContent>
        <DialogTitle>Scrolling</DialogTitle>
        <DialogBody data-testid="body">body</DialogBody>
      </DialogContent>
    );

    const body = screen.getByTestId("body");
    expect(body.className).toContain("min-h-0");
    expect(body.className).toContain("flex-1");
    expect(body.className).toContain("overflow-y-auto");
    expect(screen.getByRole("dialog").querySelectorAll(".overflow-y-auto")).toHaveLength(1);
  });

  it("keeps the footer pinned with a divider", () => {
    renderDialog(
      <DialogContent>
        <DialogTitle>Footer</DialogTitle>
        <DialogFooter data-testid="footer">
          <button type="button">OK</button>
        </DialogFooter>
      </DialogContent>
    );
    expect(screen.getByTestId("footer").className).toContain("shrink-0");
    expect(screen.getByTestId("footer").className).toContain("border-t");
  });

  it("drops the divider when bordered is false", () => {
    renderDialog(
      <DialogContent>
        <DialogTitle>Bare</DialogTitle>
        <DialogFooter data-testid="footer" bordered={false}>
          <button type="button">OK</button>
        </DialogFooter>
      </DialogContent>
    );
    expect(screen.getByTestId("footer").className).not.toContain("border-t");
  });
});

describe("DialogContent hideClose", () => {
  it("omits the built-in close button", () => {
    renderDialog(
      <DialogContent hideClose>
        <DialogTitle>No close</DialogTitle>
      </DialogContent>
    );
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
  });
});

describe("DialogContent padding", () => {
  it("padded={false} emits no padding at any breakpoint", () => {
    renderDialog(
      <DialogContent padded={false}>
        <DialogTitle>Full bleed</DialogTitle>
      </DialogContent>
    );
    const className = screen.getByRole("dialog").className;
    // A callsite `p-0` could not do this: `sm:p-6` is a separate merge group.
    expect(className).not.toContain("sm:p-6");
    expect(className).not.toContain("px-4");
  });

  it("is padded by default", () => {
    renderDialog(
      <DialogContent>
        <DialogTitle>Padded</DialogTitle>
      </DialogContent>
    );
    expect(screen.getByRole("dialog").className).toContain("sm:p-6");
  });
});

describe("DialogBody keyboard and scrollbar", () => {
  const openBody = () =>
    renderDialog(
      <DialogContent>
        <DialogTitle>Read only</DialogTitle>
        <DialogBody data-testid="body">
          <p>Drawer text</p>
        </DialogBody>
      </DialogContent>
    );

  it("is the focusable ancestor of its text, so a click lets arrow and page keys scroll it", () => {
    openBody();
    // jsdom does not move focus on click; a browser focuses the nearest focusable ancestor.
    const focusTarget = screen.getByText("Drawer text").closest<HTMLElement>("[tabindex]");
    expect(focusTarget).toBe(screen.getByTestId("body"));
    focusTarget!.focus();
    expect(screen.getByTestId("body")).toHaveFocus();
  });

  it("wraps Tab to the first control when nothing after the body can take focus", () => {
    renderDialog(
      <DialogContent hideClose>
        <DialogTitle>Read only</DialogTitle>
        <button type="button">Dismiss</button>
        <DialogBody data-testid="body">Text only</DialogBody>
      </DialogContent>
    );
    screen.getByTestId("body").focus();
    fireEvent.keyDown(screen.getByTestId("body"), { key: "Tab" });
    expect(screen.getByRole("button", { name: "Dismiss" })).toHaveFocus();
  });

  const tabFromBody = (controls: React.ReactNode, after: React.ReactNode, shiftKey: boolean) => {
    renderDialog(
      <DialogContent hideClose>
        <DialogTitle>Read only</DialogTitle>
        {controls}
        <DialogBody data-testid="body">Text only</DialogBody>
        {after}
      </DialogContent>
    );
    screen.getByTestId("body").focus();
    return fireEvent.keyDown(screen.getByTestId("body"), { key: "Tab", shiftKey });
  };
  const unreachable = (
    <>
      <button type="button" hidden>
        Hidden
      </button>
      <div style={{ display: "none" }}>
        <button type="button">Not displayed</button>
      </div>
      <button type="button" style={{ visibility: "hidden" }}>
        Invisible
      </button>
      <button type="button" tabIndex={-1}>
        Untabbable
      </button>
      <button type="button" disabled>
        Disabled
      </button>
    </>
  );

  it("wraps Shift+Tab to the last control when nothing before the body can take focus", () => {
    tabFromBody(
      unreachable,
      <>
        <button type="button">First</button>
        <button type="button">Last</button>
        {unreachable}
      </>,
      true
    );
    expect(screen.getByRole("button", { name: "Last" })).toHaveFocus();
  });

  it("ignores controls after the body that cannot take focus", () => {
    tabFromBody(<button type="button">Dismiss</button>, unreachable, false);
    expect(screen.getByRole("button", { name: "Dismiss" })).toHaveFocus();
  });

  it("leaves Shift+Tab to the browser when a control precedes the body", () => {
    expect(tabFromBody(<button type="button">Before</button>, null, true)).toBe(true);
  });

  it("leaves Tab to the browser when a control follows the body", () => {
    openBody();
    screen.getByTestId("body").focus();
    // fireEvent returns false only when the handler called preventDefault.
    expect(fireEvent.keyDown(screen.getByTestId("body"), { key: "Tab" })).toBe(true);
  });

  it("shows a scrollbar and reserves its gutter", () => {
    openBody();
    const body = screen.getByTestId("body");
    expect(body.className).not.toContain("no-scrollbar");
    expect(body.className).toContain("[scrollbar-gutter:stable]");
    expect(screen.getByRole("dialog").className).not.toContain("no-scrollbar");
  });

  it("does not take the initial focus from the first field of a form", () => {
    render(
      <FormDialog open onOpenChange={() => undefined} title="Form" onSubmit={() => undefined}>
        <input aria-label="First field" />
      </FormDialog>
    );
    expect(screen.getByLabelText("First field")).toHaveFocus();
  });
});

describe("DialogFooter on phones", () => {
  it("lays the actions in a wrapping row, not a stack", () => {
    renderDialog(
      <DialogContent>
        <DialogTitle>Footer</DialogTitle>
        <DialogFooter data-testid="footer">
          <button type="button">OK</button>
        </DialogFooter>
      </DialogContent>
    );
    const cls = screen.getByTestId("footer").className;
    expect(cls).toContain("flex-wrap");
    expect(cls).not.toContain("flex-col");
    expect(cls).toContain("[&>button]:min-h-11");
  });
});
