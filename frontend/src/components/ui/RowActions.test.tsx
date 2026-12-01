import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fireEvent, render, screen } from "@testing-library/react";
import { Check, Pencil, Trash2, X } from "lucide-react";
import { RowActions } from "./RowActions";
import { RowActionsPill } from "./RowActionsPill";

describe("RowActions", () => {
  it("each action is a labelled button", () => {
    const onEdit = vi.fn();
    render(
      <RowActions
        actions={[
          { label: "Edit user alice", icon: Pencil, onClick: onEdit },
          { label: "Delete user alice", icon: Trash2, onClick: vi.fn() },
        ]}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Edit user alice" }));
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Delete user alice" })).toBeInTheDocument();
  });

  it("a plain RowActions keeps the hover reveal on the container", () => {
    const { container } = render(
      <RowActions actions={[{ label: "Edit", icon: Pencil, onClick: vi.fn() }]} />
    );
    const cls = (container.firstElementChild as HTMLElement).className;
    expect(cls).toContain("pointer-fine:opacity-0");
    expect(cls).toContain("pointer-fine:group-hover/row:opacity-100");
    expect(cls).toContain("pointer-fine:group-has-[:focus-visible]/row:opacity-100");
    expect(cls).toContain("pointer-fine:group-data-[state=selected]/row:opacity-100");
  });

  it("alwaysVisible keeps one action visible while the others stay hover-revealed", () => {
    render(
      <RowActions
        actions={[
          { label: "Approve 7", icon: Check, onClick: vi.fn(), alwaysVisible: true },
          { label: "Edit 7", icon: Pencil, onClick: vi.fn() },
        ]}
      />
    );
    const approve = screen.getByRole("button", { name: "Approve 7" });
    expect(approve.className).not.toContain("opacity-0");
    expect(approve.parentElement?.className ?? "").not.toContain("opacity-0");
    const edit = screen.getByRole("button", { name: "Edit 7" });
    expect(edit.className).not.toContain("opacity-0");
    expect(edit.parentElement?.className).toContain("pointer-fine:opacity-0");
  });

  it("a disabled hover-revealed action keeps disabled:opacity-50", () => {
    render(
      <RowActions
        actions={[
          { label: "Approve 7", icon: Check, onClick: vi.fn(), alwaysVisible: true },
          { label: "Edit 7", icon: Pencil, onClick: vi.fn(), disabled: true },
        ]}
      />
    );
    const edit = screen.getByRole("button", { name: "Edit 7" });
    expect(edit).toBeDisabled();
    expect(edit.className).toContain("disabled:opacity-50");
    expect(edit.className).not.toContain("opacity-0");
    expect(edit.parentElement?.className).toContain("pointer-fine:opacity-0");
  });

  it('reveal="always" has no opacity-0', () => {
    const { container } = render(
      <RowActions reveal="always" actions={[{ label: "Edit", icon: Pencil, onClick: vi.fn() }]} />
    );
    expect((container.firstElementChild as HTMLElement).className).not.toContain("opacity-0");
  });

  it("danger tone uses text-destructive", () => {
    render(
      <RowActions actions={[{ label: "Delete", icon: Trash2, onClick: vi.fn(), tone: "danger" }]} />
    );
    expect(screen.getByRole("button", { name: "Delete" }).className).toContain("text-destructive");
  });

  it("idles quiet and gives each tone a matching hover well", () => {
    render(
      <RowActions
        actions={[
          { label: "Edit", icon: Pencil, onClick: vi.fn() },
          { label: "Delete", icon: Trash2, onClick: vi.fn(), tone: "danger" },
          { label: "Rotate", icon: Pencil, onClick: vi.fn(), tone: "warning" },
          { label: "Approve", icon: Pencil, onClick: vi.fn(), tone: "success" },
        ]}
      />
    );
    const cls = (name: string) => screen.getByRole("button", { name }).className;
    expect(cls("Edit")).toContain("text-muted-foreground");
    expect(cls("Edit")).toContain("hover:bg-muted");
    expect(cls("Delete")).toContain("hover:bg-tone-danger-surface");
    expect(cls("Rotate")).toContain("hover:bg-tone-warning-surface");
    expect(cls("Approve")).toContain("hover:bg-tone-success-surface");
  });

  it("disabled action is disabled", () => {
    render(
      <RowActions actions={[{ label: "Edit", icon: Pencil, onClick: vi.fn(), disabled: true }]} />
    );
    expect(screen.getByRole("button", { name: "Edit" })).toBeDisabled();
  });

  it("disabled action with disabledReason has an accessible description", () => {
    render(
      <RowActions
        actions={[
          {
            label: "Edit 1",
            icon: Pencil,
            onClick: vi.fn(),
            disabled: true,
            disabledReason: "Locked reason",
          },
        ]}
      />
    );
    const btn = screen.getByRole("button", { name: "Edit 1" });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAccessibleDescription("Locked reason");
  });

  it("the pointer-fine variant is defined (hover-reveal is dead without it)", () => {
    // Regression: Tailwind v4 drops unknown variants silently, so
    // `pointer-fine:opacity-0` never applied and column-mode actions were
    // always visible. The variant must exist in the stylesheet.
    const cssPath = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "index.css");
    expect(readFileSync(cssPath, "utf-8")).toContain("@custom-variant pointer-fine");
  });

  it('appearance="boxed" renders fixed h-7 w-7 tinted squares with short tooltips', () => {
    render(
      <RowActions
        reveal="always"
        appearance="boxed"
        actions={[
          {
            label: "Approve 7",
            tooltip: "Approve",
            icon: Check,
            onClick: vi.fn(),
            tone: "success",
          },
          { label: "Reject 7", tooltip: "Reject", icon: X, onClick: vi.fn(), tone: "danger" },
          { label: "View 7", tooltip: "View", icon: Pencil, onClick: vi.fn() },
        ]}
      />
    );
    const approve = screen.getByRole("button", { name: "Approve 7" });
    expect(approve.className).toContain("h-7");
    expect(approve.className).toContain("w-7");
    expect(approve.className).toContain("rounded-md");
    expect(approve.className).toContain("bg-tone-success-surface");
    expect(approve.className).toContain("hover:opacity-80");
    expect(approve.querySelector("svg")?.getAttribute("stroke-width")).toBe("2.25");

    const reject = screen.getByRole("button", { name: "Reject 7" });
    expect(reject.className).toContain("bg-tone-danger-surface");

    const view = screen.getByRole("button", { name: "View 7" });
    expect(view.className).toContain("text-muted-foreground");
    expect(view.className).toContain("hover:bg-muted");
    expect(view.querySelector("svg")?.getAttribute("stroke-width")).not.toBe("2.25");
  });

  it("shortLabel renders only inside the pill, hidden below xl", () => {
    // AdminTABLE mockup: the floating pill carries text labels on wide
    // screens (icon-only below xl); the actions column stays icon-only.
    const actions = [
      { label: "Edit user alice", shortLabel: "Edit", icon: Pencil, onClick: vi.fn() },
    ];
    const { unmount } = render(
      <RowActionsPill>
        <RowActions actions={actions} />
      </RowActionsPill>
    );
    const pillLabel = screen.getByText("Edit", { selector: "span" });
    expect(pillLabel.className).toContain("hidden");
    expect(pillLabel.className).toContain("xl:inline");
    unmount();
    render(<RowActions actions={actions} />);
    expect(screen.queryByText("Edit", { selector: "span" })).not.toBeInTheDocument();
  });
});
